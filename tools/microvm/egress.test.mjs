// Exercise the real host relay on loopback without a VM, proxy or internet.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as httpServer } from "node:http";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";

const bin = process.env.MICROVM_BIN ?? join(import.meta.dirname, "microvm");

// One keeper stdout frame containing pieces from the guest's routing process.
function route(id, port) {
  const request = Buffer.from("GET /check HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
  const pieces = Buffer.from([
    116, id, 0, 6, 0, 127, 0, 0, 1, port >> 8, port & 255,
    100, id, 0, request.length, 0,
  ]);
  const header = Buffer.alloc(6);
  header[0] = 111;
  header.writeUInt32LE(pieces.length + request.length, 2);
  return Buffer.concat([header, pieces, request]);
}

async function* responses(line) {
  let frames = Buffer.alloc(0), pieces = Buffer.alloc(0);
  for await (const data of line) {
    frames = Buffer.concat([frames, data]);
    while (frames.length >= 6) {
      const end = 6 + frames.readUInt32LE(2);
      if (end > frames.length) break;
      if (frames[0] === 105) pieces = Buffer.concat([pieces, frames.subarray(6, end)]);
      frames = frames.subarray(end);
    }
    while (pieces.length >= 5) {
      const end = 5 + pieces.readUInt16LE(3);
      if (end > pieces.length) break;
      yield { kind: pieces[0], id: pieces.readUInt16LE(1), data: pieces.subarray(5, end) };
      pieces = pieces.subarray(end);
    }
  }
}

test("direct HTTP keeps the connected socket and applies fresh rules to each request",
  { timeout: 30_000 }, async (t) => {
    const home = mkdtempSync("/tmp/mv-route-");
    const dir = join(home, "machines", "local");
    mkdirSync(dir, { recursive: true });
    const seen = [];
    const origin = httpServer((req, res) => {
      seen.push(req.url);
      res.writeHead(200, { "Content-Length": 5 });
      res.end("alive");
    });
    const keeper = createServer();
    let child, line;
    t.after(() => {
      line?.destroy();
      child?.kill();
      origin.closeAllConnections();
      origin.close();
      keeper.close();
      rmSync(home, { recursive: true, force: true });
    });
    origin.listen(0, "127.0.0.1");
    await once(origin, "listening");
    keeper.listen(join(dir, "line"));
    await once(keeper, "listening");
    const connected = once(keeper, "connection", { signal: t.signal });
    child = spawn(bin, ["egress", "local"], {
      env: { PATH: process.env.PATH, MICROVM_HOME: home, MICROVM_EGRESS_INTERNAL_ALLOW: "127.0.0.1/32" },
    });
    [line] = await connected;
    const replies = responses(line);
    const get = async (id, allowed) => {
      writeFileSync(join(dir, "egress.json"), JSON.stringify({
        internet: false, allowOut: allowed ? ["127.0.0.1"] : [], denyOut: ["0.0.0.0/0"],
      }));
      line.write(route(id, origin.address().port));
      let text = "";
      for (;;) {
        const { value, done } = await replies.next();
        assert.equal(done, false, "relay stopped");
        assert.equal(value.id, id);
        if (value.kind === 99) return text;
        assert.equal(value.kind, 100);
        text += value.data.toString();
      }
    };
    for (const id of [1, 2, 3, 4]) {
      const text = await get(id, id !== 3);
      if (id === 3) assert.equal(text, "");
      else assert.match(text, /^HTTP\/1\.1 200 OK\r\n[\s\S]*\r\n\r\nalive$/);
    }
    assert.deepEqual(seen, ["/check", "/check", "/check"]);
  });
