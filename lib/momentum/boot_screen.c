#include "boot_screen.h"

#include <furi.h>
#include <storage/storage.h>

#include <esp_heap_caps.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <nvs_flash.h>

#include <string.h>

#define NAMESPACE   "boot_screen"
#define KEY_STYLE   "style"
#define KEY_PICTURE "picture"

/* Read once, by the splash. Later callers may have a stack that is out of reach
 * while the flash is read. */
static int known_style = -1;

BootScreen boot_screen_get(void) {
    if(known_style >= 0) return (BootScreen)known_style;
    nvs_handle_t nvs;
    uint8_t style = BootScreenDolphin;
    if(nvs_open(NAMESPACE, NVS_READONLY, &nvs) == ESP_OK) {
        nvs_get_u8(nvs, KEY_STYLE, &style);
        nvs_close(nvs);
    }
    known_style = style < BootScreenCount ? style : BootScreenDolphin;
    return (BootScreen)known_style;
}

bool boot_screen_load(uint8_t* out) {
    nvs_handle_t nvs;
    if(nvs_open(NAMESPACE, NVS_READONLY, &nvs) != ESP_OK) return false;
    size_t size = BOOT_SCREEN_BYTES;
    const bool ok = nvs_get_blob(nvs, KEY_PICTURE, out, &size) == ESP_OK &&
                    size == BOOT_SCREEN_BYTES;
    nvs_close(nvs);
    return ok;
}

/* Access to flash turns the cache off, and app stacks may live in PSRAM behind
 * it. So the write runs on a task of its own, with its stack and data inside. */
typedef struct {
    uint8_t style;
    const uint8_t* picture; /* NULL = write the style */
    bool ok;
    SemaphoreHandle_t done;
} Job;

static bool is_stored(const uint8_t* picture) {
    uint8_t* stored = heap_caps_malloc(BOOT_SCREEN_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    const bool same = stored && boot_screen_load(stored) &&
                      memcmp(stored, picture, BOOT_SCREEN_BYTES) == 0;
    heap_caps_free(stored);
    return same;
}

static void write_task(void* context) {
    Job* job = context;
    /* Flash wears, so write only what is new. */
    if(job->picture && is_stored(job->picture)) {
        job->ok = true;
        xSemaphoreGive(job->done);
        vTaskDelete(NULL);
    }
    nvs_handle_t nvs;
    if(nvs_open(NAMESPACE, NVS_READWRITE, &nvs) == ESP_OK) {
        esp_err_t err = job->picture ?
                            nvs_set_blob(nvs, KEY_PICTURE, job->picture, BOOT_SCREEN_BYTES) :
                            nvs_set_u8(nvs, KEY_STYLE, job->style);
        job->ok = err == ESP_OK && nvs_commit(nvs) == ESP_OK;
        nvs_close(nvs);
    }
    xSemaphoreGive(job->done);
    vTaskDelete(NULL);
}

static bool write_job(uint8_t style, const uint8_t* picture) {
    Job* job = heap_caps_calloc(1, sizeof(Job), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if(!job) return false;
    job->style = style;
    job->picture = picture;
    job->done = xSemaphoreCreateBinary();
    bool ok = false;
    if(job->done && xTaskCreate(write_task, "boot_screen", 4096, job, 5, NULL) == pdPASS) {
        xSemaphoreTake(job->done, portMAX_DELAY);
        ok = job->ok;
    }
    if(job->done) vSemaphoreDelete(job->done);
    heap_caps_free(job);
    return ok;
}

bool boot_screen_set(BootScreen screen) {
    if(boot_screen_get() == screen) return true;
    if(!write_job(screen, NULL)) return false;
    known_style = screen;
    return true;
}

bool boot_screen_import(void) {
    uint8_t* picture = heap_caps_malloc(BOOT_SCREEN_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if(!picture) return false;
    Storage* storage = furi_record_open(RECORD_STORAGE);
    File* file = storage_file_alloc(storage);
    char magic[4];
    bool ok = storage_file_open(file, BOOT_SCREEN_FILE, FSAM_READ, FSOM_OPEN_EXISTING) &&
              storage_file_size(file) == sizeof(magic) + BOOT_SCREEN_BYTES &&
              storage_file_read(file, magic, sizeof(magic)) == sizeof(magic) &&
              memcmp(magic, "TFBS", sizeof(magic)) == 0 &&
              storage_file_read(file, picture, BOOT_SCREEN_BYTES) == BOOT_SCREEN_BYTES;
    storage_file_close(file);
    storage_file_free(file);
    furi_record_close(RECORD_STORAGE);

    if(ok) ok = write_job(0, picture);
    heap_caps_free(picture);
    return ok;
}
