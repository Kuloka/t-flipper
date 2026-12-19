#include "phone_screen_server.h"
#include "phone_screen_page.h"

#include <furi.h>
#include <gui/gui.h>
#include <input/input.h>
#include <wlan_hal.h>

#include <esp_heap_caps.h>
#include <esp_http_server.h>
#include <esp_random.h>

#include <stdlib.h>
#include <string.h>

#define TAG "PhoneScreen"

#define FRAME_SIZE     1024
#define WRONG_MAX      20
#define WATCHED_FOR_MS 3000

typedef struct {
    httpd_handle_t http;
    Gui* gui;
    FuriPubSub* input;
    ViewPort* icon;
    FuriMutex* mutex;
    uint8_t frame[FRAME_SIZE];
    uint32_t frame_number; /* goes up with every change */
    uint32_t key_counter;
    uint32_t last_seen;
    uint32_t wrong;
    char code[PHONE_SCREEN_CODE_LEN + 1];
    uint8_t reply[FRAME_SIZE]; /* only the server task uses it */
} PhoneScreen;

static PhoneScreen* phone = NULL;

static void phone_screen_frame_callback(
    uint8_t* data,
    size_t size,
    CanvasOrientation orientation,
    void* context) {
    UNUSED(orientation);
    PhoneScreen* self = context;
    if(size != FRAME_SIZE) return;
    furi_mutex_acquire(self->mutex, FuriWaitForever);
    if(memcmp(self->frame, data, FRAME_SIZE)) {
        memcpy(self->frame, data, FRAME_SIZE);
        self->frame_number++;
    }
    furi_mutex_release(self->mutex);
}

static void phone_screen_icon_draw(Canvas* canvas, void* context) {
    UNUSED(context);
    canvas_draw_rframe(canvas, 0, 0, 6, 8, 1);
    canvas_draw_line(canvas, 2, 6, 3, 6);
}

/* The code is in a header of its own. No other site can make a browser send that
 * here, so an open page elsewhere cannot press buttons. */
static bool phone_screen_allowed(httpd_req_t* req) {
    PhoneScreen* self = req->user_ctx;
    if(self->wrong >= WRONG_MAX) {
        httpd_resp_set_status(req, "429 Too Many Requests");
        httpd_resp_send(req, NULL, 0);
        return false;
    }
    char code[PHONE_SCREEN_CODE_LEN + 2] = {0};
    if(httpd_req_get_hdr_value_str(req, "X-Code", code, sizeof(code)) != ESP_OK ||
       strcmp(code, self->code)) {
        self->wrong++;
        httpd_resp_set_status(req, "403 Forbidden");
        httpd_resp_send(req, NULL, 0);
        return false;
    }
    self->wrong = 0;
    self->last_seen = furi_get_tick();
    return true;
}

static bool phone_screen_param(httpd_req_t* req, const char* name, char* value, size_t size) {
    char query[48];
    return httpd_req_get_url_query_str(req, query, sizeof(query)) == ESP_OK &&
           httpd_query_key_value(query, name, value, size) == ESP_OK;
}

static esp_err_t phone_screen_get_page(httpd_req_t* req) {
    httpd_resp_set_type(req, "text/html; charset=utf-8");
    httpd_resp_set_hdr(req, "Cache-Control", "no-store");
    httpd_resp_set_hdr(req, "X-Frame-Options", "DENY");
    return httpd_resp_send(req, phone_screen_page, sizeof(phone_screen_page) - 1);
}

static esp_err_t phone_screen_get_screen(httpd_req_t* req) {
    if(!phone_screen_allowed(req)) return ESP_OK;
    PhoneScreen* self = req->user_ctx;
    char value[12] = "0";
    phone_screen_param(req, "seen", value, sizeof(value));
    const uint32_t seen = strtoul(value, NULL, 10);

    furi_mutex_acquire(self->mutex, FuriWaitForever);
    const uint32_t number = self->frame_number;
    if(number != seen) memcpy(self->reply, self->frame, FRAME_SIZE);
    furi_mutex_release(self->mutex);

    httpd_resp_set_hdr(req, "Cache-Control", "no-store");
    if(number == seen) {
        httpd_resp_set_status(req, "204 No Content");
        return httpd_resp_send(req, NULL, 0);
    }
    snprintf(value, sizeof(value), "%lu", (unsigned long)number);
    httpd_resp_set_hdr(req, "X-Seen", value);
    httpd_resp_set_type(req, "application/octet-stream");
    return httpd_resp_send(req, (const char*)self->reply, FRAME_SIZE);
}

static esp_err_t phone_screen_post_key(httpd_req_t* req) {
    if(!phone_screen_allowed(req)) return ESP_OK;
    PhoneScreen* self = req->user_ctx;
    static const struct {
        const char* name;
        InputKey key;
    } keys[] = {
        {"up", InputKeyUp},
        {"down", InputKeyDown},
        {"left", InputKeyLeft},
        {"right", InputKeyRight},
        {"ok", InputKeyOk},
        {"back", InputKeyBack},
    };
    char name[8] = "", is_long[2] = "0";
    phone_screen_param(req, "key", name, sizeof(name));
    phone_screen_param(req, "long", is_long, sizeof(is_long));
    for(size_t i = 0; i < COUNT_OF(keys); i++) {
        if(strcmp(name, keys[i].name)) continue;
        InputEvent event = {.key = keys[i].key};
        event.sequence_source = INPUT_SEQUENCE_SOURCE_SOFTWARE;
        event.sequence_counter = ++self->key_counter;
        const InputType types[] = {
            InputTypePress, is_long[0] == '1' ? InputTypeLong : InputTypeShort, InputTypeRelease};
        for(size_t t = 0; t < COUNT_OF(types); t++) {
            event.type = types[t];
            furi_pubsub_publish(self->input, &event);
        }
        httpd_resp_set_status(req, "204 No Content");
        return httpd_resp_send(req, NULL, 0);
    }
    return httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "No such key");
}

bool phone_screen_is_running(void) {
    return phone != NULL;
}

bool phone_screen_is_watched(void) {
    return phone && phone->last_seen &&
           furi_get_tick() - phone->last_seen < furi_ms_to_ticks(WATCHED_FOR_MS);
}

const char* phone_screen_code(void) {
    return phone ? phone->code : "";
}

void phone_screen_url(char* url, uint32_t size) {
    const uint32_t ip = wlan_hal_get_own_ip();
    snprintf(
        url,
        size,
        "http://%u.%u.%u.%u/#%s",
        (unsigned)(ip & 0xff),
        (unsigned)(ip >> 8 & 0xff),
        (unsigned)(ip >> 16 & 0xff),
        (unsigned)(ip >> 24 & 0xff),
        phone_screen_code());
}

bool phone_screen_start(void) {
    if(phone) return true;
    if(!wlan_hal_is_connected()) return false;

    PhoneScreen* self = heap_caps_calloc(1, sizeof(PhoneScreen), MALLOC_CAP_SPIRAM);
    if(!self) return false;
    for(int i = 0; i < PHONE_SCREEN_CODE_LEN; i++) {
        self->code[i] = (char)('0' + esp_random() % 10);
    }
    self->frame_number = 1;
    self->mutex = furi_mutex_alloc(FuriMutexTypeNormal);

    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.stack_size = 6144;
    config.task_caps = MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT; /* internal RAM is for the apps */
    config.ctrl_port += 1; /* the file server of the WiFi app has the default one */
    config.max_open_sockets = 3;
    config.max_uri_handlers = 3;
    config.lru_purge_enable = true;
    if(httpd_start(&self->http, &config) != ESP_OK) {
        FURI_LOG_E(TAG, "Server did not start");
        furi_mutex_free(self->mutex);
        heap_caps_free(self);
        return false;
    }

    self->gui = furi_record_open(RECORD_GUI);
    self->input = furi_record_open(RECORD_INPUT_EVENTS);
    const httpd_uri_t page = {"/", HTTP_GET, phone_screen_get_page, self};
    const httpd_uri_t screen = {"/screen", HTTP_GET, phone_screen_get_screen, self};
    const httpd_uri_t key = {"/key", HTTP_POST, phone_screen_post_key, self};
    httpd_register_uri_handler(self->http, &page);
    httpd_register_uri_handler(self->http, &screen);
    httpd_register_uri_handler(self->http, &key);

    /* The status bar shows that someone may be looking. */
    self->icon = view_port_alloc();
    view_port_set_width(self->icon, 6);
    view_port_draw_callback_set(self->icon, phone_screen_icon_draw, NULL);
    gui_add_view_port(self->gui, self->icon, GuiLayerStatusBarLeft);

    phone = self;
    gui_add_framebuffer_callback(self->gui, phone_screen_frame_callback, self);
    wlan_hal_set_keep_for_apps(true);
    return true;
}

void phone_screen_stop(void) {
    PhoneScreen* self = phone;
    if(!self) return;
    wlan_hal_set_keep_for_apps(false);
    gui_remove_framebuffer_callback(self->gui, phone_screen_frame_callback, self);
    httpd_stop(self->http); /* waits for a running request */
    phone = NULL;
    gui_remove_view_port(self->gui, self->icon);
    view_port_free(self->icon);
    furi_record_close(RECORD_INPUT_EVENTS);
    furi_record_close(RECORD_GUI);
    furi_mutex_free(self->mutex);
    heap_caps_free(self);
}
