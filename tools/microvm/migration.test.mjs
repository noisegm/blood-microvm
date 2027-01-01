// A real guest on two loopback cluster members. Only the destination
// lacks the kernel on the first attempt. No host configuration is changed.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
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

test("a failed restore, retry and paused return preserve guest RAM and disk", { skip }, async (t) => {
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
  a.ok("exec", "sample", "--root", "--", "/probe", "write", "/saved");
  // A cold boot can preserve /saved but will generate a different boot ID.
  const bootID = (node) => node.ok("exec", "sample", "--root", "--",
    "/probe", "read", "/proc/sys/kernel/random/boot_id").trim();
  a.ok("exec", "sample", "--root", "--", "/probe", "write", "/tmp/in-memory");
  const original = bootID(a);
  assert.match(original, /^[0-9a-f-]{36}$/);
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
  await until(() => !existsSync(machine(a)));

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
  await until(() => !existsSync(machine(b)));

  // A deliberate disk-only pause still transfers without a checkpoint.
  a.ok("pause", "sample", "--disk-only");
  const cold = await move();
  assert.equal(cold.status, 200, cold.text);
  assert.equal(cold.json.state, "paused");
  assert.ok(existsSync(join(machine(b), "cold")));
  assert.equal(read(b), "from the guest\n");
  assert.notEqual(bootID(b), original);
  assert.equal(b.vm("exec", "sample", "--root", "--", "/probe", "read", "/tmp/in-memory").code, 1);
  await until(() => !existsSync(machine(a)));
});
