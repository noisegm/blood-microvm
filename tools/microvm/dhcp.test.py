"""Exercise the guest DHCP retry loop with a simulated monotonic clock."""

from pathlib import Path
import subprocess
import tempfile

# Compile the actual freestanding guest code with local substitutes for its
# Linux syscalls. This also works on an unprivileged host without a VM.
guest = Path(__file__).with_name("native").joinpath("guest.c").read_text()
start = guest.index("static const byte *option(")
stop = guest.index("static int text_of(", start)
program = r"""
#include <assert.h>
#include <string.h>
typedef unsigned char byte;
enum { IN = 1 };
static unsigned long tick, offer_at, ack_at;
static int question;

static unsigned long now_ms(void) { return tick; }
static int sendto(int fd, byte *p, int n, int flags, byte *dst, int len) {
    question = p[242];
    return n;
}
static int poll(void *p, int n, int timeout) {
    unsigned long due = question == 1 ? offer_at : ack_at;
    assert(timeout > 0);
    if (tick + timeout < due) {
        tick += timeout;
        return 0;
    }
    if (tick < due) tick = due;
    return 1;
}
static long read(int fd, byte *p, int n) {
    memset(p, 0, n);
    p[0] = 2;
    memcpy(p + 4, "bldm", 4);
    p[240] = 53;
    p[241] = 1;
    p[242] = question == 1 ? 2 : 5;
    p[243] = 255;
    return 300;
}
""" + guest[start:stop] + r"""
static void exchange(unsigned long offer, unsigned long ack, int success, unsigned long end) {
    byte mac[6] = {0}, out[576], ip[4] = {0};
    tick = 0;
    offer_at = offer;
    ack_at = ack;
    int ok = ask_address(0, mac, 1, 0, 0, out, 20000) &&
             ask_address(0, mac, 3, ip, ip, out, 20000);
    assert(ok == success && tick == end);
}
int main(void) {
    exchange(1, 2, 1, 2);
    exchange(9300, 9400, 1, 9400);
    exchange(18100, 22500, 0, 20000);
    exchange(40000, 41000, 0, 20000);
}
"""

with tempfile.TemporaryDirectory() as directory:
    exe = Path(directory) / "dhcp"
    subprocess.run(["cc", "-x", "c", "-std=c11", "-o", exe, "-"],
                   input=program, text=True, check=True)
    # The simulated clock checks the exact deadline. Allow time for host process startup.
    subprocess.run([exe], check=True, timeout=60)
    print("DHCP passed prompt and delayed offers, late ACK and missing offer")
