#include "phone_screen_qr.h"
#include "phone_screen_server.h"

#include <furi.h>
#include <gui/elements.h>
#include <gui/gui.h>
#include <wlan_hal.h>

#define CONNECT_TIMEOUT_MS 20000

typedef enum {
    StateConnecting,
    StateNoWifi,
    StateOff,
    StateOn,
} State;

typedef struct {
    FuriMutex* mutex;
    FuriMessageQueue* input;
    State state;
    Qr qr;
    char host[16];
    char code[PHONE_SCREEN_CODE_LEN + 1];
    bool watched;
} PhoneApp;

static void phone_app_draw(Canvas* canvas, void* context) {
    PhoneApp* app = context;
    furi_mutex_acquire(app->mutex, FuriWaitForever);
    canvas_clear(canvas);
    canvas_set_color(canvas, ColorBlack);
    if(app->state != StateOn) {
        canvas_set_font(canvas, FontPrimary);
        canvas_draw_str_aligned(canvas, 64, 14, AlignCenter, AlignBottom, "Phone Screen");
        canvas_set_font(canvas, FontSecondary);
        const char* text = app->state == StateConnecting ? "Connecting to Wi-Fi..." :
                           app->state == StateOff ? "Use this device from\na phone in the same Wi-Fi" :
                                                    "No Wi-Fi. Connect once\nin the WiFi app, then retry";
        elements_multiline_text_aligned(canvas, 64, 24, AlignCenter, AlignTop, text);
        if(app->state == StateNoWifi) elements_button_center(canvas, "Retry");
        if(app->state == StateOff) elements_button_center(canvas, "Start");
    } else {
        for(int y = 0; y < QR_SIZE; y++) {
            for(int x = 0; x < QR_SIZE; x++) {
                if(app->qr.dark[y][x]) canvas_draw_box(canvas, 5 + x * 2, 7 + y * 2, 2, 2);
            }
        }
        canvas_set_font(canvas, FontPrimary);
        canvas_draw_str(canvas, 62, 12, app->watched ? "Connected" : "Scan me");
        canvas_set_font(canvas, FontSecondary);
        canvas_draw_str(canvas, 62, 25, app->host);
        canvas_draw_str(canvas, 62, 36, "Code");
        canvas_draw_str(canvas, 86, 36, app->code);
        canvas_draw_str(canvas, 62, 50, "OK: stop");
        canvas_draw_str(canvas, 62, 60, "Back: keep on");
    }
    furi_mutex_release(app->mutex);
}

static void phone_app_input(InputEvent* event, void* context) {
    PhoneApp* app = context;
    if(event->type == InputTypeShort) furi_message_queue_put(app->input, event, 0);
}

static void phone_app_set(PhoneApp* app, State state) {
    char url[40] = "";
    if(state == StateOn) phone_screen_url(url, sizeof(url));
    furi_mutex_acquire(app->mutex, FuriWaitForever);
    app->state = state;
    if(state == StateOn) {
        qr_make(&app->qr, url);
        strlcpy(app->code, phone_screen_code(), sizeof(app->code));
        strlcpy(app->host, url + strlen("http://"), sizeof(app->host));
        app->host[strcspn(app->host, "/")] = '\0';
    }
    furi_mutex_release(app->mutex);
}

int32_t phone_screen_app(void* p) {
    UNUSED(p);
    PhoneApp* app = malloc(sizeof(PhoneApp));
    memset(app, 0, sizeof(PhoneApp));
    app->mutex = furi_mutex_alloc(FuriMutexTypeNormal);
    app->input = furi_message_queue_alloc(8, sizeof(InputEvent));
    phone_app_set(app, phone_screen_is_running() ? StateOn : StateOff);

    ViewPort* view_port = view_port_alloc();
    view_port_draw_callback_set(view_port, phone_app_draw, app);
    view_port_input_callback_set(view_port, phone_app_input, app);
    Gui* gui = furi_record_open(RECORD_GUI);
    gui_add_view_port(gui, view_port, GuiLayerFullscreen);

    uint32_t since = 0;
    InputEvent event;
    while(true) {
        if(furi_message_queue_get(app->input, &event, furi_ms_to_ticks(250)) == FuriStatusOk) {
            if(event.key == InputKeyBack) break;
            if(event.key == InputKeyOk) {
                if(app->state == StateOn) {
                    phone_screen_stop();
                    phone_app_set(app, StateOff);
                } else if(app->state != StateConnecting) {
                    phone_app_set(app, StateConnecting);
                    view_port_update(view_port);
                    /* The desktop put the background connection on hold for this app. */
                    const bool on = wlan_hal_is_connected() ||
                                    (wlan_hal_is_user_enabled() ? wlan_hal_resume_user_radio() :
                                                                  wlan_hal_set_user_enabled(true));
                    if(!on) phone_app_set(app, StateNoWifi);
                    since = furi_get_tick();
                }
            }
        }
        if(app->state == StateConnecting) {
            if(wlan_hal_is_connected() && wlan_hal_get_own_ip()) {
                phone_app_set(app, phone_screen_start() ? StateOn : StateNoWifi);
            } else if(furi_get_tick() - since > furi_ms_to_ticks(CONNECT_TIMEOUT_MS)) {
                phone_app_set(app, StateNoWifi);
            }
        }
        app->watched = phone_screen_is_watched();
        view_port_update(view_port);
    }

    view_port_enabled_set(view_port, false);
    gui_remove_view_port(gui, view_port);
    furi_record_close(RECORD_GUI);
    view_port_free(view_port);
    furi_message_queue_free(app->input);
    furi_mutex_free(app->mutex);
    free(app);
    return 0;
}
