#!/usr/bin/env python3
"""Boot the playground build in QEMU and walk through the firmware.

  python tools/playground/run.py --qemu QEMU --storage STORAGE.bin [--out DIR]
         [--only ID,ID] [--steps N] [--seed N] [--faps]

Every app is started, gets random keys, and is left with Back. A crash, a
watchdog, a damaged heap, an app that cannot be left or memory that does not come
back is a finding. Each app starts from the same fresh flash, so one finding
does not hide the next; a repeated run with the same seed does the same thing.
Build first: tools/playground/build.ps1. Several emulators run side by side.
"""
import argparse
import concurrent.futures as cf
import json
import os
import random
import re
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / "build_playground"
# build folder, size of the flash, where the files go
BOARDS = {
    "lilygo_t_display_s3": ("build_playground", 0x1000000, 0x520000),
    "m5stick_s3": ("build_playground_m5stick_s3", 0x800000, 0x420000),
}
CRASH = re.compile(
    r"Guru Meditation|abort\(\) was called|CORRUPT HEAP|stack overflow|Stack smashing|"
    r"assert failed|furi_(check|assert|crash)|task_wdt:|Interrupt wdt|rst:0x(?!1 )[0-9a-f]+ |heap=CORRUPT", re.I)


# three times Back opens a locked screen, Left is "Exit" in dialogs, games want it held
LEAVE = ("kbs", "kbs", "kbs", "kls", "kbl")


def make_flash(storage, out, size, storage_at):
    """bootloader + table + app + files, as the web installer writes them"""
    flash = bytearray(b"\xff" * size)
    parts = {0x0: BUILD / "bootloader/bootloader.bin", 0x8000: BUILD / "partition_table/partition-table.bin",
             0x10000: BUILD / "ota_data_initial.bin", 0x20000: BUILD / "furi_esp32.bin"}
    if storage:
        parts[storage_at] = Path(storage)
    for at, path in parts.items():
        data = path.read_bytes()
        flash[at:at + len(data)] = data
    out.write_bytes(flash)


def symbol(name):
    tools = Path.home() / ".espressif/tools/xtensa-esp-elf"
    nm = next(p for p in tools.rglob("xtensa-esp32s3-elf-nm*") if p.is_file())
    table = subprocess.run([nm, BUILD / "furi_esp32.elf"], capture_output=True, text=True, check=True).stdout
    return int(re.search(r"^(\w+) \w " + name + r"$", table, re.M)[1], 16)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Device:
    def __init__(self, qemu, flash, work):
        self.work = work
        work.mkdir(parents=True, exist_ok=True)
        self.flash = work / "flash.bin"
        shutil.copyfile(flash, self.flash)
        self.log = ""
        self.seen = 0
        uart, qmp = free_port(), free_port()
        self.process = subprocess.Popen(
            [str(qemu), "-M", "esp32s3", "-m", "8M", "-display", "none", "-no-reboot", "-no-shutdown",
             "-drive", f"file={self.flash},if=mtd,format=raw",
             "-global", "driver=ssi_psram,property=is_octal,value=true",
             "-serial", f"tcp:127.0.0.1:{uart},server=on,wait=on",
             "-qmp", f"tcp:127.0.0.1:{qmp},server=on,wait=off"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.uart = self.connect(uart)
        self.uart.settimeout(0.05)
        self.qmp = self.connect(qmp)
        self.qmp_file = self.qmp.makefile("rw")
        self.qmp_file.readline()
        self.command("qmp_capabilities")

    @staticmethod
    def connect(port):
        for _ in range(200):
            try:
                return socket.create_connection(("127.0.0.1", port), timeout=5)
            except OSError:
                time.sleep(0.05)
        raise RuntimeError("emulator did not start")

    def command(self, name, **arguments):
        self.qmp_file.write(json.dumps({"execute": name, "arguments": arguments}) + "\n")
        self.qmp_file.flush()
        while True:
            answer = json.loads(self.qmp_file.readline())
            if "return" in answer or "error" in answer:
                return answer

    def pump(self):
        try:
            data = self.uart.recv(65536)
        except (TimeoutError, ConnectionError):
            return
        self.log += data.decode("utf-8", "replace")

    def crashed(self):
        return CRASH.search(self.log)

    def wait(self, pattern, timeout):
        """First match after what was already consumed, None on a crash or a timeout."""
        regex, end = re.compile(pattern), time.monotonic() + timeout
        while time.monotonic() < end:
            self.pump()
            found = regex.search(self.log, self.seen)
            if found:
                self.seen = found.end()
                return found
            if self.crashed() or self.process.poll() is not None:
                self.drain()
                return None
        return None

    def rebooted(self):
        """esp_restart() without a crash; QEMU stops there, see -no-reboot."""
        return self.command("query-status").get("return", {}).get("status") == "shutdown"

    def drain(self):
        """The panic handler is still printing the backtrace."""
        quiet = 0
        while quiet < 6:
            before = len(self.log)
            self.pump()
            quiet = quiet + 1 if len(self.log) == before else 0

    def send(self, line):
        self.uart.sendall(line.encode() + b"\n")

    def state(self, timeout=20):
        self.send("s")
        found = self.wait(r"@state app=(.*?) int=(\d+) largest=(\d+) min=(\d+) psram=(\d+) heap=(\w+)", timeout)
        return found and dict(app=found[1], int=int(found[2]), largest=int(found[3]), min=int(found[4]),
                              psram=int(found[5]), heap=found[6])

    def mono(self, address):
        """The 128x64 frame the firmware sent to the panel last."""
        path = self.work / "frame.bin"
        self.command("pmemsave", val=address, size=1024, filename=str(path).replace("\\", "/"))
        return path.read_bytes()

    def close(self):
        (self.work / "uart.log").write_text(self.log, encoding="utf-8")
        self.process.kill()
        self.process.wait()
        self.uart.close()
        self.qmp.close()
        self.flash.unlink(missing_ok=True)


def save_png(frame, path):
    from PIL import Image
    image = Image.new("1", (128, 64), 1)
    for i, byte in enumerate(frame):
        for bit in range(8):
            if byte >> bit & 1:
                image.putpixel((i % 128, i // 128 * 8 + bit), 0)
    image.resize((512, 256)).save(path)


def test_app(args, flash, app, frame_at, seed):
    rng = random.Random(f"{seed}:{app}")
    name = re.sub(r"\W+", "_", app)
    device = Device(args.qemu, flash, args.out / f"{name}-{seed}")
    result = {"app": app, "seed": seed, "finding": None, "keys": ""}
    try:
        if not device.wait("@ready", 120):
            result["finding"] = "crash at boot" if device.crashed() else "no boot"
            return result
        before = device.state()
        device.send("a" + app)
        started = device.wait(r"@start (\d+)", 60)
        if f"Failed to open file: {app}" in device.log:
            result["skipped"] = True  # the small internal storage does not hold every app
            return result
        if started and started[1] != "0":
            result["finding"] = f"not started: {started[1]}"
        screens = set()
        for step in range(args.steps if started else 0):
            # Ok and Right go deeper; Back now and then, or the walk stays in a corner.
            key = rng.choices("udrlob", weights=[18, 24, 14, 10, 26, 8])[0] + rng.choices("sl", weights=[92, 8])[0]
            result["keys"] += key + " "
            device.send("k" + key)
            time.sleep(0.06)
            device.pump()
            if frame_at and step % 4 == 0:
                frame = device.mono(frame_at)
                if frame not in screens:
                    screens.add(frame)
                    if args.png and len(screens) <= 24:
                        save_png(frame, device.work / f"{step:04}.png")
            if step % 10 == 9:
                state = device.state()
                if not state:
                    break
                if state["app"] == "-":  # left by itself: go back in
                    device.send("a" + app)
                    device.wait(r"@start (\d+)", 30)
        result["screens"] = len(screens)
        for attempt in range(40):
            if device.crashed():
                break
            state = device.state()
            if state and state["app"] == "-":
                device.wait("\x00", 1)  # the desktop may open the Passport for an achievement
                state = device.state()
            if not state or state["app"] == "-":
                break
            device.send(LEAVE[attempt % len(LEAVE)])
            device.wait("\x00", 0.15)
        after = device.state()
        # A cache filled once is not a leak: open it again and again instead.
        rounds = []
        for _ in range(4 if after and after["app"] == "-" else 0):
            device.send("a" + app)
            if not device.wait(r"@start 0", 30):
                break
            for attempt in range(12):
                device.wait("\x00", 0.3)
                state = device.state()
                if not state or state["app"] == "-":
                    break
                device.send(LEAVE[attempt % len(LEAVE)])
            if not state or state["app"] != "-":
                break
            rounds.append(state["int"])
        result["rounds"] = rounds
        if device.crashed():
            result["finding"] = "crash"
        elif not after and device.rebooted():
            result["rebooted"] = True  # some settings restart the device on the way out
        elif not after:
            result["finding"] = "hangs"
        elif after["app"] != "-":
            result["finding"] = f"cannot be left ({after['app']})"
        elif len(rounds) == 4 and all(a - b > 100 for a, b in zip(rounds, rounds[1:])):
            result["finding"] = f"loses memory on every start: {rounds}"
        result["state"] = after
        return result
    except Exception as error:  # a broken run is a finding too, not a reason to stop
        result["finding"] = f"runner: {error!r}"
        return result
    finally:
        if result["finding"]:
            try:
                save_png(device.mono(frame_at), device.work / "last.png")
            except Exception:
                pass
        result["log"] = str(device.work / "uart.log")
        device.close()


def app_ids():
    registry = (BUILD / "esp-idf/main/generated/applications.c").read_text(errors="replace")
    rows = re.findall(r'\{\.app = (\w+), \.name = "[^"]*", \.appid = "([^"]+)"', registry)
    return [appid for entry, appid in rows if not entry.endswith("_srv")]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--qemu", type=Path, required=True)
    parser.add_argument("--storage", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--only")
    parser.add_argument("--faps", type=Path, help="unpacked card: also start its .fap files")
    parser.add_argument("--steps", type=int, default=150)
    parser.add_argument("--seed", type=int, nargs="+", default=[1])
    parser.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 4) // 2))
    parser.add_argument("--png", action="store_true")
    parser.add_argument("--board", choices=BOARDS, default="lilygo_t_display_s3")
    args = parser.parse_args()
    global BUILD
    folder, size, storage_at = BOARDS[args.board]
    BUILD = ROOT / folder
    args.out = args.out or BUILD / "playground"
    args.out.mkdir(parents=True, exist_ok=True)

    flash = args.out / "flash.bin"
    make_flash(args.storage, flash, size, storage_at)
    frame_at = symbol("last_frame")
    apps = args.only.split(",") if args.only else app_ids()
    if args.faps:
        apps += ["/ext/" + p.relative_to(args.faps).as_posix() for p in sorted(args.faps.glob("apps/**/*.fap"))]

    results = []
    with cf.ThreadPoolExecutor(args.jobs) as pool:
        jobs = [pool.submit(test_app, args, flash, app, frame_at, seed) for seed in args.seed for app in apps]
        for job in cf.as_completed(jobs):
            result = job.result()
            results.append(result)
            print(f"{result['app']:<44} seed {result['seed']}  screens {result.get('screens', 0):<4}"
                  f" {result['finding'] or ('not on this board' if result.get('skipped') else
                                           'ok, restarts' if result.get('rebooted') else 'ok')}", flush=True)
    (args.out / "results.json").write_text(json.dumps(results, indent=1))
    return any(r["finding"] for r in results)


if __name__ == "__main__":
    sys.exit(main())
