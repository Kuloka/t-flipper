/* What site/public/t-flipper-pc.cmd sends over the serial port, one line each:
 *
 *   T <width> <hex>     title of the track, as a picture: any language, no fonts here
 *   A <width> <hex>     artist, the same
 *   S <cpu> <gpu> <ram> <cpu C> <gpu C> <playing>     -1 = not known
 *
 * Pictures have PC_DECK_TEXT_H rows, a whole number of bytes each, lowest bit left.
 * Plain C, so it is tested on a PC. */
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define PC_DECK_TEXT_H 12
#define PC_DECK_TEXT_W 512
#define PC_DECK_LINE   (8 + PC_DECK_TEXT_W / 8 * PC_DECK_TEXT_H * 2)

typedef struct {
    uint16_t width;
    uint8_t bits[PC_DECK_TEXT_W / 8 * PC_DECK_TEXT_H];
} PcDeckText;

typedef enum {
    PcDeckCpu,
    PcDeckGpu,
    PcDeckRam,
    PcDeckCpuTemp,
    PcDeckGpuTemp,
    PcDeckPlaying,
    PcDeckValueCount,
} PcDeckValue;

typedef struct {
    PcDeckText title, artist;
    int16_t values[PcDeckValueCount];
} PcDeckState;

static inline int pc_deck_hex(char c) {
    if(c >= '0' && c <= '9') return c - '0';
    if(c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}

/** Apply one line. @return false and leave the state alone when it is malformed */
static inline bool pc_deck_parse(PcDeckState* state, const char* line) {
    if((line[0] != 'T' && line[0] != 'A' && line[0] != 'S') || line[1] != ' ') return false;
    char* at = (char*)line + 2;

    if(line[0] == 'S') {
        int16_t values[PcDeckValueCount];
        for(int i = 0; i < PcDeckValueCount; i++) {
            char* end;
            const long value = strtol(at, &end, 10);
            if(end == at || value < -1 || value > 999) return false;
            values[i] = (int16_t)value;
            at = end;
        }
        memcpy(state->values, values, sizeof(values));
        return true;
    }

    char* hex;
    const long width = strtol(at, &hex, 10);
    if(hex == at || width < 0 || width > PC_DECK_TEXT_W) return false;
    while(*hex == ' ') hex++;
    const size_t size = (size_t)(width + 7) / 8 * PC_DECK_TEXT_H;
    if(strlen(hex) != size * 2) return false;
    for(size_t i = 0; i < size * 2; i++) {
        if(pc_deck_hex(hex[i]) < 0) return false;
    }
    PcDeckText* text = line[0] == 'T' ? &state->title : &state->artist;
    for(size_t i = 0; i < size; i++) {
        text->bits[i] = (uint8_t)(pc_deck_hex(hex[i * 2]) << 4 | pc_deck_hex(hex[i * 2 + 1]));
    }
    text->width = (uint16_t)width;
    return true;
}
