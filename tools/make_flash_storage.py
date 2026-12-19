#!/usr/bin/env python3
"""Make the storage partition of boards that have no SD slot (T-Display S3).

  python tools/make_flash_storage.py SD_DIR OUT.bin

SD_DIR is the unpacked sdcard.zip. Every file takes whole 4 KB clusters, so the
image holds what is useful on this board, not the whole package, and leaves
room for the user's own files. Run it with the Python of ESP-IDF (it needs
IDF_PATH and the construct package).
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TABLE = ROOT / "partitions_t_display_s3_16mb.csv"
FREE_WANTED = 2_500_000  # bytes left for the user

FOLDERS = [
    "asset_packs/MrRobot", "asset_packs/Momentum", "nfc/assets", "subghz/assets",
    "lfrfid", "u2f", "ble", "wifi", "webfs", "badusb", "apps_data/js_app", "apps_data/nfc", "apps_assets/hotspot_arcade",
    "apps",
]
# one file per kind of appliance; the 800 separate remotes would not fit
FILES = ["infrared/assets/*.ir", "dolphin/firstboot.bin"]
# These apps were compiled with the pins of the T-Embed (Doom and Wolf3D would
# drive the display bus of this board as a speaker), or need its microphone,
# speaker or nRF24.
SKIP_APPS = {
    "doom", "wolf3d", "fz_nrf24_jammer", "rfid2_reader", "t_embed_snake", "proto_pirate",
    "mic_level", "mic_logger", "mic_sonar", "mic_waterfall", "tone_gen", "ultrasonic", "voice_notes",
}
DOLPHIN = [
    "L1_Waves_128x50", "L1_Laptop_128x51", "L1_Recording_128x51", "L1_Read_books_128x64", "L1_Sleep_128x64",
    "L1_Boxing_128x64", "L1_Cry_128x64", "L2_Hacking_pc_128x64", "L2_Soldering_128x64", "L3_Lab_research_128x54",
]
EMPTY = ["infrared", "nfc", "subghz", "subghz_remote", "ibutton", "authenticator", "macro", "backup", "apps_data/findmy"]


def collect(sd, stage):
    for folder in FOLDERS:
        shutil.copytree(sd / folder, stage / folder, dirs_exist_ok=True)
    for fap in (stage / "apps").rglob("*.fap"):
        if fap.stem in SKIP_APPS:
            fap.unlink()
    for pattern in FILES:
        for path in sd.glob(pattern):
            target = stage / path.relative_to(sd)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
    for name in DOLPHIN:
        shutil.copytree(sd / "dolphin" / name, stage / "dolphin" / name)
    head, *entries = re.split(r"\n\n(?=Name: )", (sd / "dolphin/manifest.txt").read_text().strip())
    kept = [e for e in entries if e.split("\n")[0][6:].strip() in DOLPHIN]
    assert len(kept) == len(DOLPHIN), "animation missing in dolphin/manifest.txt"
    (stage / "dolphin/manifest.txt").write_text("\n\n".join([head, *kept]) + "\n", newline="\n")
    for name in EMPTY:
        (stage / name).mkdir(parents=True, exist_ok=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sd", type=Path)
    ap.add_argument("out", type=Path)
    args = ap.parse_args()

    row = next(line for line in TABLE.read_text().splitlines() if line.startswith("storage,"))
    size = int(row.split(",")[4], 16)
    generator = Path(os.environ["IDF_PATH"]) / "components/fatfs/wl_fatfsgen.py"
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / "sd"
        stage.mkdir()
        collect(args.sd, stage)
        files = [p for p in stage.rglob("*") if p.is_file()]
        used = sum(-(-p.stat().st_size // 4096) for p in files) * 4096
        used += sum(4096 * (1 + len(list(p.iterdir())) * 96 // 4096) for p in stage.rglob("*") if p.is_dir())
        print(f"{len(files)} files, {used} of {size} bytes")
        if size - used < FREE_WANTED:
            raise SystemExit("too much: less than 2.5 MB would stay free")
        subprocess.run([sys.executable, str(generator), str(stage), "--long_name_support", "--use_default_datetime",
                        "--partition_size", str(size), "--output_file", str(args.out)], check=True)
        check(args.out, stage, size)


def check(image, stage, size):
    """Read the image back with a small FAT reader of our own and compare every file."""
    data = image.read_bytes()
    assert len(data) == size
    assert int.from_bytes(data[-4096 + 4 : -4096 + 8], "little") == size, "no wear levelling header"
    fat = data[4096:]  # the first sector is the spare one of the wear levelling
    u16 = lambda at: int.from_bytes(fat[at : at + 2], "little")
    sector, per_cluster, reserved, tables, root_entries, table_size = u16(11), fat[13], u16(14), fat[16], u16(17), u16(22)
    total = u16(19) or int.from_bytes(fat[32:36], "little")
    root = (reserved + tables * table_size) * sector
    first = root + root_entries * 32
    cluster = per_cluster * sector
    is12 = (total - first // sector) // per_cluster < 4085

    def follow(n):
        out = bytearray()
        while 2 <= n < (0xFF8 if is12 else 0xFFF8):
            out += fat[first + (n - 2) * cluster : first + (n - 1) * cluster]
            base = reserved * sector
            if is12:
                v = u16(base + n * 3 // 2)
                n = v >> 4 if n & 1 else v & 0xFFF
            else:
                n = u16(base + n * 2)
        return bytes(out)

    found = {}

    def walk(table, prefix):
        parts = {}
        for at in range(0, len(table), 32):
            e = table[at : at + 32]
            if e[0] == 0:
                break
            if e[0] == 0xE5:
                continue
            if e[11] == 0x0F:
                parts[e[0] & 0x3F] = (e[1:11] + e[14:26] + e[28:32]).decode("utf-16-le")
                continue
            short = e[:8].decode("latin-1").rstrip() + ("." + e[8:11].decode("latin-1").rstrip() if e[8:11].strip() else "")
            name = "".join(parts[k] for k in sorted(parts)).split("\0")[0].rstrip("\uffff") or short
            parts = {}
            if short in (".", "..") or e[11] & 8:
                continue
            start, length = int.from_bytes(e[26:28], "little"), int.from_bytes(e[28:32], "little")
            if e[11] & 0x10:
                walk(follow(start), prefix + name + "/")
            else:
                found[(prefix + name).lower()] = follow(start)[:length]

    walk(fat[root:first], "")
    want = {p.relative_to(stage).as_posix().lower(): p.read_bytes() for p in stage.rglob("*") if p.is_file()}
    missing = sorted(set(want) - set(found))
    wrong = [k for k in want if k in found and want[k] != found[k]]
    if missing or wrong or len(found) != len(want):
        raise SystemExit(f"image check failed: missing {missing[:5]}, wrong {wrong[:5]}, {len(found)} != {len(want)}")
    print(f"read back: all {len(want)} files match")


main()
