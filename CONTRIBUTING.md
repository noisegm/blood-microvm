# Help build Blood MicroVM

Welcome! If this is your first contribution, start with something you noticed while using the tool. You can [report it](https://github.com/noisegm/blood-microvm/issues/new?template=parity.md) before you know how to fix it. A short test that shows the difference is welcome as a draft PR.

We aim to match [Vibemon 0.4.1](https://github.com/stencil-hq/vibemon/tree/4023d599c5c5aee3f46a27f8991baed82e1307f6). Tell us which version you actually ran. If you only have one build, share what you observed and mark the other side untested. Someone else can take it from there.

## Three things to try

- Compare the two `vmm --help` outputs. Pick one missing option and describe its behavior.
- On an isolated test host, check that a read-only checkout rejects a guest write. Repeat with a writable copy and inspect the diff.
- Move a disposable guest between compatible hosts. Check its ID, disk and a counter kept only in process memory.

## Reproduce one behavior

1. [Check existing reports](https://github.com/noisegm/blood-microvm/issues). If you find a match, add your platform or smaller example there. A quick comment about what you are trying helps others avoid duplicate work.
2. Follow the [README](README.md) to build. From the repository root, try this focused check.

```sh
cd tools/microvm
node --test vmm.test.mjs
# With QEMU and a C compiler
python3 qmp.test.py
```

3. Run the same small input upstream and here. Compare output, exit status and what changed on disk or screen. Include the commands and enough sample data for another person to repeat the check.

See [the guest guide](tools/microvm/README.md). Name the backend and acceleration mode. Keep privileged tests on disposable hosts. A stand-in test alone cannot establish isolation or migration.

## Take something, give something back

Use this code, learn from it and build on it. In return:

- **The license requires** that whoever gets a changed version from you, or uses one that you run as a service, can have its complete source under the same license. That also holds for code you copy from here into another project, or translate to another language.
- **We ask** that you send fixes and improvements back here as a pull request, also when nobody could require it of you. The license cannot demand that. It is how this project gets better for everyone, you included.

By sending a pull request you agree that your change is published under the license of this project, AGPL-3.0-or-later, and confirm that you may give it. You keep your copyright.

## Send a pull request

Fork the repository, make a branch and keep one behavior per PR. Add the smallest regression test you can. Show the failure before the fix and what passes after it. Documentation fixes and test-only PRs are welcome too.

Run the relevant tests and repository hooks. Include the results and mention anything you could not run. Preserve license notices and use examples you can share. [Open a PR](https://github.com/noisegm/blood-microvm/compare) from your fork and link the issue if there is one. A draft is a good place to ask for a second platform or a review.

## Working with a coding agent

Agents can reproduce bugs, write tests, review changes and prepare patches. Work in a disposable checkout, respect the owner's permissions and review the diff together before publishing. Use your own words to explain what you verified. Keep credentials, personal paths and private logs out of public reports. For a security concern, use a private reporting channel instead of posting sensitive details.

Here is a task you can give an agent today.

> Compare the two `vmm --help` outputs. Pick one missing option and describe its behavior. Start with the smallest example you can make. Record the versions, commands and actual results. If you find a difference, turn it into a focused test and prepare a draft patch. Leave any unverified behavior clearly marked.
