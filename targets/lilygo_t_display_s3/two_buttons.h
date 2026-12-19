/**
 * @file two_buttons.h
 * Six Flipper keys out of two buttons. Pure logic, no hardware access, so
 * tests/host/two_buttons_test.c can run it on a PC.
 *
 *              BOOT          KEY
 *   click      Up            Down
 *   hold       Back          Ok
 *   both, click    the pair becomes Left / Right, or Up / Down again
 *   both, hold     long Ok
 *
 * Holding BOOT on gives a long Back. Arrows are sent on release: until then a
 * press may still turn into a hold or into both buttons.
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

#define TWO_BTN_HOLD_MS      350U
#define TWO_BTN_BOTH_MS      500U
#define TWO_BTN_BACK_LONG_MS 1200U

typedef enum {
    TwoBtnKeyUp,
    TwoBtnKeyDown,
    TwoBtnKeyRight,
    TwoBtnKeyLeft,
    TwoBtnKeyOk,
    TwoBtnKeyBack,
} TwoBtnKey;

typedef enum {
    TwoBtnShort, /* a whole click: press, short, release */
    TwoBtnLong, /* press, long; stays down until TwoBtnRelease */
    TwoBtnRelease,
    TwoBtnAxis, /* the pair changed direction; key is not used */
} TwoBtnEvent;

typedef void (*TwoBtnEmit)(void* ctx, TwoBtnKey key, TwoBtnEvent event);

typedef enum {
    TwoBtnIdle,
    TwoBtnSingle, /* one button down, nothing decided */
    TwoBtnHeld, /* BOOT passed its hold time, may become a long Back */
    TwoBtnBoth, /* both down, nothing decided */
    TwoBtnOkLong, /* both held */
    TwoBtnDrain, /* finished, waiting for both to come up */
} TwoBtnState;

typedef struct {
    TwoBtnState state;
    bool key_first; /* the button of TwoBtnSingle: KEY, not BOOT */
    bool sideways;
    bool back_long;
    uint32_t since;
} TwoButtons;

static inline void two_buttons_step(
    TwoButtons* b,
    bool boot,
    bool key,
    uint32_t now,
    TwoBtnEmit emit,
    void* ctx) {
    const uint32_t held = now - b->since;

    switch(b->state) {
    case TwoBtnIdle:
        if(!boot && !key) break;
        b->key_first = !boot;
        b->since = now;
        b->state = (boot && key) ? TwoBtnBoth : TwoBtnSingle;
        break;

    case TwoBtnSingle:
        if(boot && key) {
            b->since = now;
            b->state = TwoBtnBoth;
        } else if(!(b->key_first ? key : boot)) {
            const TwoBtnKey up = b->sideways ? TwoBtnKeyLeft : TwoBtnKeyUp;
            const TwoBtnKey down = b->sideways ? TwoBtnKeyRight : TwoBtnKeyDown;
            emit(ctx, b->key_first ? down : up, TwoBtnShort);
            b->state = TwoBtnIdle; /* the other one may be down already */
        } else if(held >= TWO_BTN_HOLD_MS) {
            emit(ctx, b->key_first ? TwoBtnKeyOk : TwoBtnKeyBack, TwoBtnShort);
            b->back_long = false;
            b->state = b->key_first ? TwoBtnDrain : TwoBtnHeld;
        }
        break;

    case TwoBtnHeld:
        if(!boot) {
            if(b->back_long) emit(ctx, TwoBtnKeyBack, TwoBtnRelease);
            b->state = TwoBtnDrain;
        } else if(!b->back_long && held >= TWO_BTN_BACK_LONG_MS) {
            b->back_long = true;
            emit(ctx, TwoBtnKeyBack, TwoBtnLong);
        }
        break;

    case TwoBtnBoth:
        if(!boot || !key) {
            b->sideways = !b->sideways;
            emit(ctx, TwoBtnKeyOk, TwoBtnAxis);
            b->state = TwoBtnDrain;
        } else if(held >= TWO_BTN_BOTH_MS) {
            emit(ctx, TwoBtnKeyOk, TwoBtnLong);
            b->state = TwoBtnOkLong;
        }
        break;

    case TwoBtnOkLong:
        if(boot && key) break;
        emit(ctx, TwoBtnKeyOk, TwoBtnRelease);
        b->state = TwoBtnDrain;
        break;

    case TwoBtnDrain:
        if(!boot && !key) b->state = TwoBtnIdle;
        break;
    }
}
