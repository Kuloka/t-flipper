"""The list of apps and themes on the page, out of sdcard.zip.

Names and icons come from the apps themselves. The page reads the files from the
same sdcard.zip, so nothing is stored twice. Run it after every change of the zip:

    python tools/make_store.py public/releases/sdcard.zip src/assets/store.json
"""

import json
import struct
import sys
import zipfile

# path in the zip: (group, what it does, what else it needs)
APPS = {
    "apps/Games/doom.fap": ("Games", "The shareware episode", ["apps_data/doom/"]),
    "apps/Games/wolf3d.fap": ("Games", "The shareware episode", ["apps_data/wolf3d/"]),
    "apps/Games/tetris.fap": ("Games", "Falling blocks", []),
    "apps/Games/snake20.fap": ("Games", "Snake with levels and speed", []),
    "apps/Games/t_embed_snake.fap": ("Games", "Snake steered with the wheel", []),
    "apps/Games/asteroids.fap": ("Games", "Shoot the rocks", []),
    "apps/Games/flipper_pong.fap": ("Games", "Pong against the device", []),
    "apps/Games/hotspot_arcade.fap": ("Games", "Party games on your phones over Wi-Fi", ["apps_assets/hotspot_arcade/"]),
    "apps/Games/blackjack.fap": ("Games", "Cards against the dealer", []),
    "apps/Games/blackjack_split.fap": ("Games", "Blackjack where pairs can be split", []),
    "apps/Games/roulette.fap": ("Games", "Red, black or a number", []),
    "apps/Games/flipperzero_slots.fap": ("Games", "Three reels", []),
    "apps/Games/dice_app.fap": ("Games", "Dice from D4 to D100", []),
    "apps/Games/tamagotchi_p1.fap": ("Games", "Emulator, needs your own ROM", []),
    "apps/Tools/pomodoro_timer.fap": ("Tools", "Work and rest by the clock", []),
    "apps/Tools/analog_clock.fap": ("Tools", "A clock with hands", []),
    "apps/Tools/trackerflipx.fap": ("Tools", "Where your hours go", []),
    "apps/Tools/voice_notes.fap": ("Tools", "Records and plays speech", []),
    "apps/Tools/mic_level.fap": ("Tools", "Loudness meter", []),
    "apps/Tools/mic_waterfall.fap": ("Tools", "Spectrum of the sound around", []),
    "apps/Tools/mic_logger.fap": ("Tools", "Writes loudness to the card", []),
    "apps/Tools/mic_sonar.fap": ("Tools", "Distance by echo", []),
    "apps/Tools/ultrasonic.fap": ("Tools", "Tones above hearing", []),
    "apps/Tools/tone_gen.fap": ("Tools", "Any tone from the speaker", []),
    "apps/Tools/counter.fap": ("Tools", "Counts clicks", []),
    "apps/Tools/multi_counter.fap": ("Tools", "Several counters at once", []),
    "apps/Tools/text_viewer.fap": ("Tools", "Reads text files", []),
    "apps/Tools/caesar_cipher.fap": ("Tools", "The oldest cipher", []),
    "apps/Tools/vin_decoder.fap": ("Tools", "What the number of a car says", []),
    "apps/Tools/fordradiocode.fap": ("Tools", "Code of a Ford radio by its serial number", []),
    "apps/Misc/totp.fap": ("Tools", "One-time codes for two-factor login", []),
    "apps/SubGhz/spectrum_analyzer.fap": ("Radio", "Which frequencies are busy", []),
    "apps/SubGhz/weather_station.fap": ("Radio", "Shows weather sensors nearby", []),
    "apps/SubGhz/pocsag_pager.fap": ("Radio", "Reads pager messages", []),
    "apps/SubGhz/wmbuster.fap": ("Radio", "Reads wireless utility meters", []),
    "apps/SubGhz/sub_analyzer.fap": ("Radio", "Takes recorded signals apart", []),
    "apps/flipper_xremote.fap": ("Radio", "One remote out of several", []),
    "apps/NFC/nfc_rfid_detector.fap": ("NFC", "Tells if a reader is near", []),
    "apps/NFC/passy.fap": ("NFC", "Reads your own e-passport", []),
    "apps/rfid2_reader.fap": ("NFC", "For an RFID2 module", []),
}
THEMES = {
    "Christmas": ("Christmas", "Five animations, the dolphin with a hat"),
    "MrRobot": ("Mr. Robot", "Six animations, font and icons"),
    "WatchDogs": ("Watch Dogs", "Animations and icons"),
    "Momentum": ("Momentum", "The look of the Momentum firmware"),
}


def manifest(fap: bytes):
    """Name and icon out of the .fapmeta section of an app."""
    (sections,) = struct.unpack_from("<I", fap, 32)
    step, count, names = struct.unpack_from("<HHH", fap, 46)
    (strings,) = struct.unpack_from("<I", fap, sections + names * step + 16)
    for i in range(count):
        name, _, _, _, at, _ = struct.unpack_from("<6I", fap, sections + i * step)
        if fap[strings + name :].startswith(b".fapmeta\0"):
            meta = fap[at:]
            icon = meta[53:74] if meta[52] else b""
            # ten rows of two bytes behind a zero
            return meta[20:52].split(b"\0")[0].decode("latin1"), icon[1:].hex() if icon[:1] == b"\0" else ""
    raise SystemExit("not an app")


def main():
    source, target = sys.argv[1:3]
    with zipfile.ZipFile(source) as z:
        sizes = {i.filename: i.file_size for i in z.infolist() if not i.is_dir()}

        def weight(paths):
            found = [n for p in paths for n in sizes if (n.startswith(p) if p.endswith("/") else n == p)]
            if not found:
                raise SystemExit(f"not in the zip: {paths}")
            return sum(sizes[n] for n in found)

        items = []
        for path, (group, text, extra) in APPS.items():
            name, icon = manifest(z.read(path))
            items.append(
                {"group": group, "name": name, "text": text, "icon": icon, "path": path, "file": sizes[path]}
                | {"size": weight([path, *extra]), "extra": extra}
            )
        for folder, (name, text) in THEMES.items():
            path = f"asset_packs/{folder}/"
            items.append(
                {"group": "Themes", "name": name, "text": text, "icon": "", "path": path, "file": 0}
                | {"size": weight([path]), "extra": []}
            )
    with open(target, "w", encoding="utf8", newline="\n") as f:
        f.write("[\n" + ",\n".join("  " + json.dumps(i) for i in items) + "\n]\n")
    print(len(items), "entries")


main()
