// Linux x86 keeper transport. Only the guest kernel runs the initramfs.
// A socketpair carries the same framed agent protocol as the VZ console.
#include <sys/prctl.h>

static int x86_start(const char *accel, const uint8_t *kernel, size_t kernel_n,
                     const uint8_t *initrd, size_t initrd_n, const uint8_t *disk,
                     size_t disk_n, bool own, uint32_t cpus, uint64_t memory,
                     const uint8_t *state, size_t state_n, int32_t *line) {
  char incoming[PATH_MAX + 8];
  if (state_n) {
    char path[PATH_MAX];
    if (!text_of(path, state, state_n) || path[0] != '/' || strchr(path, ',')) return -1;
    snprintf(incoming, sizeof incoming, "file:%s", path);
  }
  char image[PATH_MAX], archive[PATH_MAX], drive[PATH_MAX + 128];
  char cores[16], ram[32];
  if ((strcmp(accel, "kvm") && strcmp(accel, "tcg")) ||
      !kernel_n || !initrd_n || !cpus || !memory ||
      !text_of(image, kernel, kernel_n) || !text_of(archive, initrd, initrd_n)) return -1;
  if (disk_n) {
    char path[PATH_MAX];
    if (!text_of(path, disk, disk_n) || path[0] != '/' || strchr(path, ',')) return -1;
    snprintf(drive, sizeof drive, "if=virtio,format=raw,readonly=%s,file.driver=file,file.filename=%s",
             own ? "off" : "on", path);
  }
  snprintf(cores, sizeof cores, "%u", cpus);
  snprintf(ram, sizeof ram, "%llu", (unsigned long long)memory);
  const char *exe = getenv("MICROVM_QEMU");
  if (!exe || !*exe) exe = "qemu-system-x86_64";
  int pair[2];
  if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, pair)) return -1;
  int control[2];
  if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, control)) {
    close(pair[0]); close(pair[1]); return -1;
  }
  pid_t owner = getpid();
  guest = fork();
  if (!guest) {
    close(pair[0]);
    if (setsid() < 0 || prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != owner ||
        dup2(pair[1], 3) < 0 || fcntl(3, F_SETFD, 0)) _exit(126);
    if (dup2(control[1], 4) < 0 || fcntl(4, F_SETFD, 0)) _exit(126);
    closefrom(5);
    // COM2 works on stock distribution kernels even when virtio-console
    // is a module. The Linux console stays on COM1, outside the protocol.
    const char *args[] = {exe, "-machine", "q35", "-accel", accel,
           "-cpu", !strcmp(accel, "kvm") ? "host" : "max",
           "-smp", cores, "-m", ram, "-display", "none", "-chardev", "socket,id=control,fd=4", "-mon", "chardev=control,mode=control",
           "-nic", "none", "-no-reboot", "-serial", "null",
           "-chardev", "socket,id=guest,fd=3", "-serial", "chardev:guest",
           "-kernel", image, "-initrd", archive,
           "-append", "console=ttyS0 rdinit=/init panic=-1 microvm_serial=1",
           NULL, NULL, NULL, NULL, NULL};
    size_t next = sizeof args / sizeof args[0] - 5;
    if (disk_n) { args[next++] = "-drive"; args[next++] = drive; }
    if (state_n) { args[next++] = "-incoming"; args[next++] = incoming; }
    execvp(exe, (char *const *)args);
    _exit(127);
  }
  close(pair[1]);
  close(control[1]);
  if (guest < 0) { close(pair[0]); close(control[0]); return -1; }
  monitor_fd = control[0];
  qmp_ready = false;
  if (state_n && !qmp_restore()) {
    close(pair[0]);
    mv_end();
    return -1;
  }
  *line = pair[0];
  return 0;
}
