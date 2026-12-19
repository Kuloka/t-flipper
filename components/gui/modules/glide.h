/* Movement of a list: what is drawn lags behind what is selected and catches up in
 * about a tenth of a second. The model always holds the final position, so input and
 * callbacks never wait for the picture. */
#pragma once

#include <momentum/momentum.h>

#include <stdbool.h>
#include <stdint.h>

#define GLIDE_STEP_MS 25

typedef struct {
    int16_t select; /* pixels the highlight still has to go */
    int16_t window; /* the same for the rows */
} Glide;

static inline bool glide_is_moving(const Glide* glide) {
    return glide->select || glide->window;
}

static inline int16_t glide_closer(int16_t left) {
    if(left > 0) return (int16_t)(left - left / 3 - 1);
    if(left < 0) return (int16_t)(left - left / 3 + 1);
    return 0;
}

/** @return true while there is more to go */
static inline bool glide_advance(Glide* glide) {
    glide->select = glide_closer(glide->select);
    glide->window = glide_closer(glide->window);
    return glide_is_moving(glide);
}

/** Call after a step of the selection, with positions from before and after it.
 *  Jumping between the ends of a list would race through all of it: that is instant. */
static inline void glide_moved(
    Glide* glide,
    int32_t position_before,
    int32_t position,
    int32_t window_before,
    int32_t window,
    int32_t row) {
    const int32_t by = position_before - position;
    const int32_t select = glide->select + by * row;
    const int32_t rows = glide->window + (window_before - window) * row;
    if(!momentum_settings.smooth_menus || by > 2 || by < -2 || select > 4 * row ||
       select < -4 * row || rows > 4 * row || rows < -4 * row) {
        glide->select = glide->window = 0;
        return;
    }
    glide->select = (int16_t)select;
    glide->window = (int16_t)rows;
}
