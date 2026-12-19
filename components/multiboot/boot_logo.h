/* The logo the bootloader puts on the panel and the splash animation then
 * lights up. Plain data, shared so both draw it dot for dot in one place. */
#pragma once

#include <stdint.h>

#define BOOT_LOGO_W    320 /* the panel it is laid out for */
#define BOOT_LOGO_H    170
#define BOOT_LOGO_CELL 5 /* dot pitch */
#define BOOT_LOGO_DOT  4
#define BOOT_LOGO_ROWS 7
#define BOOT_LOGO_COLS 53
#define BOOT_LOGO_X \
    ((BOOT_LOGO_W - BOOT_LOGO_COLS * BOOT_LOGO_CELL + (BOOT_LOGO_CELL - BOOT_LOGO_DOT)) / 2)
#define BOOT_LOGO_Y   30
#define BOOT_LOGO_DIM 70 /* brightness of the unlit letters, of 255 */

/* "T-FLIPPER", a column per byte, bit 0 = top. */
static const uint8_t boot_logo[BOOT_LOGO_COLS] = {
    0x01, 0x01, 0x7F, 0x01, 0x01, 0, 0x08, 0x08, 0x08, 0x08, 0x08, 0, 0x7F, 0x09, 0x09, 0x09, 0x01, 0,
    0x7F, 0x40, 0x40, 0x40, 0x40, 0, 0x41, 0x41, 0x7F, 0x41, 0x41, 0, 0x7F, 0x09, 0x09, 0x09, 0x06, 0,
    0x7F, 0x09, 0x09, 0x09, 0x06, 0, 0x7F, 0x49, 0x49, 0x49, 0x41, 0, 0x7F, 0x09, 0x19, 0x29, 0x46,
};
