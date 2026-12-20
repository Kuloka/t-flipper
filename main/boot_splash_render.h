/* Boot splash renderer. Plain C, no ESP-IDF or Furi, so the animation can be
 * rendered to images on a PC. */
#pragma once

#include <stdint.h>

#define SPLASH_W           320
#define SPLASH_H           170
#define SPLASH_DURATION_MS 1800

typedef enum {
    SplashDolphin,
    SplashMrRobot,
    SplashPicture,
    SplashChristmas, /* the dolphin with a hat, in the snow */
} SplashStyle;

/** @param picture for SplashPicture: 40 bytes per row, lowest bit left, 1 = lit */
void boot_splash_select(SplashStyle style, const uint8_t* picture);

/** Prepare everything that depends on time only. Call once per frame. */
void boot_splash_frame(uint32_t t_ms, const char* version);

/** Render rows [y0, y0 + rows) of the prepared frame as byte-swapped RGB565. */
void boot_splash_render(int y0, int rows, uint16_t* out);
