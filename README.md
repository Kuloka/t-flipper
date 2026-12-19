<p align="center">
  <img src="site/public/logo.svg" width="72" alt="">
</p>

<h1 align="center">T-FLIPPER</h1>

<p align="center">
  Flipper OS for two ESP32 boards: LilyGO T-Embed CC1101 and T-Display S3.<br>
  <a href="https://kuloka.github.io/t-flipper/"><b>Install it from the browser</b></a>
</p>

<p align="center">
  <img src="docs/media/device.gif" width="720" alt="The T-Embed CC1101 comes apart: wheel, NFC antenna, Sub-GHz module">
</p>

A build of [Momentum for T-Embed](https://github.com/ElicoftZ/Momuntum_Flipper_For_T_Embed) with fixes, a second board, its own boot screen and a theme. Sub-GHz, NFC, infrared, BadUSB, U2F, Wi-Fi and Bluetooth apps run on hardware that costs a fraction of a Flipper Zero.

## Install

You need Chrome or Edge on a computer and a USB data cable.

1. Open **[kuloka.github.io/t-flipper](https://kuloka.github.io/t-flipper/)**, pick your board and press Install.
2. T-Embed: download `sdcard.zip` on the same page and unpack it into the root of a FAT32 card. The T-Display S3 gets its files together with the firmware.
3. Open qFlipper. The device shows up by itself.

> [!NOTE]
> Version 2.4.0-own.7 builds for both boards, but the T-Display S3 version and the automatic qFlipper mode have not been confirmed on real devices yet. If something is off, [open an issue](https://github.com/Kuloka/t-flipper/issues). Older versions are under Options on the site.

Update from the site too. Settings > Update Firmware on the device looks for releases of the original projects, not of this one.

## What this build adds

- **T-Display S3.** Two buttons give all the keys of a Flipper, and 11.4 MB of the flash stand in for the SD card.
- **qFlipper without a button.** The device is visible a few seconds after you plug it in. BadUSB and U2F borrow the port and give it back. A PIN keeps it closed.
- **Fixes.** Freezes, NFC recovery, the clock, asset pack loops, shutdown, the FindMy crash.
- **Radios.** Wi-Fi and Bluetooth switch automatically, because both do not fit in memory.
- **Infrared pins** can be chosen in the settings.
- **Boot screen** in full colour, with a dolphin.

## Boards

| | T-Embed CC1101 | T-Display S3 |
| --- | --- | --- |
| Input | Wheel and side key | Two buttons |
| Sub-GHz | CC1101 | With your own CC1101 |
| NFC | PN532 | With your own PN532 |
| Infrared | Yes | With your own LED |
| Files | microSD | 11.4 MB of the flash |
| Left out | | Doom, Wolf3D, sound, updates over Wi-Fi |

The code of the original project for other boards is still here, but this build is not made for them.

## MrRobot theme

<img src="docs/media/theme.gif" width="512" alt="Six animations of the MrRobot theme">

Six desktop animations, 21 pictures and a terminal font. A fan-made theme: everything is drawn by [`tools/make_mrrobot_pack.py`](tools/make_mrrobot_pack.py), with no stills or logos from the show. It is in `sdcard.zip`, or [on its own](https://kuloka.github.io/t-flipper/releases/mrrobot-theme.zip) for the `asset_packs` folder of any Momentum device. Turn it on in Momentum > Interface > Graphics > Asset Pack.

## Build

ESP-IDF 5.4.1.

```
# T-Embed CC1101
idf.py -B build_t_embed -DFLIPPER_BOARD=lilygo_t_embed_cc1101 build

# T-Display S3
idf.py -B build_t_display_s3 -DFLIPPER_BOARD=lilygo_t_display_s3 -DSDKCONFIG=build_t_display_s3/sdkconfig "-DSDKCONFIG_DEFAULTS=sdkconfig;sdkconfig.defaults.lilygo_t_display_s3" build
```

Set the environment variable `FLIPPER_BOARD` to the same name first. The site is in [`site/`](site/README.md) and is published by GitHub Actions.

## Credits and license

Based on [Momentum for T-Embed](https://github.com/ElicoftZ/Momuntum_Flipper_For_T_Embed) by ElicoftZ, the [ESP32 port](https://github.com/Sor3nt/Flipper-Zero-ESP32-Port) by Sor3nt, [Momentum Firmware](https://github.com/Next-Flip/Momentum-Firmware) and the original [Flipper Zero firmware](https://github.com/flipperdevices/flipperzero-firmware). Who wrote what is in [CREDITS.md](CREDITS.md), the README of the base project in [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md). The 3D models on the site come from LilyGO's CAD files.

[GPL-3.0](LICENSE). Not affiliated with Flipper Devices or LilyGO.

Use it only on devices and networks you own or are allowed to test, and transmit only on frequencies and at power levels that are legal where you live.
