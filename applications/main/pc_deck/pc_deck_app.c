/* A media remote for the computer on the other end of the cable, which also shows
 * the track that plays and how busy the machine is.
 *
 * The keys are plain USB media keys and need nothing on the computer. The track and
 * the load come from a small program (site/public/t-flipper-pc.cmd) that runs the
 * "pc" command of this app over the serial port. */
#include "pc_deck_link.h"

#include <furi.h>
#include <furi_hal_light.h>
#include <furi_hal_usb_hid.h>
#include <cli/cli.h>
#include <gui/elements.h>
#include <gui/gui.h>
#include <input/input.h>
#include <notification/notification_messages.h>

#include <stdio.h>

#define LINK_LOST_MS  5000
#define SCROLL_GAP    24
#define SCROLL_MS     45
#define SCROLL_REST   1500
#define TEXT_X        13
#define MESSAGE_MS    900

typedef struct {
    FuriMutex* mutex; /* guards state, last_line and message */
    PcDeckState state;
    uint32_t last_line; /* 0 = nothing came yet */
    const char* message;
    uint32_t message_at;
    uint32_t track_at; /* the scroll starts over with a new track */
    volatile bool running;
    volatile int32_t sessions;
    FuriMessageQueue* input;
} PcDeck;

/* ------------------------------------------------------------------ link */

static void pc_deck_line(PcDeck* deck, const char* line) {
    furi_mutex_acquire(deck->mutex, FuriWaitForever);
    if(pc_deck_parse(&deck->state, line)) {
        deck->last_line = furi_get_tick();
        if(line[0] == 'T') deck->track_at = deck->last_line;
        if(line[0] == 'S' && deck->state.values[PcDeckCpu] >= 0) {
            furi_hal_light_hint(
                FuriHalLightHintLevel,
                (uint8_t)(MIN(deck->state.values[PcDeckCpu], 100) * 255 / 100));
        }
    }
    furi_mutex_release(deck->mutex);
}

static void pc_deck_cli(PipeSide* pipe, FuriString* args, void* context) {
    UNUSED(args);
    PcDeck* deck = context;
    __atomic_add_fetch(&deck->sessions, 1, __ATOMIC_SEQ_CST);

    /* The program waits for this line to know that the app is open. */
    static const char hello[] = "T-FLIPPER PC 1\r\n";
    pipe_send(pipe, hello, sizeof(hello) - 1);

    char* line = malloc(PC_DECK_LINE);
    size_t used = 0;
    bool overflow = false;
    while(deck->running && pipe_state(pipe) == PipeStateOpen) {
        char chunk[64];
        size_t count = MIN(pipe_bytes_available(pipe), sizeof(chunk));
        if(!count) {
            furi_delay_ms(10);
            continue;
        }
        count = pipe_receive(pipe, chunk, count);
        for(size_t i = 0; i < count; i++) {
            if(chunk[i] == 0x03) { /* Ctrl+C */
                deck = NULL;
                break;
            }
            if(chunk[i] == '\n' || chunk[i] == '\r') {
                line[used] = '\0';
                if(used && !overflow) pc_deck_line(deck, line);
                used = 0;
                overflow = false;
            } else if(used < PC_DECK_LINE - 1) {
                line[used++] = chunk[i];
            } else {
                overflow = true;
            }
        }
        if(!deck) break;
    }
    free(line);
    __atomic_sub_fetch(&((PcDeck*)context)->sessions, 1, __ATOMIC_SEQ_CST);
}

/* ---------------------------------------------------------------- screen */

static void draw_text(Canvas* canvas, const PcDeckText* text, int y, uint32_t age) {
    const int room = 128 - TEXT_X;
    const int loop = text->width + SCROLL_GAP;
    int shift = 0;
    if(text->width > room) {
        const uint32_t period = SCROLL_REST + (uint32_t)loop * SCROLL_MS;
        const uint32_t at = age % period;
        shift = at < SCROLL_REST ? 0 : (int)((at - SCROLL_REST) / SCROLL_MS);
    }
    const int stride = (text->width + 7) / 8;
    for(int x = 0; x < room; x++) {
        int source = x + shift;
        if(text->width > room) source %= loop;
        if(source >= text->width) continue;
        for(int row = 0; row < PC_DECK_TEXT_H; row++) {
            if(text->bits[row * stride + source / 8] >> (source % 8) & 1) {
                canvas_draw_dot(canvas, TEXT_X + x, y + row);
            }
        }
    }
}

static void draw_load(Canvas* canvas, int y, const char* name, int percent, int degrees) {
    canvas_draw_str(canvas, 0, y + 8, name);
    canvas_draw_frame(canvas, 20, y + 1, 56, 7);
    if(percent > 0) canvas_draw_box(canvas, 21, y + 2, MIN(percent, 100) * 54 / 100, 5);
    char text[12];
    if(percent >= 0) {
        snprintf(text, sizeof(text), "%d%%", percent);
        canvas_draw_str_aligned(canvas, 101, y + 8, AlignRight, AlignBottom, text);
    }
    if(degrees > 0) {
        snprintf(text, sizeof(text), "%dC", degrees);
        canvas_draw_str_aligned(canvas, 127, y + 8, AlignRight, AlignBottom, text);
    }
}

static void draw_play(Canvas* canvas, bool playing) {
    if(playing) {
        for(int i = 0; i < 4; i++) canvas_draw_line(canvas, 2 + i, 2 + i, 2 + i, 8 - i);
    } else {
        canvas_draw_box(canvas, 1, 2, 2, 7);
        canvas_draw_box(canvas, 5, 2, 2, 7);
    }
}

static void pc_deck_draw(Canvas* canvas, void* context) {
    PcDeck* deck = context;
    furi_mutex_acquire(deck->mutex, FuriWaitForever);
    const uint32_t now = furi_get_tick();
    const bool linked = deck->last_line && now - deck->last_line < furi_ms_to_ticks(LINK_LOST_MS);
    const bool message = deck->message && now - deck->message_at < furi_ms_to_ticks(MESSAGE_MS);

    canvas_clear(canvas);
    canvas_set_font(canvas, FontSecondary);
    if(message) {
        canvas_set_font(canvas, FontPrimary);
        canvas_draw_str_aligned(canvas, 64, 12, AlignCenter, AlignCenter, deck->message);
        canvas_set_font(canvas, FontSecondary);
    }
    if(linked) {
        const int16_t* v = deck->state.values;
        if(!message) {
            if(deck->state.title.width) {
                draw_play(canvas, v[PcDeckPlaying] == 1);
                draw_text(canvas, &deck->state.title, 0, now - deck->track_at);
                draw_text(canvas, &deck->state.artist, 12, now - deck->track_at);
            } else {
                canvas_draw_str_aligned(canvas, 64, 12, AlignCenter, AlignCenter, "Nothing is playing");
            }
        }
        canvas_draw_line(canvas, 0, 26, 127, 26);
        draw_load(canvas, 30, "CPU", v[PcDeckCpu], v[PcDeckCpuTemp]);
        draw_load(canvas, 42, "GPU", v[PcDeckGpu], v[PcDeckGpuTemp]);
        draw_load(canvas, 54, "RAM", v[PcDeckRam], -1);
    } else {
        if(!message) {
            canvas_set_font(canvas, FontPrimary);
            canvas_draw_str_aligned(
                canvas,
                64,
                12,
                AlignCenter,
                AlignCenter,
                furi_hal_hid_is_connected() ? "PC Deck" : "Plug in the USB cable");
            canvas_set_font(canvas, FontSecondary);
        }
        canvas_draw_line(canvas, 0, 23, 127, 23);
        canvas_draw_str(canvas, 0, 33, "Up, down: volume");
        canvas_draw_str(canvas, 0, 42, "OK: play, hold: next track");
        canvas_draw_str(canvas, 0, 53, "Track and load: start");
        canvas_draw_str(canvas, 0, 62, "t-flipper-pc on the computer");
    }
    furi_mutex_release(deck->mutex);
}

/* ------------------------------------------------------------------ keys */

static void pc_deck_input(InputEvent* event, void* context) {
    PcDeck* deck = context;
    furi_message_queue_put(deck->input, event, 0);
}

static void pc_deck_key(PcDeck* deck, uint16_t key, const char* message) {
    /* Without a computer the report would wait for its timeout on every click. */
    if(furi_hal_hid_is_connected()) {
        furi_hal_hid_consumer_key_press(key);
        furi_delay_ms(8);
        furi_hal_hid_consumer_key_release(key);
    } else {
        message = "No computer";
    }
    furi_mutex_acquire(deck->mutex, FuriWaitForever);
    deck->message = message;
    deck->message_at = furi_get_tick();
    furi_mutex_release(deck->mutex);
}

int32_t pc_deck_app(void* p) {
    UNUSED(p);
    PcDeck* deck = malloc(sizeof(PcDeck));
    memset(deck, 0, sizeof(PcDeck));
    for(int i = 0; i < PcDeckValueCount; i++) deck->state.values[i] = -1;
    deck->mutex = furi_mutex_alloc(FuriMutexTypeNormal);
    deck->input = furi_message_queue_alloc(16, sizeof(InputEvent));
    deck->running = true;

    ViewPort* view_port = view_port_alloc();
    view_port_draw_callback_set(view_port, pc_deck_draw, deck);
    view_port_input_callback_set(view_port, pc_deck_input, deck);
    Gui* gui = furi_record_open(RECORD_GUI);
    gui_add_view_port(gui, view_port, GuiLayerFullscreen);
    NotificationApp* notification = furi_record_open(RECORD_NOTIFICATION);
    notification_message(notification, &sequence_display_backlight_enforce_on);
    CliRegistry* cli = furi_record_open(RECORD_CLI);
    cli_registry_add_command(cli, "pc", CliCommandFlagParallelSafe, pc_deck_cli, deck);

    InputEvent event;
    while(true) {
        if(furi_message_queue_get(deck->input, &event, furi_ms_to_ticks(45)) == FuriStatusOk) {
            const bool tap = event.type == InputTypeShort;
            const bool turn = tap || event.type == InputTypeRepeat;
            if(event.key == InputKeyBack && tap) break;
            if(event.key == InputKeyUp && turn) {
                pc_deck_key(deck, HID_CONSUMER_VOLUME_INCREMENT, "Volume +");
            } else if(event.key == InputKeyDown && turn) {
                pc_deck_key(deck, HID_CONSUMER_VOLUME_DECREMENT, "Volume -");
            } else if(event.key == InputKeyOk && tap) {
                pc_deck_key(deck, HID_CONSUMER_PLAY_PAUSE, "Play / pause");
            } else if(
                (event.key == InputKeyOk && event.type == InputTypeLong) ||
                (event.key == InputKeyRight && tap)) {
                pc_deck_key(deck, HID_CONSUMER_SCAN_NEXT_TRACK, "Next track");
            } else if(event.key == InputKeyLeft && tap) {
                pc_deck_key(deck, HID_CONSUMER_SCAN_PREVIOUS_TRACK, "Previous track");
            }
        }
        view_port_update(view_port);
    }

    /* No new sessions, then wait for the one that may still be in the callback. */
    cli_registry_delete_command(cli, "pc");
    deck->running = false;
    do {
        furi_delay_ms(50);
    } while(__atomic_load_n(&deck->sessions, __ATOMIC_SEQ_CST));
    furi_record_close(RECORD_CLI);

    notification_message(notification, &sequence_display_backlight_enforce_auto);
    furi_record_close(RECORD_NOTIFICATION);
    view_port_enabled_set(view_port, false);
    gui_remove_view_port(gui, view_port);
    furi_record_close(RECORD_GUI);
    view_port_free(view_port);
    furi_message_queue_free(deck->input);
    furi_mutex_free(deck->mutex);
    free(deck);
    return 0;
}
