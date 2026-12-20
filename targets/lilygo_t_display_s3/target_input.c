/**
 * @file target_input.c
 * Input of the LilyGo T-Display S3 and of home-made ESP32-S3 boards:
 *   - two buttons, see two_buttons.h
 *   - three to six buttons, one per key (boardcfg record, furi_hal_screen.h)
 *   - the touch panel of the T-Display S3 Touch, found by itself
 */

#include "target_input.h"
#include "two_buttons.h"

#include <boards/board.h>
#include <furi_hal_display.h>
#include <furi_hal_screen.h>

#include <driver/gpio.h>
#include <driver/i2c.h>

#define TAG "InputButtons"

/* Equal samples in a row, one every 4 ms poll, before a level is believed. */
#define DEBOUNCE_POLLS 4U

#define LONG_MS     500U /* as on a Flipper */
#define REPEAT_MS   150U
#define HINT_MS     700U

typedef struct {
    int8_t gpio; /* -1: no such button */
    uint8_t polls;
    bool raw;
    bool down;
} Button;

/* A key that follows a real button or a finger. */
typedef struct {
    bool down;
    bool was_long;
    uint32_t since;
    uint32_t repeat;
    uint32_t sequence;
} Held;

typedef struct {
    FuriPubSub* pubsub;
    uint32_t* sequence_counter;
} EmitContext;

static Button buttons[InputKeyMAX];
static Held held[InputKeyMAX];
static bool two_only = true;
static TwoButtons machine;
static uint32_t hint_since;
static bool hint_on;

static bool button_poll(Button* button) {
    if(button->gpio < 0) return false;
    const bool raw = gpio_get_level((gpio_num_t)button->gpio) == 0;
    if(raw != button->raw) {
        button->raw = raw;
        button->polls = 1;
    } else if(button->polls < DEBOUNCE_POLLS) {
        button->polls++;
    }
    if(button->polls >= DEBOUNCE_POLLS) button->down = raw;
    return button->down;
}

static void publish(EmitContext* ctx, InputKey key, InputType type, uint32_t sequence) {
    InputEvent event = {
        .sequence_source = INPUT_SEQUENCE_SOURCE_HARDWARE,
        .sequence_counter = sequence,
        .key = key,
        .type = type,
    };
    furi_pubsub_publish(ctx->pubsub, &event);
}

/* ---- two buttons ---- */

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

    if(event == TwoBtnAxis) {
        furi_hal_display_set_hint(
            machine.sideways ? FuriHalDisplayHintSideways : FuriHalDisplayHintUpright);
        hint_since = furi_get_tick();
        hint_on = true;
        return;
    }
    if(event == TwoBtnRelease) {
        publish(ctx, key, InputTypeRelease, *ctx->sequence_counter);
        return;
    }
    /* One sequence number covers a key from its press to its release. */
    const uint32_t sequence = ++(*ctx->sequence_counter);
    publish(ctx, key, InputTypePress, sequence);
    if(event == TwoBtnShort) {
        publish(ctx, key, InputTypeShort, sequence);
        publish(ctx, key, InputTypeRelease, sequence);
    } else {
        publish(ctx, key, InputTypeLong, sequence);
    }
}

/* ---- one button per key ---- */

static void key_follow(EmitContext* ctx, InputKey key, bool down, uint32_t now) {
    Held* h = &held[key];
    if(down && !h->down) {
        h->down = true;
        h->was_long = false;
        h->since = h->repeat = now;
        h->sequence = ++(*ctx->sequence_counter);
        publish(ctx, key, InputTypePress, h->sequence);
    } else if(!down && h->down) {
        h->down = false;
        if(!h->was_long) publish(ctx, key, InputTypeShort, h->sequence);
        publish(ctx, key, InputTypeRelease, h->sequence);
    } else if(down && !h->was_long) {
        if(now - h->since < LONG_MS) return;
        h->was_long = true;
        h->repeat = now;
        publish(ctx, key, InputTypeLong, h->sequence);
    } else if(down && now - h->repeat >= REPEAT_MS) {
        h->repeat = now;
        publish(ctx, key, InputTypeRepeat, h->sequence);
    }
}

#if BOARD_TOUCH_PROBE
/* ---- touch: CST816 of the T-Display S3 Touch ---- */

#define TOUCH_PORT  I2C_NUM_1
#define TOUCH_ADDR  0x15
#define TOUCH_SDA   18
#define TOUCH_SCL   17
#define TOUCH_RST   21
#define TOUCH_POLLS 5U /* one read in 20 ms */
#define TOUCH_WAIT  pdMS_TO_TICKS(5)

static bool touch_found = false;
static InputKey touch_key = InputKeyMAX;

static void touch_init(void) {
    gpio_reset_pin(TOUCH_RST);
    gpio_set_direction(TOUCH_RST, GPIO_MODE_OUTPUT);
    gpio_set_level(TOUCH_RST, 0);
    furi_delay_ms(10);
    gpio_set_level(TOUCH_RST, 1);
    furi_delay_ms(60);

    const i2c_config_t config = {
        .mode = I2C_MODE_MASTER,
        .sda_io_num = TOUCH_SDA,
        .sda_pullup_en = GPIO_PULLUP_ENABLE,
        .scl_io_num = TOUCH_SCL,
        .scl_pullup_en = GPIO_PULLUP_ENABLE,
        .master.clk_speed = 400000,
    };
    if(i2c_param_config(TOUCH_PORT, &config) != ESP_OK ||
       i2c_driver_install(TOUCH_PORT, I2C_MODE_MASTER, 0, 0, 0) != ESP_OK) {
        return;
    }
    const uint8_t no_sleep[] = {0xFE, 0x01};
    for(int attempt = 0; attempt < 3 && !touch_found; attempt++) {
        touch_found =
            i2c_master_write_to_device(
                TOUCH_PORT, TOUCH_ADDR, no_sleep, sizeof(no_sleep), TOUCH_WAIT) == ESP_OK;
        if(!touch_found) furi_delay_ms(10);
    }
    if(touch_found) {
        FURI_LOG_I(TAG, "Touch panel found");
        return;
    }
    /* No panel: give the bus back to a module on the Qwiic socket. */
    i2c_driver_delete(TOUCH_PORT);
    gpio_reset_pin(TOUCH_SDA);
    gpio_reset_pin(TOUCH_SCL);
    gpio_reset_pin(TOUCH_RST);
}

/* The screen as a direction pad: the middle is Ok, the sides are arrows, the
 * top left corner is Back. */
static InputKey touch_zone(int x, int y, int width, int height) {
    if(x < width / 4 && y < height / 3) return InputKeyBack;
    const int nx = (2 * x - width) * 100 / width;
    const int ny = (2 * y - height) * 100 / height;
    if(abs(nx) < 34 && abs(ny) < 34) return InputKeyOk;
    if(abs(nx) > abs(ny)) return nx < 0 ? InputKeyLeft : InputKeyRight;
    return ny < 0 ? InputKeyUp : InputKeyDown;
}

static void touch_poll(EmitContext* ctx, uint32_t now) {
    static uint32_t polls;
    if(++polls % TOUCH_POLLS == 0) {
        const uint8_t reg = 0x02;
        uint8_t raw[5];
        if(i2c_master_write_read_device(
               TOUCH_PORT, TOUCH_ADDR, &reg, 1, raw, sizeof(raw), TOUCH_WAIT) == ESP_OK) {
            const bool down = (raw[0] & 0x0F) == 1;
            if(!down) {
                touch_key = InputKeyMAX;
            } else if(touch_key == InputKeyMAX) {
                /* The panel counts along its portrait sides. The key is chosen
                 * where the finger lands; sliding does not change it. */
                const int tx = (raw[1] & 0x0F) << 8 | raw[2];
                const int ty = (raw[3] & 0x0F) << 8 | raw[4];
                touch_key =
                    touch_zone(ty, BOARD_LCD_V_RES - 1 - tx, BOARD_LCD_H_RES, BOARD_LCD_V_RES);
            }
        }
    }
    for(InputKey key = 0; key < InputKeyMAX; key++) key_follow(ctx, key, key == touch_key, now);
}

#endif

/* ---- target API ---- */

bool input_is_two_buttons(void) {
    return two_only;
}

void target_input_init(void) {
    for(size_t i = 0; i < InputKeyMAX; i++) buttons[i].gpio = -1;

    if(furi_hal_screen_is_custom()) {
        static const InputKey order[] = {
            InputKeyUp, InputKeyDown, InputKeyLeft, InputKeyRight, InputKeyOk, InputKeyBack};
        const int8_t* pins = furi_hal_screen()->buttons;
        for(size_t i = 0; i < COUNT_OF(order); i++) {
            buttons[order[i]].gpio = pins[i];
            if(i >= 2 && pins[i] >= 0) two_only = false;
        }
    } else {
        buttons[InputKeyUp].gpio = BOARD_PIN_BUTTON_BOOT;
        buttons[InputKeyDown].gpio = BOARD_PIN_BUTTON_KEY;
    }

    uint64_t mask = 0;
    for(size_t i = 0; i < InputKeyMAX; i++) {
        if(buttons[i].gpio >= 0) mask |= 1ULL << buttons[i].gpio;
    }
    const gpio_config_t config = {
        .pin_bit_mask = mask,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
    };
    const esp_err_t err = gpio_config(&config);
    if(err != ESP_OK) FURI_LOG_E(TAG, "GPIO config failed: %s", esp_err_to_name(err));

#if BOARD_TOUCH_PROBE
    if(!furi_hal_screen_is_custom()) touch_init();
#endif
}

void target_input_poll(FuriPubSub* pubsub, uint32_t* sequence_counter) {
    EmitContext ctx = {.pubsub = pubsub, .sequence_counter = sequence_counter};
    const uint32_t now = furi_get_tick(); /* the Furi tick is 1 ms */

    if(two_only) {
        const bool first = button_poll(&buttons[InputKeyUp]);
        const bool second = button_poll(&buttons[InputKeyDown]);
        two_buttons_step(&machine, first, second, now, emit, &ctx);
        if(hint_on && now - hint_since >= HINT_MS) {
            hint_on = false;
            furi_hal_display_set_hint(FuriHalDisplayHintNone);
        }
#if BOARD_TOUCH_PROBE
        if(touch_found) touch_poll(&ctx, now);
#endif
        return;
    }

    for(InputKey key = 0; key < InputKeyMAX; key++) {
        key_follow(&ctx, key, button_poll(&buttons[key]), now);
    }
}
