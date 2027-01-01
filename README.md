# Blood MicroVM

Run a command in a disposable Linux guest or manage longer-lived sandboxes.

Part of **[Stencil\[O-\]](https://github.com/noisegm/stencil-o)** · Source preview · Independent Blood port of [Vibemon](https://github.com/stencil-hq/vibemon)

## Help us reach full parity

People and coding agents are welcome here. You can help without booting a guest. Compare a flag, an error or an exit code and send the smallest case you find. A bug report, a failing test or a small fix is enough to get started.

[Report a difference](https://github.com/noisegm/blood-microvm/issues/new?template=parity.md) · [Find an issue](https://github.com/noisegm/blood-microvm/issues) · [Send a pull request](CONTRIBUTING.md)

## Build

Blood 0.0.30 and an Apple Silicon Mac or an x86-64 Linux host. On macOS, install Xcode command line tools and the Rust target `aarch64-unknown-linux-musl` for its linker and musl library. On Linux, install a C compiler, static libc, GNU coreutils and QEMU. Get the pinned compiler from [Blood releases](https://github.com/anomalyco/blood/releases). Put it on your PATH as `blood` or set `BLOOD_30` to its absolute path. Run commands from the repository root. The first build may fetch locked dependencies.

```sh
bash build.sh
export PATH="$PWD/out:$PATH"
microvm --help
```

The executable is also available as `blood-microvm`. On Apple Silicon, `microvm kernel` fetches and checks the pinned guest kernel. On Linux, supply a local x86 kernel. See [setup and guest examples](tools/microvm/README.md#setup) before booting. Use disposable hosts for privileged test suites. The process-based test harness does not provide VM isolation.

## Compatibility

The native vmm command supports a subset of upstream options. For remote checkouts and other Vibemon-only flags, you can explicitly delegate the entire vmm invocation to a separate, trusted Vibemon executable.

~~~sh
MICROVM_VMM_BIN=/absolute/path/to/vmon microvm vmm --help
~~~

Only vmm uses this setting. The external backend owns the guest and its isolation. Without this setting the Blood backend rejects unsupported flags including --remote-fs. The Linux x86 keeper now uses QEMU file migration for experimental RAM snapshots. The QMP test checks a running guest counter across a QEMU restart. The full keeper and two-host migration still need Linux validation. Mac migrations cold-boot from disk.

**Use disposable guests for Linux cluster moves.** The receiver rejects driver-only destinations and mismatched CPU architectures before pausing the source. It still claims ownership before attempting restore. If restore fails, the cluster can discard the source copy. Use compatible CPUs, acceleration modes and QEMU versions. Cluster members derive their sealing key from the cluster secret by default. If you override `MICROVM_SECRET`, use the same value on every member before saving. Keep an independent backup.

The [component manual](tools/microvm/README.md) includes optional integrations from the original development environment. Those programs and services are separate from this source release.

## License and attribution

The first-party code is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for attribution. [Third-party notices](licenses/) retain their original terms. This independent port is unaffiliated with the upstream project.
