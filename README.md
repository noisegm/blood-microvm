# Blood MicroVM

Run a command in a disposable Linux guest or manage longer-lived sandboxes.

Part of **[Stencil\[O-\]](https://github.com/noisegm/stencil-o)** · Source preview · Independent Blood port of [Vibemon](https://github.com/stencil-hq/vibemon)

## Build

Blood 0.0.23 and an Apple Silicon Mac or an x86-64 Linux host. On macOS, install Xcode command line tools and the Rust target `aarch64-unknown-linux-musl` for its linker and musl library. On Linux, install a C compiler, static libc, GNU coreutils and QEMU. Get the pinned compiler from [Blood releases](https://github.com/anomalyco/blood/releases). Run commands from the repository root. The first build may fetch locked dependencies.

```sh
bash build.sh
export PATH="$PWD/out:$PATH"
microvm --help
```

The executable is also available as `blood-microvm`. On Apple Silicon, `microvm kernel` fetches and checks the pinned guest kernel. On Linux, supply a local x86 kernel. See [setup and guest examples](tools/microvm/README.md#setup) before booting. Use disposable hosts for privileged test suites. The process-based test harness does not provide VM isolation.

## Compatibility

The `vmm` command supports a subset of upstream options and rejects `--remote-fs`. The production Linux x86 keeper cannot save or restore RAM. A Mac migration cold-boots from disk. Do not rely on memory-preserving migration.

The [component manual](tools/microvm/README.md) includes optional integrations from the original development environment. Those programs and services are separate from this source release.

## License and attribution

The first-party code is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for attribution. [Third-party notices](licenses/) retain their original terms. This independent port is unaffiliated with the upstream project.
