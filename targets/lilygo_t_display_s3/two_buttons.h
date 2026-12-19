/**
 * @file two_buttons.h
 * Six Flipper keys out of two buttons. Pure logic, no hardware access, so
 * tests/host/two_buttons_test.c can run it on a PC.
 *
 *   BOOT click                  Down
 *   BOOT hold                   Up, repeating
 *   KEY  click                  Ok
 *   KEY  hold                   Back (hold on: long Back)
 *   hold BOOT, click KEY        Right (click again to repeat)
 *   hold KEY, click BOOT        Left  (click again to repeat)
 *   hold both                   long Ok
 *
 * "Hold X, click Y" counts only while X has not yet reached its own hold time;
 * after the first click X may stay down as long as needed.
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

#define TWO_BTN_HOLD_MS      400U /* hold BOOT: Up, hold KEY: Back */
#define TWO_BTN_BOTH_MS      500U /* hold both: long Ok */
#define TWO_BTN_REPEAT_MS    150U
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
} TwoBtnEvent;

typedef void (*TwoBtnEmit)(void* ctx, TwoBtnKey key, TwoBtnEvent event);

typedef enum {
    TwoBtnIdle,
    TwoBtnSingle, /* one button down, nothing decided */
    TwoBtnHeld, /* one button passed its hold time */
    TwoBtnBoth, /* second button down, nothing decided */
    TwoBtnChord, /* at least one chord click done, first button still down */
    TwoBtnOkLong, /* both held */
    TwoBtnDrain, /* finished, waiting for both to come up */
} TwoBtnState;

enum {
    TwoBtnBoot = 0,
    TwoBtnKeyPin = 1,
};

typedef struct {
    TwoBtnState state;
    uint8_t first; /* the button that went down first */
    bool back_long;
    uint32_t since;
    uint32_t last_repeat;
} TwoButtons;

static inline void two_buttons_step(
    TwoButtons* b,
    bool boot,
    bool key,
    uint32_t now,
    TwoBtnEmit emit,
    void* ctx) {
    const bool down[2] = {boot, key};
    const bool first = down[b->first];
    const bool second = down[b->first ^ 1];

    switch(b->state) {
    case TwoBtnIdle:
        if(!boot && !key) break;
        b->first = boot ? TwoBtnBoot : TwoBtnKeyPin;
        b->since = now;
        b->state = (boot && key) ? TwoBtnBoth : TwoBtnSingle;
        break;

    case TwoBtnSingle:
        if(second) {
            b->since = now;
            b->state = first ? TwoBtnBoth : TwoBtnDrain;
        } else if(!first) {
            emit(ctx, b->first == TwoBtnBoot ? TwoBtnKeyDown : TwoBtnKeyOk, TwoBtnShort);
            b->state = TwoBtnIdle;
        } else if(now - b->since >= TWO_BTN_HOLD_MS) {
            emit(ctx, b->first == TwoBtnBoot ? TwoBtnKeyUp : TwoBtnKeyBack, TwoBtnShort);
            b->last_repeat = now;
            b->back_long = false;
            b->state = TwoBtnHeld;
        }
        break;

    case TwoBtnHeld:
        if(!first) {
            if(b->back_long) emit(ctx, TwoBtnKeyBack, TwoBtnRelease);
            b->state = second ? TwoBtnDrain : TwoBtnIdle;
        } else if(b->first == TwoBtnBoot) {
            if(now - b->last_repeat >= TWO_BTN_REPEAT_MS) {
                b->last_repeat = now;
                emit(ctx, TwoBtnKeyUp, TwoBtnShort);
            }
        } else if(!b->back_long && now - b->since >= TWO_BTN_BACK_LONG_MS) {
            b->back_long = true;
            emit(ctx, TwoBtnKeyBack, TwoBtnLong);
        }
        break;

    case TwoBtnBoth:
        if(first && second) {
            if(now - b->since >= TWO_BTN_BOTH_MS) {
                emit(ctx, TwoBtnKeyOk, TwoBtnLong);
                b->state = TwoBtnOkLong;
            }
            break;
        }
        emit(ctx, b->first == TwoBtnBoot ? TwoBtnKeyRight : TwoBtnKeyLeft, TwoBtnShort);
        if(first) {
            b->state = TwoBtnChord;
        } else {
            b->state = second ? TwoBtnDrain : TwoBtnIdle;
        }
        break;

    case TwoBtnChord:
        if(second) {
            b->since = now;
            b->state = first ? TwoBtnBoth : TwoBtnDrain;
        } else if(!first) {
            b->state = TwoBtnIdle;
        }
        break;

    case TwoBtnOkLong:
        if(first && second) break;
        emit(ctx, TwoBtnKeyOk, TwoBtnRelease);
        b->state = (first || second) ? TwoBtnDrain : TwoBtnIdle;
        break;

    case TwoBtnDrain:
        if(!first && !second) b->state = TwoBtnIdle;
        break;
    }
}
