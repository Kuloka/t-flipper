<p align="center">
  <a href="https://kuloka.github.io/t-flipper/"><img src="docs/media/device.webp" width="100%" alt="A dolphin jumps over the T-Embed CC1101 on a sea of dots, then the device comes apart: wheel, NFC antenna, Sub-GHz module"></a>
</p>

<h1 align="center">T-FLIPPER</h1>

<p align="center">
  Flipper OS for the LilyGO T-Embed CC1101, the T-Display S3, the M5Stack StickS3 and any ESP32-S3 with a screen of your own.
</p>

<p align="center">
  <a href="https://kuloka.github.io/t-flipper/"><img src="https://img.shields.io/badge/Install_from_the_browser-ff8200?style=for-the-badge" alt="Install from the browser"></a>
  <img src="https://img.shields.io/badge/version-2.4.0--own.12-0a0a0a?style=for-the-badge" alt="Version 2.4.0-own.12">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPLv3-0a0a0a?style=for-the-badge" alt="GPLv3"></a>
</p>

A build of [Momentum for T-Embed](https://github.com/ElicoftZ/Momuntum_Flipper_For_T_Embed) with fixes, more boards, its own boot screen and themes. Sub-GHz, NFC, infrared, BadUSB, U2F, Wi-Fi and Bluetooth apps run on hardware that costs a fraction of a Flipper Zero.

<table>
  <tr>
    <td width="36%" rowspan="2" valign="top">
      <img src="docs/media/phone.gif" width="100%" alt="The screen and the buttons of the device in the browser of a phone">
      <br><b>Phone Screen</b><br>
      Scan a QR code and use the device from your phone.
    </td>
    <td width="32%" valign="top">
      <img src="docs/media/pc-deck.gif" width="100%" alt="Track and load of CPU, GPU and memory on the display">
      <br><b>PC Deck</b><br>
      The wheel is the volume of your computer.
    </td>
    <td width="32%" valign="top">
      <img src="docs/media/pet.gif" width="100%" alt="New achievement: Night owl. Then the pages of the passport">
      <br><b>A pet with a memory</b><br>
      Days in a row and 16 achievements.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/media/clock.gif" width="100%" alt="Large clock with the date">
      <br><b>Clock on the charger</b><br>
      After a minute without a key.
    </td>
    <td valign="top">
      <b>Also</b><br>
      Menus that glide with the wheel<br>
      A ring that shows the signal<br>
      Updates over Wi-Fi<br>
      Any GIF as a theme
    </td>
  </tr>
</table>

<img src="docs/media/themes.gif" width="100%" alt="Mr. Robot, the capybara of Momentum and the spiked mask of Watch Dogs">

<img src="docs/media/screens.png" width="100%" alt="Nine screens of the firmware: boot screen, desktop, menu, passport, Sub-GHz, achievements, settings, battery, BadUSB">

[A 40 second walk through the menus](docs/media/demo.gif), recorded in the emulator.

## Install

<img src="docs/media/install.gif" width="100%" alt="The install page: pick the board, press Install, the bar fills, done">


You need Chrome or Edge on a computer and a USB data cable.

1. Open **[kuloka.github.io/t-flipper](https://kuloka.github.io/t-flipper/)**, pick your board and press Install.
2. T-Embed: download `sdcard.zip` on the same page and unpack it into the root of a FAT32 card. The T-Display S3 and the StickS3 get their files together with the firmware.
3. Open qFlipper. The device shows up by itself.

The clip shows the real page with the writing sped up and no board attached.

> [!NOTE]
> Version 2.4.0-own.12 is new. It was tried on a T-Embed; the StickS3, home-made boards and the touch version of the T-Display S3 have not been tested on real hardware. If something is off, [open an issue](https://github.com/Kuloka/t-flipper/issues/new/choose) and attach `crash_log.txt` if there is one. Older versions are under Options on the site.

The T-Embed updates itself over Wi-Fi since own.9: Settings > Update Firmware. The T-Display S3 and the StickS3 have no room for a second firmware and update from the site.

## What this build adds

- **Any screen.** One firmware for ST7789, ILI9341, ST7796 and ST7735 panels from 160x128 to 480x320. The site writes the size and the pins next to the firmware, which reads them when it starts.
- **T-Display S3.** Two buttons give all the keys of a Flipper, and 11.4 MB of the flash stand in for the SD card. The touch version is found by itself.
- **Crash log.** After a crash the device says so and writes the task and the call chain to `crash_log.txt`. [`tools/decode_crash.ps1`](tools/decode_crash.ps1) turns them into source lines.
- **qFlipper without a button.** The device is visible a few seconds after you plug it in. BadUSB and U2F borrow the port and give it back. A PIN keeps it closed.
- **Fixes.** Freezes, NFC recovery, the clock, asset pack loops, shutdown, the FindMy crash.
- **Radios.** Wi-Fi and Bluetooth switch automatically, because both do not fit in memory.
- **Infrared pins** can be chosen in the settings.
- **Boot screen** in full colour: the dolphin, Mr. Robot, Christmas or your own picture, in Settings > Desktop. On the T-Embed the bootloader draws the logo itself, so it is there as soon as the power is on.
- **Live ring.** The LEDs of the T-Embed show the strength of a signal, a running light while NFC works, the charge, green and red for results.
- **PC Deck.** The wheel is the volume of your computer, OK pauses. With [`t-flipper-pc`](site/public/t-flipper-pc.cmd) running on Windows the screen shows the track and the load of CPU, GPU and memory.
- **Phone Screen.** Scan a QR code and use the device from a browser in the same Wi-Fi: its screen and its buttons. A new code every time, and the connection is not encrypted, so only in networks you trust.
- **Clock on the charger**, over the whole screen after a minute without a key.
- **A pet with a memory.** Days in a row, what it likes and 16 achievements, in the Passport.
- **Menus that glide** with the wheel.
- **Apps and themes over USB.** The site puts them on the card without taking it out, and turns any GIF into a theme.

## Boards

<img src="docs/media/boards.webp" width="100%" alt="T-Display S3, StickS3 and T-Embed put themselves together on the water">

| | T-Embed CC1101 | T-Display S3 | M5Stack StickS3 | Other ESP32-S3 |
| --- | --- | --- | --- | --- |
| Input | Wheel and side key | Two buttons, touch | Two buttons | Two or six buttons |
| Screen | 320x170 | 320x170 | 240x135 | Yours, over SPI |
| Sub-GHz | CC1101 | With your own CC1101 | With your own CC1101 on Hat2 | The same, if its pins are free |
| NFC | PN532 | With your own PN532 | With your own PN532 on Grove | With your own PN532 |
| Infrared | Yes | With your own LED | Yes | With your own LED |
| Files | microSD | 11.4 MB of the flash | 3.9 MB of the flash | 11.4 MB of the flash |
| Left out | | Doom, Wolf3D, sound, updates over Wi-Fi | Doom, Wolf3D, microphone, updates over Wi-Fi | The same as T-Display S3 |

StickS3 support is new. It starts and its apps run in the emulator, but nobody has tried it on a real StickS3 yet: the screen, the sound, the battery level and infrared are written after the data sheets. If it does not start, please open an issue.

The last column needs 16 MB of flash and 8 MB of octal PSRAM (N16R8).

### Two buttons

On the StickS3 the side button is BOOT and the big one on the front is KEY.

| | BOOT | KEY | Both |
| --- | --- | --- | --- |
| Click | Up | Down | Switch to left, right and back |
| Hold | Back | OK | Long OK |

After Power Off the T-Display S3 turns on with KEY.

BOOT is also the pin the chip reads when it resets. If the power dips or the chip resets while you hold it, the board can end up in download mode with a dark screen. Nothing is broken: let go of the button and press reset, or unplug the board and plug it in again.

The code of the original project for other boards is still here, but this build is not made for them.

## MrRobot theme

<img src="docs/media/theme.gif" width="512" alt="Six animations of the MrRobot theme">

Six desktop animations, 21 pictures and a terminal font. A fan-made theme: everything is drawn by [`tools/make_mrrobot_pack.py`](tools/make_mrrobot_pack.py), with no stills or logos from the show. It is in `sdcard.zip`, or [on its own](https://kuloka.github.io/t-flipper/releases/mrrobot-theme.zip) for the `asset_packs` folder of any Momentum device. Turn it on in Momentum > Interface > Graphics > Asset Pack.

## Christmas theme

<img src="docs/media/christmas.gif" width="512" alt="Five animations of the Christmas theme">

Five desktop animations and 16 pictures of the dolphin with a hat, drawn by [`tools/make_christmas_pack.py`](tools/make_christmas_pack.py). It is in `sdcard.zip`, or [on its own](https://kuloka.github.io/t-flipper/releases/christmas-theme.zip). Turn it on in the same place, and the boot screen that goes with it in Settings > Desktop > Boot Screen. The internal storage of the StickS3 only has room for the tree.

## Build

ESP-IDF 5.4.1.

```
# T-Embed CC1101
idf.py -B build_t_embed -DFLIPPER_BOARD=lilygo_t_embed_cc1101 build

# T-Display S3
idf.py -B build_t_display_s3 -DFLIPPER_BOARD=lilygo_t_display_s3 -DSDKCONFIG=build_t_display_s3/sdkconfig "-DSDKCONFIG_DEFAULTS=sdkconfig;sdkconfig.defaults.lilygo_t_display_s3" build

# M5Stack StickS3
idf.py -B build_m5stick_s3 -DFLIPPER_BOARD=m5stick_s3 -DSDKCONFIG=build_m5stick_s3/sdkconfig "-DSDKCONFIG_DEFAULTS=sdkconfig;sdkconfig.defaults.m5stick_s3" build
```

Set the environment variable `FLIPPER_BOARD` to the same name first. The site is in [`site/`](site/README.md) and is published by GitHub Actions.

## Credits and license

Based on [Momentum for T-Embed](https://github.com/ElicoftZ/Momuntum_Flipper_For_T_Embed) by ElicoftZ, the [ESP32 port](https://github.com/Sor3nt/Flipper-Zero-ESP32-Port) by Sor3nt, [Momentum Firmware](https://github.com/Next-Flip/Momentum-Firmware) and the original [Flipper Zero firmware](https://github.com/flipperdevices/flipperzero-firmware). Who wrote what is in [CREDITS.md](CREDITS.md), the README of the base project in [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md). The 3D models on the site come from LilyGO's CAD files.

[GPL-3.0](LICENSE). Not affiliated with Flipper Devices or LilyGO.

Use it only on devices and networks you own or are allowed to test, and transmit only on frequencies and at power levels that are legal where you live.
