// Exercise refusal paths on the Mac and in the Linux stand-in. None may boot.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const bin = process.env.MICROVM_BIN ?? join(import.meta.dirname, "microvm");

test("vmm rejects checkout mounts, unsafe sockets and incomplete guest options", (t) => {
  const dir = mkdtempSync("/tmp/vmm-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const socket = join(dir, "guest.sock");
  const args = [
    "vmm",
    "--kernel",
    "/dev/null",
    "--initrd",
    "/dev/null",
    "--cmdline",
    "quiet",
    "--cpus",
    "1",
    "--mem",
    "512",
    "--rng",
    "--agent-sock",
    socket,
    "--timeout-secs",
  ];
  function refused(extra, code, message) {
    const child = spawnSync(bin, [...args, ...extra], { env: {}, encoding: "utf8", timeout: 5000 });
    assert.equal(child.status, code, child.stderr);
    assert.match(child.stderr, message);
  }
  refused(
    ["60", "--console-agent", "--remote-fs", "workspace:/tmp/share:rw"],
    2,
    /unexpected argument '--remote-fs'/,
  );
  refused(["60"], 125, /requires --rng and --console-agent/);
  refused(["0", "--console-agent"], 125, /--timeout-secs/);
  refused(["86401", "--console-agent"], 125, /--timeout-secs/);
  chmodSync(dir, 0o755);
  refused(["60", "--console-agent"], 125, /private socket directory/);
  assert.equal(existsSync(socket), false);
  chmodSync(dir, 0o700);
  if (process.platform === "linux") refused(["60", "--console-agent"], 125, /Apple Virtualization/);
  writeFileSync(socket, "keep me");
  refused(["60", "--console-agent"], 125, /private socket directory/);
  assert.equal(readFileSync(socket, "utf8"), "keep me");
});

test("explicit vmon backend preserves remote-fs arguments, pipes and status", (t) => {
  const dir = mkdtempSync("/tmp/vmm-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const backend = join(dir, "test backend");
  writeFileSync(backend, '#!/bin/sh\n[ -z "$MICROVM_VMM_BIN" ] || exit 4\nprintf "%s\\n" "$@"\ncat\nexit 37\n');
  chmodSync(backend, 0o700);
  const args = ["vmm", "--remote-fs", "workspace:/tmp/my share:rw", "--console-agent"];
  const r = spawnSync(bin, args, {
    env: { PATH: "/bin:/usr/bin", MICROVM_VMM_BIN: backend },
    input: "guest input", encoding: "utf8", timeout: 5000,
  });
  assert.equal(r.status, 37, r.stderr);
  assert.equal(r.stdout, args.join("\n") + "\nguest input");
});
