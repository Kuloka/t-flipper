# T-FLIPPER web flasher

Installs the T-FLIPPER build of Momentum on a LilyGO T-Embed CC1101 (Plus), a T-Display S3, an M5Stack StickS3 or an ESP32-S3 with a screen of its own over USB. React, Vite, Web Serial and esptool-js.

```
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # dist/
```

Works in Chrome and Edge, over HTTPS or on localhost.

## What Install does

1. Connects to the bootloader and refuses any chip other than an ESP32-S3.
2. Downloads every image and checks its size and SHA-256. Nothing is written if one does not match.
3. Writes the images to the offsets in the manifest. esptool compares the MD5 of each one with what the chip reads back.
4. Restarts the device.

The T-Display S3 and the StickS3 have no SD slot, so their releases also carry `storage.bin`, the contents of their file partition. It is written only if the partition has no file system yet, unless Options says otherwise: an update keeps the user's files.

Since 2.4.0-own.7 the running firmware shows up as a Flipper Zero (0483:5740), so that qFlipper finds it without a button. esptool cannot reach the bootloader through that port. The site opens it at 1200 baud and closes it, the firmware returns to USB-JTAG/Serial (303a:1001) for two minutes, and the user allows that port once.

The T-Display S3 firmware reads its screen and pins from a 48-byte record at 0x12000. `src/services/boardConfig.ts` builds it for "Other screen"; for a T-Display S3 the sector is written blank.

"Show my device here", Apps and Your theme talk to the running firmware (0483:5740) with the protocol of qFlipper: `src/services/device.ts`. Apps and ready themes are read out of `sdcard.zip` with range requests, so they are not stored twice. After a change of that zip, or to add an app, edit and run `tools/make_store.py`.

If the device does not answer, unplug it, hold BOOT (on the T-Embed: the wheel pressed in), plug it back in and try again.

## Adding a release

The firmware is in the root of this repository. After building it:

```
python tools/add_momentum_release.py --version 2.4.0-own.12 --board t-embed-cc1101 --build-dir <repo>/build_t_embed --notes notes.txt
python tools/add_momentum_release.py --version 2.4.0-own.12 --board t-display-s3 --build-dir <repo>/build_t_display_s3 --storage storage.bin --notes notes.txt
python tools/add_momentum_release.py --version 2.4.0-own.12 --board m5stick-s3 --build-dir <repo>/build_m5stick_s3 --storage stick.bin --notes notes.txt
npm run build
```

`notes.txt` has one note per line. `storage.bin` comes from `tools/make_flash_storage.py` of the firmware. The script copies the images to `public/releases/` and puts the release first in `manifest.json`. Older releases stay in the Version list for going back.

| Image | Offset |
| --- | --- |
| bootloader.bin | 0x0000 |
| partition-table.bin | 0x8000 |
| ota_data_initial.bin | 0x10000 |
| furi_esp32.bin | 0x20000 |
| screen settings (T-Display S3) | 0x12000 |
| storage.bin (T-Display S3) | 0x520000 |
| storage.bin (StickS3) | 0x420000 |

## Code

- `src/App.tsx`: the page and the install flow
- `src/devices.ts`: the supported boards, their texts, controls and the poses of the 3D models. A new board starts here
- `src/device/Stage.tsx`: the 3D device behind the page, its display and the scroll that takes it apart
- `src/device/sea.ts`: the sea, the sun and the dolphin of the first screen. `wall.ts` is the grid of dots behind the parts
- `src/device/rig.ts`, `tembed.ts`, `tdisplay.ts`, `stick.ts`, `custom.ts`: the parts and materials of the models
- `src/flipper/`: the demo on the display. `ui.json` holds fonts and icons of the firmware, made by `tools/make_site_ui.py`
- `src/components/Store.tsx`: apps and themes for the card
- `src/components/ThemeEditor.tsx` and `src/services/theme.ts`: a GIF becomes a theme or a boot screen
- `public/t-flipper-pc.cmd`: the Windows side of the PC Deck app. `t-flipper-pc test` prints what it would send
- `src/components/Front.tsx`, `src/device/fronts.ts`: the boards from the front with a live screen
- `src/components/Logo.tsx` and `public/logo.svg`: the logo, the same drawing twice
- `src/assets/theme.*`: preview of the MrRobot theme, made by `tools/make_theme_preview.py` from the pack that `tools/make_mrrobot_pack.py` of the firmware draws; `christmas.*` the same for the Christmas pack
- `src/xmas.ts`: the Christmas look, by itself from 1 December to 10 January or with the snowflake in the header
- `src/assets/*.glb`: made by `tools/step_to_glb.py` from LilyGO's STEP files. Those are not in this repository: put the ones from `3D_files/` of their T-Embed-CC1101 repository and `dimensions/` of T-Display-S3 into `cad/` to run it. The display, battery, NFC antenna, CC1101 and nRF24 boards of the T-Embed are not in those files; `tembed.ts` builds them after photos
- `src/splash/`: the boot animation, ported from `main/boot_splash_render.c` of the firmware
- `src/services/`: Web Serial, flashing and release downloads
