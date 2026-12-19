/**
 * @file target_input.c
 * Input driver for the LilyGo T-Display S3: two buttons. See two_buttons.h for
 * what each click and hold does.
 */

#include "target_input.h"
#include "two_buttons.h"

#include <boards/board.h>
#include <driver/gpio.h>

#define TAG "InputTwoButtons"

/* Equal samples in a row, one every 4 ms poll, before a level is believed. */
#define DEBOUNCE_POLLS 4U

typedef struct {
    gpio_num_t gpio;
    uint8_t polls;
    bool raw;
    bool down;
} Button;

typedef struct {
    FuriPubSub* pubsub;
    uint32_t* sequence_counter;
} EmitContext;

static Button buttons[2] = {
    [TwoBtnBoot] = {.gpio = (gpio_num_t)BOARD_PIN_BUTTON_BOOT},
    [TwoBtnKeyPin] = {.gpio = (gpio_num_t)BOARD_PIN_BUTTON_KEY},
};
static TwoButtons machine;

static bool button_poll(Button* button) {
    const bool raw = gpio_get_level(button->gpio) == 0;
    if(raw != button->raw) {
        button->raw = raw;
        button->polls = 1;
    } else if(button->polls < DEBOUNCE_POLLS) {
        button->polls++;
    }
    if(button->polls >= DEBOUNCE_POLLS) button->down = raw;
    return button->down;
}

static void publish(EmitContext* ctx, InputKey key, InputType type) {
    InputEvent event = {
        .sequence_source = INPUT_SEQUENCE_SOURCE_HARDWARE,
        .sequence_counter = *ctx->sequence_counter,
        .key = key,
        .type = type,
    };
    furi_pubsub_publish(ctx->pubsub, &event);
}

static void emit(void* context, TwoBtnKey two_key, TwoBtnEvent event) {
    static const InputKey keys[] = {
        [TwoBtnKeyUp] = InputKeyUp,
        [TwoBtnKeyDown] = InputKeyDown,
        [TwoBtnKeyRight] = InputKeyRight,
        [TwoBtnKeyLeft] = InputKeyLeft,
        [TwoBtnKeyOk] = InputKeyOk,
        [TwoBtnKeyBack] = InputKeyBack,
    };
    EmitContext* ctx = context;
    const InputKey key = keys[two_key];

    if(event == TwoBtnRelease) {
        publish(ctx, key, InputTypeRelease);
        return;
    }
    /* One sequence number covers a key from its press to its release. */
    (*ctx->sequence_counter)++;
    publish(ctx, key, InputTypePress);
    if(event == TwoBtnShort) {
        publish(ctx, key, InputTypeShort);
        publish(ctx, key, InputTypeRelease);
    } else {
        publish(ctx, key, InputTypeLong);
    }
}

void target_input_init(void) {
    const gpio_config_t config = {
        .pin_bit_mask = (1ULL << BOARD_PIN_BUTTON_BOOT) | (1ULL << BOARD_PIN_BUTTON_KEY),
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
    };
    const esp_err_t err = gpio_config(&config);
    if(err != ESP_OK) FURI_LOG_E(TAG, "GPIO config failed: %s", esp_err_to_name(err));
}

void target_input_poll(FuriPubSub* pubsub, uint32_t* sequence_counter) {
    EmitContext ctx = {.pubsub = pubsub, .sequence_counter = sequence_counter};
    const bool boot = button_poll(&buttons[TwoBtnBoot]);
    const bool key = button_poll(&buttons[TwoBtnKeyPin]);
    /* The constants above are milliseconds; the Furi tick is 1 ms. */
    two_buttons_step(&machine, boot, key, furi_get_tick(), emit, &ctx);
}
