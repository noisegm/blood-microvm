# Blood MicroVM

Run a command in a disposable Linux guest or manage longer-lived sandboxes.

Part of **[Stencil\[O-\]](https://github.com/noisegm/stencil-o)** · Source preview · Independent Blood port of [Vibemon](https://github.com/stencil-hq/vibemon)

## Help us reach full parity

People and coding agents are welcome here. You can help without booting a guest. Compare a flag, an error or an exit code and send the smallest case you find. A bug report, a failing test or a small fix is enough to get started.

[Report a difference](https://github.com/noisegm/blood-microvm/issues/new?template=parity.md) · [Find an issue](https://github.com/noisegm/blood-microvm/issues) · [Send a pull request](CONTRIBUTING.md)

## Install

This installs `microvm` on Apple Silicon Macs (macOS 15 or later) and on x86-64 Linux. You need no compiler.

```sh
curl -fsSL https://raw.githubusercontent.com/noisegm/stencil-o/main/install.sh | sh -s -- blood-microvm
```

On a Mac, run `microvm kernel` once to fetch the Linux kernel for the guests. On Linux, bring your own kernel, QEMU and KVM. Run the same line to update. See [what the installer does](https://github.com/noisegm/stencil-o#install) and how to remove it.

## Build

Blood 0.0.30 and an Apple Silicon Mac or an x86-64 Linux host. On macOS, install the command line tools of Xcode 26 or later, for the macOS 26 SDK, and the Rust target `aarch64-unknown-linux-musl` for its linker and musl library. On Linux, install a C compiler, static libc, GNU coreutils and QEMU. Get the pinned compiler from [Blood releases](https://github.com/anomalyco/blood/releases). Put it on your PATH as `blood` or set `BLOOD_30` to its absolute path. Run commands from the repository root. The first build may fetch locked dependencies.

```sh
bash build.sh
export PATH="$PWD/out:$PATH"
microvm --help
```

The executable is also available as `blood-microvm`. On Apple Silicon, `microvm kernel` fetches and checks the pinned guest kernel. On Linux, supply a local x86 kernel. See [setup and guest examples](tools/microvm/README.md#setup) before booting. Use disposable hosts for privileged test suites. The process-based test harness does not provide VM isolation.

## Mac guest tests

On Apple Silicon, install Node.js and e2fsprogs, then set `MICROVM_KERNEL` to the guest kernel or run `microvm kernel`. From the repository root, run `bash test-macos.sh` for all the Node suites or `bash test-macos.sh migration.test.mjs` for a local rollback and retry. The runner checks the signed executable and uses a temporary copy. On some Macs, running directly from Documents makes vmnet refuse to allocate a network. The network tests also need outbound access. Linux-only checks require a separate disposable host.

Run `python3 tools/microvm/dhcp.test.py` with a C compiler to simulate prompt, delayed and missing DHCP replies. Guest startup gives the offer and acknowledgment a shared 20-second budget.

The privileged cases in `tools/microvm/linux.test.mjs` need a disposable Linux machine with writable kernel settings. The harness uses sudo when needed. An ARM Linux guest exercises the host helpers and kernel controls. Testing KVM guest execution requires a compatible x86-64 host with access to `/dev/kvm`.

## Compatibility

The native vmm command supports a subset of upstream options. For remote checkouts and other Vibemon-only flags, you can explicitly delegate the entire vmm invocation to a separate, trusted Vibemon executable.

~~~sh
MICROVM_VMM_BIN=/absolute/path/to/vmon microvm vmm --help
~~~

Only vmm uses this setting. The external backend owns the guest and its isolation. Without this setting the Blood backend rejects unsupported flags including --remote-fs. The Linux x86 keeper now uses QEMU file migration for experimental RAM snapshots. The QMP test checks a running guest counter across a QEMU restart. The full keeper and two-host migration still need Linux validation. On Apple Silicon, migration transfers the Virtualization framework checkpoint with the disk. An explicit `pause --disk-only` still discards RAM. Use compatible hosts and keep backups. A paused checkpoint is first restored when the guest wakes.

**Use disposable guests for cluster moves.** The receiver rejects driver-only destinations and incompatible architectures before pausing the source. For a running guest, the source keeps ownership until the guest answers on the destination. A failed restore discards the incoming copy and requests a restart on the source. If the route write has an uncertain result, cluster recovery consults the recorded owner. A paused guest stays paused.

The [migration regression](tools/microvm/migration.test.mjs) uses two local cluster members on Apple Silicon. It withholds the destination kernel, checks a disk write, boot ID and tmpfs file after rollback, retries the move and moves the paused guest back. It then verifies that a deliberate disk-only move starts a new boot. A physical two-host move still needs verification. Use compatible CPUs, acceleration modes and QEMU versions. Cluster members derive their sealing key from the cluster secret by default. If you override `MICROVM_SECRET`, use the same value on every member before saving. Keep an independent backup.

The [component manual](tools/microvm/README.md) includes optional integrations from the original development environment. Those programs and services are separate from this source release.

## License and attribution

The first-party code is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for attribution. [Third-party notices](licenses/) retain their original terms. This independent port is unaffiliated with the upstream project.
