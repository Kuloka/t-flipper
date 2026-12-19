/**
 * @file furi_hal_screen.h
 * Which panel and buttons are attached.
 *
 * Boards with a fixed screen take it from board.h. The T-Display S3 firmware
 * also runs on any ESP32-S3 (16 MB flash, 8 MB octal PSRAM) with a screen: the
 * web installer writes one FuriHalScreen record to the "boardcfg" partition. A
 * blank partition means a real T-Display S3.
 *
 * The record is built in site/src/services/boardConfig.ts. Keep both in step.
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define FURI_HAL_SCREEN_MAGIC   0x43534654UL /* "TFSC" */
#define FURI_HAL_SCREEN_VERSION 1
#define FURI_HAL_SCREEN_MAX     480 /* longest side, pixels */

enum {
    FuriHalScreenSwapXY = 1 << 0,
    FuriHalScreenMirrorX = 1 << 1,
    FuriHalScreenMirrorY = 1 << 2,
    FuriHalScreenInvert = 1 << 3,
    FuriHalScreenBgr = 1 << 4,
    FuriHalScreenBacklightLow = 1 << 5,
};

/* Little endian, no padding. Pins are -1 when absent. */
typedef struct {
    uint32_t magic;
    uint8_t version;
    uint8_t flags;
    uint16_t width; /* as seen by the user, after rotation */
    uint16_t height;
    int16_t gap_x;
    int16_t gap_y;
    uint16_t spi_mhz;
    int8_t mosi, sclk, cs, dc, rst, bl;
    /* Up, Down, Left, Right, Ok, Back. With only the first two set, the pair
     * works as on the T-Display S3. */
    int8_t buttons[6];
    char name[16];
    uint32_t crc; /* CRC-32 (zlib) of everything above */
} FuriHalScreen;

_Static_assert(sizeof(FuriHalScreen) == 48, "FuriHalScreen is a file format");

/** The panel in use. Valid from the first call on, before any HAL init. */
const FuriHalScreen* furi_hal_screen(void);

/** true when the record of a home-made board is in use */
bool furi_hal_screen_is_custom(void);

/** true when the custom screen or its buttons occupy this GPIO */
bool furi_hal_screen_uses_pin(int pin);

#ifdef __cplusplus
}
#endif
