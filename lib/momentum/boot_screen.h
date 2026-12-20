/* What the splash shows at start-up. Kept in NVS, because the splash runs before
 * the SD card is there. */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#define BOOT_SCREEN_W     320
#define BOOT_SCREEN_H     170
#define BOOT_SCREEN_BYTES (BOOT_SCREEN_W / 8 * BOOT_SCREEN_H)
/* "TFBS", then rows of one bit per pixel: the lowest bit is the left one, 1 = lit. */
#define BOOT_SCREEN_FILE  "/ext/boot_screen.bin"

typedef enum {
    BootScreenDolphin,
    BootScreenMrRobot,
    BootScreenPicture,
    BootScreenOff,
    BootScreenChristmas, /* last, because the number is what NVS keeps */
    BootScreenCount,
} BootScreen;

BootScreen boot_screen_get(void);
bool boot_screen_set(BootScreen screen);

/** Copy the picture from the card into flash. @return false without a valid file */
bool boot_screen_import(void);

/** @param[out] out BOOT_SCREEN_BYTES. @return false when there is no picture */
bool boot_screen_load(uint8_t* out);
