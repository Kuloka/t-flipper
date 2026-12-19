/* The 128x64 picture on a panel it does not divide: 2.4 panel pixels per pixel on a
 * T-Embed. Copying the nearest pixel would make one line of a letter 3 wide and the
 * next one 2. So a panel pixel on a border takes a share of both sides, and every
 * line carries the same amount of ink wherever it falls.
 * Plain C, so it is tested on a PC. For a panel not smaller than the picture. */
#pragma once

#include <stddef.h>
#include <stdint.h>

#define SCALE_FULL 16 /* a panel pixel inside one picture pixel */

typedef struct {
    uint8_t first; /* picture pixel under the start of the panel pixel */
    uint8_t share; /* its part, 0..SCALE_FULL; the rest belongs to the next one */
} DisplayScale;

static inline void display_scale_init(DisplayScale* map, size_t panel, size_t picture) {
    for(size_t i = 0; i < panel; i++) {
        const size_t first = i * picture / panel;
        /* Where that picture pixel ends, in sixteenths of a panel pixel from here. */
        const size_t end =
            ((first + 1) * panel * SCALE_FULL + picture / 2) / picture - i * SCALE_FULL;
        map[i].first = (uint8_t)first;
        map[i].share = (uint8_t)(end > SCALE_FULL ? SCALE_FULL : end);
    }
}

/** Ink of one panel row per picture column, 0..SCALE_FULL.
 *  @param data u8g2 tiles: data[y / 8 * width + x], the lowest bit on top
 *  @param ink  width + 1 entries, the last one stays empty */
static inline void display_scale_row(
    const uint8_t* data, size_t width, size_t height, DisplayScale y, uint8_t* ink) {
    const size_t next = y.first + 1u < height ? y.first + 1u : y.first;
    const uint8_t* upper = data + y.first / 8 * width;
    const uint8_t* lower = data + next / 8 * width;
    for(size_t x = 0; x < width; x++) {
        ink[x] = (uint8_t)((upper[x] >> (y.first & 7) & 1) * y.share +
                           (lower[x] >> (next & 7) & 1) * (SCALE_FULL - y.share));
    }
    ink[width] = ink[width - 1];
}

static inline uint32_t display_scale_ink(const uint8_t* ink, DisplayScale x) {
    return (ink[x.first] * x.share + ink[x.first + 1u] * (SCALE_FULL - x.share) +
            SCALE_FULL / 2) / SCALE_FULL;
}

/** @param ink 0 = all `paper`, SCALE_FULL = all `pen`. Colors as the panel takes
 *  them: RGB565 with the bytes swapped. */
static inline uint16_t display_scale_mix(uint16_t paper, uint16_t pen, uint32_t ink) {
    /* Green moves to the upper half: room between the channels for the product. */
    const uint32_t mask = 0x07E0F81Fu;
    uint32_t a = __builtin_bswap16(paper);
    uint32_t b = __builtin_bswap16(pen);
    a = (a | a << 16) & mask;
    b = (b | b << 16) & mask;
    uint32_t c = ((a * (SCALE_FULL - ink) + b * ink) / SCALE_FULL) & mask;
    return __builtin_bswap16((uint16_t)(c | c >> 16));
}
