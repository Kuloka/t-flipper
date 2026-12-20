#!/usr/bin/env python3
"""Add a Momentum build (esp/momentum-tembed) to public/releases and the manifest.

  python tools/add_momentum_release.py --version 2.4.0-own.6 --board t-embed-cc1101 \\
      --build-dir C:/Users/me/esp/momentum-tembed/build_t_embed --notes notes.txt

Boards without an SD slot also need --storage, the image made by
tools/make_flash_storage.py of the firmware.
notes.txt holds one release note per line. Older releases stay listed, so the
site can roll back to them.
"""
import argparse
import hashlib
import json
import shutil
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "releases"

# (name, offset, path inside the build directory, description)
IMAGES = [
    ("bootloader.bin", "0x0000", "bootloader/bootloader.bin", "ESP32-S3 bootloader"),
    ("partition-table.bin", "0x8000", "partition_table/partition-table.bin", "Partition table"),
    ("ota_data_initial.bin", "0x10000", "ota_data_initial.bin", "OTA data reset"),
    ("furi_esp32.bin", "0x20000", "furi_esp32.bin", "Firmware image"),
]

# id in src/devices.ts -> (text in the firmware image, hardware, offset of the storage partition)
BOARDS = {
    "t-embed-cc1101": (None, "LilyGO T-Embed CC1101 / CC1101 Plus (ESP32-S3, 16MB flash, 8MB PSRAM)", None),
    "t-display-s3": ("T-Display", "LilyGO T-Display S3 (ESP32-S3, 16MB flash, 8MB PSRAM)", "0x520000"),
    "m5stick-s3": ("StickS3", "M5Stack StickS3 (ESP32-S3-PICO-1, 8MB flash, 8MB PSRAM)", "0x420000"),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", required=True)
    ap.add_argument("--board", required=True, choices=BOARDS)
    ap.add_argument("--storage", type=Path)
    ap.add_argument("--channel", default="stable", choices=["stable", "beta", "development"])
    ap.add_argument("--build-dir", required=True, type=Path)
    ap.add_argument("--notes", required=True, type=Path)
    args = ap.parse_args()

    app = (args.build_dir / "furi_esp32.bin").read_bytes()
    if args.version.encode() not in app:
        raise SystemExit(f"furi_esp32.bin does not contain version {args.version}: wrong build?")
    header = app[48:80].rstrip(b"\0").decode()  # what the site and the updater read
    if header != args.version:
        raise SystemExit(f"the image header says {header}, not {args.version}: run idf.py reconfigure")
    marker, hardware, storage_offset = BOARDS[args.board]
    if [m for m, _, _ in BOARDS.values() if m and m.encode() in app] != ([marker] if marker else []):
        raise SystemExit(f"furi_esp32.bin was not built for {args.board}")
    if bool(storage_offset) != bool(args.storage):
        raise SystemExit("--storage is needed for boards without an SD slot, and only for them")
    images = [(name, offset, args.build_dir / source, text) for name, offset, source, text in IMAGES]
    if args.storage:
        images.append(("storage.bin", storage_offset, args.storage, "Files that other boards keep on the SD card"))

    folder = f"v{args.version}/{args.board}"
    target = OUT / folder
    target.mkdir(parents=True, exist_ok=True)
    files = []
    for name, offset, source, description in images:
        data = source.read_bytes()
        shutil.copyfile(source, target / name)
        files.append({
            "name": name, "offset": offset, "url": f"{folder}/{name}",
            "sha256": hashlib.sha256(data).hexdigest(), "size": len(data),
            "description": description, **({"storage": True} if name == "storage.bin" else {}),
        })

    if args.channel == "stable" and not args.storage:
        # What the device asks for, see wlan_update_source.c. Pages cannot redirect, so
        # the latest image is there twice.
        ota = OUT / "ota" / args.board
        ota.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(args.build_dir / "furi_esp32.bin", ota / "furi_esp32.bin")
        (ota / "version.txt").write_text(args.version + "\n", encoding="utf-8")

    path = OUT / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    today = date.today().isoformat()
    notes = [line.strip() for line in args.notes.read_text(encoding="utf-8").splitlines() if line.strip()]
    release = {
        "version": args.version, "board": args.board, "channel": args.channel, "date": today, "notes": notes,
        "placeholder": False,
        "hardware": [hardware],
        **({} if args.storage else {"sdcard": "sdcard.zip", "sdcardSize": (OUT / "sdcard.zip").stat().st_size}), "files": files,
    }
    manifest["updated"] = today
    manifest["releases"] = [release] + [r for r in manifest["releases"] if (r["version"], r["board"]) != (args.version, args.board)]
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"v{args.version} for {args.board} -> {args.channel}, {sum(f['size'] for f in files)} bytes")


main()
