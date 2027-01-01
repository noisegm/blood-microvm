import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";

const binary = process.env.MICROVM_BIN ?? join(import.meta.dirname, "microvm");

// Serve the local member socket only. No cluster, VM or existing home is used.
async function requests(t, replies) {
  const home = mkdtempSync("/tmp/mv-election-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "cluster"));
  const seen = [];
  const member = createServer((socket) => {
    let text = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      text += chunk;
      if (!text.includes("\n")) return;
      const reply = replies[seen.length] ?? { error: "unexpected retry" };
      seen.push(JSON.parse(text));
      socket.end(JSON.stringify(reply) + "\n");
    });
  });
  member.listen(join(home, "cluster", "sock"));
  await once(member, "listening");
  t.after(() => member.close());
  const result = await new Promise((resolve) => {
    execFile(binary, ["team", "create", "fixture"], {
      env: { ...process.env, HOME: home, MICROVM_HOME: home },
      timeout: 30_000,
    }, (error, _, stderr) => resolve({ error, stderr }));
  });
  assert.ok(result.error && !result.error.killed, "the test store should reject the command");
  return { seen, stderr: result.stderr };
}

test("a rejected cluster write keeps the original command during election", async (t) => {
  const { seen, stderr } = await requests(t, [
    { error: "not the leader" },
    { error: "there is no leader" },
    { error: "fixture stopped before append" },
  ]);
  assert.match(stderr, /fixture stopped before append/);
  assert.equal(seen.length, 3);
  assert.equal(seen[0].op, "set");
  assert.equal(seen[0].mode, "nx");
  assert.deepEqual(seen[1], seen[0]);
  assert.deepEqual(seen[2], seen[0]);
});

test("a lost acknowledgement never replays the cluster write", async (t) => {
  const { seen, stderr } = await requests(t, [
    { error: "not acknowledged: the leader changed" },
  ]);
  assert.match(stderr, /not acknowledged: the leader changed/);
  assert.equal(seen.length, 1);
});
