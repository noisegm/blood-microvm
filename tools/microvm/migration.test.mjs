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

test("a failed restore preserves the source and a retry moves its writes", { skip }, async (t) => {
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
  const read = (node) => node.ok("exec", "sample", "--root", "--", "/probe", "read", "/saved");
  assert.equal(read(a), "from the guest\n");
  copyFileSync(KERNEL, b.env.MICROVM_KERNEL);
  const retry = await move();
  assert.equal(retry.status, 200, retry.text);
  assert.equal(retry.json.nodeID, "n1");
  assert.equal(retry.json.state, "running");
  assert.equal(read(b), "from the guest\n");
  await until(() => !existsSync(machine(a)));

  // Moving a paused sandbox, including to itself, must not start it.
  b.ok("pause", "sample", "--disk-only");
  for (const nodeID of ["n1", "n0"]) {
    const paused = await source.want(200, "POST", "/admin/sandboxes/sample/migrate",
      { nodeID }, source.admin);
    assert.equal(paused.nodeID, nodeID);
    assert.equal(paused.state, "paused");
  }
  assert.equal(a.list().find((m) => m.name === "sample")?.state, "paused");
  assert.equal(read(a), "from the guest\n");
  await until(() => !existsSync(machine(b)));
});
