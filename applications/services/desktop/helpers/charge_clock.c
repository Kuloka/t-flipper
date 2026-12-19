#include "charge_clock.h"

#include <furi.h>
#include <furi_hal.h>
#include <locale/locale.h>
#include <momentum/momentum.h>
#include <power/power_service/power.h>

#define CLOCK_IDLE_MS  (60 * 1000)
#define CLOCK_POWER_MS 2000
#define USB_PRESENT_V  4.0f

#define DIGIT_W 20
#define DIGIT_H 34
#define STROKE  5

struct ChargeClock {
    ViewPort* view_port;
    Power* power;
    volatile uint32_t touched;
    uint32_t power_checked;
    bool on_usb;
    bool shown;
    DateTime time;
};

/* Segments: 1 top, 2 upper right, 4 lower right, 8 bottom, 16 lower left,
 * 32 upper left, 64 middle. */
static const uint8_t digit_segments[10] = {63, 6, 91, 79, 102, 109, 125, 7, 127, 111};

static void charge_clock_digit(Canvas* canvas, int32_t x, int32_t y, uint8_t digit) {
    const uint8_t on = digit_segments[digit % 10];
    const int32_t half = DIGIT_H / 2;
    const int32_t right = x + DIGIT_W - STROKE;
    if(on & 1) canvas_draw_box(canvas, x, y, DIGIT_W, STROKE);
    if(on & 2) canvas_draw_box(canvas, right, y, STROKE, half + 2);
    if(on & 4) canvas_draw_box(canvas, right, y + half - 2, STROKE, half + 2);
    if(on & 8) canvas_draw_box(canvas, x, y + DIGIT_H - STROKE, DIGIT_W, STROKE);
    if(on & 16) canvas_draw_box(canvas, x, y + half - 2, STROKE, half + 2);
    if(on & 32) canvas_draw_box(canvas, x, y, STROKE, half + 2);
    if(on & 64) canvas_draw_box(canvas, x, y + half - 2, DIGIT_W, STROKE);
}

static void charge_clock_draw(Canvas* canvas, void* context) {
    ChargeClock* clock = context;
    const DateTime now = clock->time;

    canvas_clear(canvas);
    canvas_set_color(canvas, ColorBlack);

    uint8_t hour = now.hour;
    if(locale_get_time_format() == LocaleTimeFormat12h) {
        hour %= 12;
        if(!hour && !momentum_settings.midnight_format_00) hour = 12;
    }

    /* The status bar is above. */
    const int32_t y = 14;
    charge_clock_digit(canvas, 11, y, hour / 10);
    charge_clock_digit(canvas, 36, y, hour % 10);
    if(now.second % 2 == 0) {
        canvas_draw_box(canvas, 62, y + 9, 4, 4);
        canvas_draw_box(canvas, 62, y + 21, 4, 4);
    }
    charge_clock_digit(canvas, 72, y, now.minute / 10);
    charge_clock_digit(canvas, 97, y, now.minute % 10);

    static const char* const days[] = {
        "", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"};
    static const char* const months[] = {
        "", "January", "February", "March", "April", "May", "June", "July", "August",
        "September", "October", "November", "December"};
    char date[40];
    snprintf(
        date,
        sizeof(date),
        "%s, %u %s",
        days[now.weekday <= 7 ? now.weekday : 0],
        now.day,
        months[now.month <= 12 ? now.month : 0]);
    canvas_set_font(canvas, FontSecondary);
    canvas_draw_str_aligned(canvas, 64, 60, AlignCenter, AlignBottom, date);
}

/* The key that wakes the screen does nothing else. */
static void charge_clock_input(InputEvent* event, void* context) {
    UNUSED(event);
    charge_clock_touch(context);
}

ChargeClock* charge_clock_alloc(Gui* gui) {
    ChargeClock* clock = malloc(sizeof(ChargeClock));
    memset(clock, 0, sizeof(*clock));
    clock->touched = furi_get_tick();
    clock->power = furi_record_open(RECORD_POWER);
    clock->view_port = view_port_alloc();
    view_port_enabled_set(clock->view_port, false);
    view_port_draw_callback_set(clock->view_port, charge_clock_draw, clock);
    view_port_input_callback_set(clock->view_port, charge_clock_input, clock);
    /* Not the fullscreen layer: a locked device draws only this one. */
    gui_add_view_port(gui, clock->view_port, GuiLayerDesktop);
    return clock;
}

void charge_clock_touch(ChargeClock* clock) {
    clock->touched = furi_get_tick();
}

void charge_clock_poll(ChargeClock* clock, bool allowed) {
    const uint32_t now = furi_get_tick();
    if(allowed && now - clock->power_checked >= furi_ms_to_ticks(CLOCK_POWER_MS)) {
        PowerInfo info;
        power_get_info(clock->power, &info);
        clock->on_usb = info.is_charging || info.voltage_vbus >= USB_PRESENT_V;
        clock->power_checked = now;
    }

    const bool show = allowed && clock->on_usb &&
                      now - clock->touched >= furi_ms_to_ticks(CLOCK_IDLE_MS);
    if(show != clock->shown) {
        clock->shown = show;
        /* The backlight still dims, but the device must not go to sleep. */
        if(show) {
            furi_hal_power_insomnia_enter();
        } else {
            furi_hal_power_insomnia_exit();
        }
        if(show) furi_hal_rtc_get_datetime(&clock->time);
        view_port_enabled_set(clock->view_port, show);
    } else if(show) {
        DateTime time;
        furi_hal_rtc_get_datetime(&time);
        if(time.second != clock->time.second) {
            clock->time = time;
            view_port_update(clock->view_port);
        }
    }
}
