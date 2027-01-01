"""Exercise the keeper's QMP code on a real QEMU guest with TCG and no network."""
import ctypes
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time

native = Path(__file__).resolve().parent / "native"
with tempfile.TemporaryDirectory() as folder:
    work = Path(folder)
    code = work / "probe.c"
    code.write_text(r'''
#include "qmp.h"
bool connect_monitor(int fd) {
    monitor_fd = fd;
    qmp_ready = false;
    return qmp_connect();
}
bool save(const char *file) { return qmp_save(file); }
bool resume(void) { return qmp_resume(); }
bool restore(void) { return qmp_restore(); }
bool dump(void) {
    return qmp_simple("{\"execute\":\"pmemsave\",\"arguments\":{\"val\":32768,\"size\":4,\"filename\":\"sample\"}}\n");
}
''')
    lib = work / "probe.so"
    subprocess.run(["cc", "-Wall", "-Werror", "-shared", "-fPIC", "-I", native, code, "-o", lib], check=True)
    qmp = ctypes.CDLL(str(lib))
    for fn in (qmp.connect_monitor, qmp.save, qmp.resume, qmp.dump, qmp.restore):
        fn.restype = ctypes.c_bool
    # A boot sector increments a 32-bit counter at 0x8000 in a tight loop.
    boot = bytearray(1024 * 1024)
    boot[:13] = bytes.fromhex("fa 31 c0 8e d8 66 ff 06 00 80 eb f9 90")
    boot[510:512] = b"\x55\xaa"
    (work / "boot").write_bytes(boot)
    def counter():
        assert qmp.dump()
        return int.from_bytes((work / "sample").read_bytes(), "little")
    for restoring in (False, True):
        host, child = socket.socketpair()
        command = [os.environ.get("MICROVM_QEMU", "qemu-system-x86_64"),
                   "-machine", "q35", "-accel", "tcg", "-cpu", "max", "-m", "64",
                   "-display", "none", "-nic", "none", "-serial", "none",
                   "-chardev", f"socket,id=control,fd={child.fileno()}", "-mon", "chardev=control,mode=control",
                   "-drive", "format=raw,file=boot,if=virtio"]
        if restoring:
            command += ["-incoming", "file:state"]
        with host, child:
            proc = subprocess.Popen(command, cwd=work, pass_fds=[child.fileno()], stdin=subprocess.DEVNULL)
            child.close()
            try:
                assert qmp.connect_monitor(host.fileno())
                if restoring:
                    for _ in range(100):
                        if counter() == saved:
                            break
                        time.sleep(0.05)
                    assert counter() == saved, "RAM did not resume at the saved counter"
                else:
                    for _ in range(100):
                        if counter() != 0:
                            break
                        time.sleep(0.05)
                    assert counter() != 0
                    assert qmp.save(os.fsencode(work / "state"))
                    saved = counter()
                    assert counter() == saved
                    assert not qmp.save(os.fsencode(work / "state")), "overwrote a snapshot"
                assert qmp.restore() if restoring else qmp.resume()
                time.sleep(0.05)
                assert counter() != saved, "guest did not continue"
            finally:
                proc.kill()
                proc.wait()
    print("Guest counter survived QEMU restart and continued")
