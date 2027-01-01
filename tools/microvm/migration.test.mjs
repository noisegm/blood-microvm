// A real guest on two loopback cluster members. Only the destination
// lacks the kernel on the first attempt. No host configuration is changed.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { connect } from "node:net";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { KERNEL, box, image, server, until } from "./box.mjs";

const skip = process.platform !== "darwin" || process.arch !== "arm64" ||
  !existsSync("/opt/homebrew/opt/e2fsprogs/sbin/mke2fs") || !existsSync(KERNEL);

async function addresses() {
  const sockets = [createSocket("udp4"), createSocket("udp4")];
  try {
    return await Promise.all(sockets.map(async (sock) => {
      sock.bind(0, "127.0.0.1");
      await once(sock, "listening");
      return "127.0.0.1:" + sock.address().port;
    }));
  } finally {
    for (const sock of sockets) sock.close();
  }
}

/** Two members on this Mac. The first runs the machine `sample`; the second has
 * no kernel. `began` runs before the servers start. */
async function pair(t, began = () => {}) {
  const a = box(t), b = box(t);
  const secret = join(a.top, "secret");
  writeFileSync(secret, randomBytes(24).toString("hex"), { mode: 0o600 });
  const members = await addresses();
  for (const node of [a, b]) {
    mkdirSync(node.home, { mode: 0o700 });
    node.env.MICROVM_KERNEL = join(node.home, "kernel");
  }
  copyFileSync(KERNEL, a.env.MICROVM_KERNEL);
  image(a, "minimal");
  a.ok("start", "sample", "--image", "minimal", "--bare");
  began(a);
  const servers = await Promise.all([a, b].map((node, i) => server(node, [
    "--port=0", "--cluster-listen=" + members[i], "--cluster-advertise=" + members[i],
    "--join=" + members.join(","), "--cluster-secret-file=" + secret,
    "--bootstrap-expect=2", "--node-id=n" + i,
  ])));
  const [source, destination] = servers;
  const machine = (node) => join(node.home, "machines", "sample");
  await until(async () => {
    const { json } = await source.ask("GET", "/nodes", undefined, source.admin);
    return json?.length === 2 && json.every((m) => m.status === "ready") &&
      json.some((m) => m.leader) && existsSync(join(machine(a), "routed"));
  });
  return { a, b, source, destination, machine };
}

/** What the store of a member answers; without a command, how it stands. */
const store = (node, cmd = { op: "status" }) => new Promise((done, failed) => {
  let said = "";
  const line = connect(join(node.home, "cluster/sock"), () => line.write(`${JSON.stringify(cmd)}\n`));
  line.on("error", failed).on("data", (d) => {
    said += d;
    if (said.endsWith("\n")) { line.destroy(); done(JSON.parse(said)); }
  });
});

test("a keeper that is busy does not cost the cluster its leader", { skip }, async (t) => {
  const { a, b, machine } = await pair(t);
  const before = await store(a);
  assert.ok(before.leader);
  // As one that writes a large memory to a slow disk: it is there, but silent.
  const keeper = Number(readFileSync(join(machine(a), "pid"), "utf8"));
  process.kill(keeper, "SIGSTOP");
  try {
    for (const end = Date.now() + 8_000; Date.now() < end;) {
      for (const node of [a, b]) {
        const { leader, term } = await store(node);
        assert.deepEqual({ leader, term }, { leader: before.leader, term: before.term });
      }
      await new Promise((done) => setTimeout(done, 100));
    }
    assert.equal(a.list().find((m) => m.name === "sample")?.state, "running");
  } finally {
    process.kill(keeper, "SIGCONT");
  }
  assert.equal(a.ok("exec", "sample", "--root", "--", "/probe", "words", "still"), "still\n");
});

test("a machine keeps its node when another node has one of the same name", { skip }, async (t) => {
  const { a, b, machine } = await pair(t);
  const keeper = readFileSync(join(machine(a), "pid"), "utf8");
  copyFileSync(KERNEL, b.env.MICROVM_KERNEL);
  image(b, "minimal");
  b.ok("start", "sample", "--image", "minimal", "--bare");
  // Each looks every two seconds at what it has.
  for (const end = Date.now() + 9_000; Date.now() < end;) {
    assert.equal((await store(b, { op: "get", key: "sbx/sample" })).value, "n0");
    await new Promise((done) => setTimeout(done, 200));
  }
  assert.equal(readFileSync(join(machine(a), "pid"), "utf8"), keeper);
  for (const node of [a, b]) assert.equal(node.list().find((m) => m.name === "sample")?.state, "running");
});

test("a failed restore, retry and paused return preserve guest RAM and disk", { skip }, async (t) => {
  // A cold boot can preserve /saved but will generate a different boot ID.
  const bootID = (node) => node.ok("exec", "sample", "--root", "--",
    "/probe", "read", "/proc/sys/kernel/random/boot_id").trim();
  let original;
  const { a, b, source, destination, machine } = await pair(t, (node) => {
    node.ok("exec", "sample", "--root", "--", "/probe", "write", "/saved");
    node.ok("exec", "sample", "--root", "--", "/probe", "write", "/tmp/in-memory");
    original = bootID(node);
    assert.match(original, /^[0-9a-f-]{36}$/);
  });
  // What each has of it, for a failure to say.
  const left = () => [a, b].map((node, i) => {
    const log = join(node.home, "log.jsonl");
    return `n${i}: ${existsSync(machine(node)) ? readdirSync(machine(node)).join(" ") : "nothing"}\n` +
      (existsSync(log) ? readFileSync(log, "utf8") : "");
  }).join("\n");
  const gone = async (node) => {
    try { await until(() => !existsSync(machine(node))); } catch (why) { assert.fail(`${why.message}\n${left()}`); }
  };
  const move = () => destination.ask("POST", "/admin/sandboxes/sample/migrate",
    { nodeID: "n1" }, destination.admin);
  const first = await move();
  assert.ok(first.status >= 400, "a missing kernel must abort restoration");
  assert.match(first.text, /machine|kernel|keeper/i);
  assert.ok(existsSync(join(machine(a), "disk")));
  assert.ok(!existsSync(join(machine(a), "moving")));
  assert.ok(!existsSync(machine(b)));
  assert.equal(a.list().find((m) => m.name === "sample")?.state, "running");
  const read = (node, path = "/saved") =>
    node.ok("exec", "sample", "--root", "--", "/probe", "read", path);
  const checkMemory = (node, step) => {
    assert.equal(bootID(node), original, step);
    assert.equal(read(node, "/tmp/in-memory"), "from the guest\n", step);
  };
  assert.equal(read(a), "from the guest\n");
  checkMemory(a, "rollback must resume the source");
  copyFileSync(KERNEL, b.env.MICROVM_KERNEL);
  const retry = await move();
  assert.equal(retry.status, 200, retry.text);
  assert.equal(retry.json.nodeID, "n1");
  assert.equal(retry.json.state, "running");
  assert.equal(read(b), "from the guest\n");
  checkMemory(b, "running migration must preserve RAM");
  await gone(a);

  // Moving a paused sandbox, including to itself, must not start it.
  b.ok("pause", "sample");
  for (const nodeID of ["n1", "n0"]) {
    const paused = await source.want(200, "POST", "/admin/sandboxes/sample/migrate",
      { nodeID }, source.admin);
    assert.equal(paused.nodeID, nodeID);
    assert.equal(paused.state, "paused");
  }
  assert.equal(a.list().find((m) => m.name === "sample")?.state, "paused");
  assert.equal(read(a), "from the guest\n");
  checkMemory(a, "paused migration must preserve RAM");
  await gone(b);

  // A deliberate disk-only pause still transfers without a checkpoint.
  a.ok("pause", "sample", "--disk-only");
  const cold = await move();
  assert.equal(cold.status, 200, cold.text);
  assert.equal(cold.json.state, "paused");
  assert.ok(existsSync(join(machine(b), "cold")), left());
  assert.equal(read(b), "from the guest\n");
  assert.notEqual(bootID(b), original);
  assert.equal(b.vm("exec", "sample", "--root", "--", "/probe", "read", "/tmp/in-memory").code, 1);
  await gone(a);
});
