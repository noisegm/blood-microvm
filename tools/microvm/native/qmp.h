// One private QMP socket per keeper. Pass files by descriptor so QEMU never
// interprets a snapshot path as a URI, shell command or monitor command.
#pragma once
#define MICROVM_QMP 1
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

static int monitor_fd = -1;
static bool qmp_ready;

// QMP emits one JSON object per CRLF, with asynchronous events interleaved.
// Only one request is outstanding. Ignore whitespace outside JSON strings.
static bool qmp_read(char *buf, size_t size, bool greeting) {
  for (;;) {
    size_t n = 0;
    bool quoted = false, escape = false;
    while (n + 1 < size) {
      struct pollfd p = {.fd = monitor_fd, .events = POLLIN};
      int ready = poll(&p, 1, 5000);
      if (ready < 0 && errno == EINTR) continue;
      char c;
      if (ready <= 0 || recv(monitor_fd, &c, 1, 0) != 1) return false;
      if (c == '\n') break;
      if (!quoted && (c == ' ' || c == '\t' || c == '\r')) continue;
      if (!escape && c == '"') quoted = !quoted;
      escape = !escape && c == '\\';
      buf[n++] = c;
    }
    if (n + 1 == size) return false;
    buf[n] = 0;
    if (greeting) return strstr(buf, "\"QMP\":") != NULL;
    if (strstr(buf, "\"event\":")) continue;
    return strstr(buf, "\"return\":") != NULL;
  }
}

static bool qmp_call(const char *request, int fd, char *reply, size_t cap) {
  struct iovec vec = {.iov_base = (void *)request, .iov_len = strlen(request)};
  struct msghdr msg = {.msg_iov = &vec, .msg_iovlen = 1};
  union { struct cmsghdr align; char bytes[CMSG_SPACE(sizeof(int))]; } control = {0};
  if (fd >= 0) {
    msg.msg_control = control.bytes;
    msg.msg_controllen = sizeof control.bytes;
    struct cmsghdr *h = CMSG_FIRSTHDR(&msg);
    h->cmsg_level = SOL_SOCKET;
    h->cmsg_type = SCM_RIGHTS;
    h->cmsg_len = CMSG_LEN(sizeof fd);
    memcpy(CMSG_DATA(h), &fd, sizeof fd);
  }
  return sendmsg(monitor_fd, &msg, MSG_NOSIGNAL) == (ssize_t)vec.iov_len &&
         qmp_read(reply, cap, false);
}

static bool qmp_simple(const char *request) {
  char reply[16384];
  return qmp_call(request, -1, reply, sizeof reply);
}

static bool qmp_connect(void) {
  if (qmp_ready) return true;
  char greeting[4096];
  qmp_ready = qmp_read(greeting, sizeof greeting, true) &&
              qmp_simple("{\"execute\":\"qmp_capabilities\"}\n");
  return qmp_ready;
}

static bool qmp_resume(void) {
  return qmp_ready && qmp_simple("{\"execute\":\"cont\"}\n");
}

// A successful save leaves CPUs stopped until the disk has been cloned or the
// keeper exits. On failure cancel the transfer and let the original continue.
static bool qmp_save(const char *path) {
  if (!qmp_connect()) return false;
  int fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
  if (fd < 0) return false;
  char reply[16384];
  bool stopped = qmp_simple("{\"execute\":\"stop\"}\n");
  bool passed = stopped && qmp_call("{\"execute\":\"add-fd\",\"arguments\":{\"fdset-id\":1}}\n",
                                     fd, reply, sizeof reply);
  bool started = passed && qmp_simple("{\"execute\":\"migrate\",\"arguments\":{\"uri\":\"file:/dev/fdset/1\"}}\n");
  bool complete = false;
  if (started) {
    for (int i = 0; i < 6000; i++) {
      if (!qmp_call("{\"execute\":\"query-migrate\"}\n", -1, reply, sizeof reply)) break;
      if (strstr(reply, "\"status\":\"completed\"")) { complete = true; break; }
      if (strstr(reply, "\"status\":\"failed\"") || strstr(reply, "\"status\":\"cancelled\"")) break;
      usleep(20000);
    }
    if (!complete) qmp_simple("{\"execute\":\"migrate_cancel\"}\n");
  }
  if (passed) {
    qmp_simple("{\"execute\":\"remove-fd\",\"arguments\":{\"fdset-id\":1}}\n");
  }
  bool saved = complete && fsync(fd) == 0;
  if (close(fd) != 0) saved = false;
  if (!saved) {
    unlink(path);
    if (stopped) qmp_resume();
  }
  return saved;
}

// Incoming migration is asynchronous. Wait until a stopped guest is restored
// before resuming it and letting the keeper send WAKE.
static bool qmp_restore(void) {
  if (!qmp_connect()) return false;
  char reply[4096];
  for (int i = 0; i < 6000; i++) {
    if (!qmp_call("{\"execute\":\"query-status\"}\n", -1, reply, sizeof reply)) return false;
    if (strstr(reply, "\"status\":\"running\"")) return true;
    if (strstr(reply, "\"status\":\"paused\"")) return qmp_resume();
    if (!strstr(reply, "\"status\":\"inmigrate\"") && !strstr(reply, "\"status\":\"prelaunch\"")) return false;
    usleep(20000);
  }
  return false;
}
