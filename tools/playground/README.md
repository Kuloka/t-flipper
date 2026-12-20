# Playground

Runs the T-Display S3 firmware in an emulated ESP32-S3 (QEMU) and walks through
the apps with random keys until something breaks. No board needed.

## Run

1. Get QEMU from the [Espressif releases](https://github.com/espressif/qemu/releases)
   (`qemu-xtensa-softmmu`, 9.2.2 or newer: older ones have no 8 MB PSRAM).
2. Build the firmware into `build_playground/`:

   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\playground\build.ps1
   # M5Stack StickS3: add -Board m5stick_s3 here and --board m5stick_s3 to run.py
   ```

3. Walk through the apps:

   ```powershell
   python tools\playground\run.py --qemu <qemu-system-xtensa.exe> --storage <storage.bin> --png
   ```

| Option | Meaning |
|---|---|
| `--storage` | image of the internal storage; without it the storage starts blank |
| `--only a,b` | only these app ids |
| `--faps DIR` | also the `.fap` files of an unpacked card |
| `--seed 1 2 3` | other random keys; the same seed repeats the same walk |
| `--steps`, `--jobs` | keys per app, emulators at a time |

Each run leaves `uart.log` (and PNGs) in `<out>/<app>-<seed>/`, the overview is
`results.json`. The build has heap poisoning and stack checks on, so a use after
free crashes at once instead of now and then.

## What it does not cover

`component/playground.c` replaces what QEMU has no model of. So these are not
tested here and need a real board:

- Wi-Fi and Bluetooth: both report "no memory", apps only show that they cope
- the CC1101 and everything else on SPI: reads zeros
- infrared and Sub-GHz transmit: a packet "takes" 50 ms, the encoder does not run
- USB
- T-Embed parts: SD card, encoder, LED ring, sound, onboard NFC
