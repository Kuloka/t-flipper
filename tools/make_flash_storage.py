#!/usr/bin/env python3
"""Make the storage partition of boards that have no SD slot.

  python tools/make_flash_storage.py SD_DIR OUT.bin [--board m5stick_s3]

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

FOLDERS = [
    "asset_packs/MrRobot", "asset_packs/Christmas", "asset_packs/Momentum", "nfc/assets", "subghz/assets",
    "lfrfid", "u2f", "ble", "wifi", "webfs", "badusb", "apps_data/js_app", "apps_data/nfc", "apps_assets/hotspot_arcade", "apps_assets/totp",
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
# The StickS3 has 3.9 MB for files. Parsers and apps for radio modules it does
# not carry stay out; one can copy them over from sdcard.zip.
STICK_SKIP_FOLDERS = {"asset_packs/Momentum", "apps_data/nfc", "apps_assets/hotspot_arcade"}
STICK_SKIP_APPS = (SKIP_APPS - {"tone_gen", "ultrasonic"}) | {
    "hotspot_arcade", "passy", "tagtinker", "wmbuster", "weather_station", "pocsag_pager", "nfc_rfid_detector",
    "flipper_xremote", "tamagotchi_p1", "trackerflipx", "blackjack_split", "vin_decoder",
}
STICK_DOLPHIN = ["L1_Waves_128x50", "L1_Laptop_128x51", "L1_Sleep_128x64"]
STICK_ROBOT = ["ROBOT_MASK", "ROBOT_ELLIOT", "ROBOT_TERMINAL"]
STICK_XMAS = ["XMAS_TREE"]
STICK_IR = ["infrared/assets/fans.ir", "infrared/assets/leds.ir", "infrared/assets/bluray_dvd.ir"]
# table, bytes left for the user, folders and apps left out
BOARDS = {
    "lilygo_t_display_s3": ("partitions_t_display_s3_16mb.csv", 2_200_000, set(), SKIP_APPS),
    "m5stick_s3": ("partitions_m5stick_s3_8mb.csv", 650_000, STICK_SKIP_FOLDERS, STICK_SKIP_APPS),
}
DOLPHIN = [
    "L1_Waves_128x50", "L1_Laptop_128x51", "L1_Recording_128x51", "L1_Read_books_128x64", "L1_Sleep_128x64",
    "L1_Boxing_128x64", "L1_Cry_128x64", "L2_Hacking_pc_128x64", "L2_Soldering_128x64", "L3_Lab_research_128x54",
]
EMPTY = ["infrared", "nfc", "subghz", "subghz_remote", "ibutton", "authenticator", "macro", "backup", "apps_data/findmy"]


def animations(sd, stage, folder, names):
    """Copy only these animations and drop the others from the manifest."""
    for old in [p for p in (stage / folder).glob("*") if p.is_dir()]:
        shutil.rmtree(old)
    for name in names:
        shutil.copytree(sd / folder / name, stage / folder / name)
    head, *entries = re.split(r"\n\n(?=Name: )", (sd / folder / "manifest.txt").read_text().strip())
    kept = [e for e in entries if e.split("\n")[0][6:].strip() in names]
    assert len(kept) == len(names), f"animation missing in {folder}/manifest.txt"
    (stage / folder / "manifest.txt").write_text("\n\n".join([head, *kept]) + "\n", newline="\n")


def collect(sd, stage, board, skip_folders, skip_apps):
    for folder in FOLDERS:
        if folder in skip_folders:
            continue
        shutil.copytree(sd / folder, stage / folder, dirs_exist_ok=True)
    for fap in (stage / "apps").rglob("*.fap"):
        if fap.stem in skip_apps:
            fap.unlink()
    for pattern in FILES:
        for path in sd.glob(pattern):
            target = stage / path.relative_to(sd)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
    animations(sd, stage, "dolphin", STICK_DOLPHIN if board == "m5stick_s3" else DOLPHIN)
    if board == "m5stick_s3":
        animations(sd, stage, "asset_packs/MrRobot/Anims", STICK_ROBOT)
        animations(sd, stage, "asset_packs/Christmas/Anims", STICK_XMAS)
        for name in STICK_IR:
            (stage / name).unlink()
    for name in EMPTY:
        (stage / name).mkdir(parents=True, exist_ok=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sd", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--board", choices=BOARDS, default="lilygo_t_display_s3")
    args = ap.parse_args()
    table, free_wanted, skip_folders, skip_apps = BOARDS[args.board]

    row = next(line for line in (ROOT / table).read_text().splitlines() if line.startswith("storage,"))
    size = int(row.split(",")[4], 16)
    generator = Path(os.environ["IDF_PATH"]) / "components/fatfs/wl_fatfsgen.py"
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / "sd"
        stage.mkdir()
        collect(args.sd, stage, args.board, skip_folders, skip_apps)
        files = [p for p in stage.rglob("*") if p.is_file()]
        used = sum(-(-p.stat().st_size // 4096) for p in files) * 4096
        used += sum(4096 * (1 + len(list(p.iterdir())) * 96 // 4096) for p in stage.rglob("*") if p.is_dir())
        print(f"{len(files)} files, {used} of {size} bytes")
        if size - used < free_wanted:
            raise SystemExit(f"too much: less than {free_wanted} bytes would stay free")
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
