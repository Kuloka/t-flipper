#include <furi.h>
#include <furi_hal.h>
#include <flipper.h>
#include <applications.h>
#include <momentum/momentum.h>
#include <momentum/asset_packs.h>
#include <toolbox/name_generator.h>
#include <asset_installer.h>

#include <esp_log.h>
#include <esp_heap_caps.h>
#include <esp_rom_uart.h>
#include <esp_ota_ops.h>
#include <esp_attr.h>
#include <esp_system.h>
#include <esp_timer.h>

#include "boot_splash.h"

static const char* TAG = "Main";

/* Crash-loop guard for SD asset packs. A pack that crashes the firmware does so
 * on every boot, and used to be fixable only by pulling the card. Count boots
 * that panicked before reaching a stable uptime; after two in a row, deselect
 * the pack. RTC memory survives a panic and is garbage after power-on, hence the
 * magic. */
#define BOOT_GUARD_MAGIC       0x42475244UL // "BGRD"
#define BOOT_GUARD_MAX_CRASHES 2U
#define BOOT_GUARD_STABLE_US   (20ULL * 1000ULL * 1000ULL)
RTC_NOINIT_ATTR static uint32_t boot_guard_magic;
RTC_NOINIT_ATTR static uint32_t boot_guard_crashes;
RTC_NOINIT_ATTR static uint32_t boot_guard_pending;

static void boot_guard_stable(void* context) {
    UNUSED(context);
    boot_guard_crashes = 0;
    boot_guard_pending = 0;
}

static bool boot_guard_is_looping(void) {
    const esp_reset_reason_t reason = esp_reset_reason();
    const bool crashed = reason == ESP_RST_PANIC || reason == ESP_RST_INT_WDT ||
                         reason == ESP_RST_TASK_WDT || reason == ESP_RST_WDT;

    if(boot_guard_magic != BOOT_GUARD_MAGIC || !crashed) {
        boot_guard_magic = BOOT_GUARD_MAGIC;
        boot_guard_crashes = 0;
    } else if(boot_guard_pending == 1U) {
        boot_guard_crashes++;
    }
    boot_guard_pending = 1U;

    const esp_timer_create_args_t args = {
        .callback = boot_guard_stable,
        .name = "boot_guard",
    };
    esp_timer_handle_t timer;
    if(esp_timer_create(&args, &timer) == ESP_OK) {
        esp_timer_start_once(timer, BOOT_GUARD_STABLE_US);
    }

    return boot_guard_crashes >= BOOT_GUARD_MAX_CRASHES;
}

static bool service_stack_is_psram_safe(const char* appid) {
    if(!appid) return false;

    /* These event/render services never initiate flash or NVS writes from
     * their own tasks. Their 16 KiB of stacks needlessly occupied the scarce
     * internal heap needed by BLE, WiFi SoftAP, and foreground apps. */
    return strcmp(appid, "input") == 0 || strcmp(appid, "gui") == 0 ||
           strcmp(appid, "dialogs") == 0;
}

static void log_internal_registry(
    const char* label,
    const FlipperInternalApplication* apps,
    size_t count) {
    if(count == 0) {
        ESP_LOGI(TAG, "%s: none", label);
        return;
    }

    for(size_t i = 0; i < count; ++i) {
        ESP_LOGI(
            TAG,
            "%s[%u]: appid=%s name=%s stack=%lu",
            label,
            (unsigned)i,
            apps[i].appid ? apps[i].appid : "(null)",
            apps[i].name ? apps[i].name : "(null)",
            (unsigned long)apps[i].stack_size);
    }
}

static void log_external_registry(
    const char* label,
    const FlipperExternalApplication* apps,
    size_t count) {
    if(count == 0) {
        ESP_LOGI(TAG, "%s: none", label);
        return;
    }

    for(size_t i = 0; i < count; ++i) {
        ESP_LOGI(
            TAG,
            "%s[%u]: name=%s launch=%s",
            label,
            (unsigned)i,
            apps[i].name ? apps[i].name : "(null)",
            apps[i].path ? apps[i].path : "(null)");
    }
}

static bool registry_contains_appid(
    const FlipperInternalApplication* apps,
    size_t count,
    const char* appid) {
    for(size_t i = 0; i < count; ++i) {
        if(apps[i].appid && strcmp(apps[i].appid, appid) == 0) {
            return true;
        }
    }

    return false;
}

static bool registry_contains_launch(
    const FlipperExternalApplication* apps,
    size_t count,
    const char* launch) {
    for(size_t i = 0; i < count; ++i) {
        if(apps[i].path && strcmp(apps[i].path, launch) == 0) {
            return true;
        }
    }

    return false;
}

static void log_registry_snapshot(void) {
    ESP_LOGI(
        TAG,
        "Registry counts: services=%u startup=%u apps=%u settings=%u extsettings=%u external=%u internal_external=%u system=%u debug=%u",
        (unsigned)FLIPPER_SERVICES_COUNT,
        (unsigned)FLIPPER_ON_SYSTEM_START_COUNT,
        (unsigned)FLIPPER_APPS_COUNT,
        (unsigned)FLIPPER_SETTINGS_APPS_COUNT,
        (unsigned)FLIPPER_EXTSETTINGS_APPS_COUNT,
        (unsigned)FLIPPER_EXTERNAL_APPS_COUNT,
        (unsigned)FLIPPER_INTERNAL_EXTERNAL_APPS_COUNT,
        (unsigned)FLIPPER_SYSTEM_APPS_COUNT,
        (unsigned)FLIPPER_DEBUG_APPS_COUNT);

    log_internal_registry("service", FLIPPER_SERVICES, FLIPPER_SERVICES_COUNT);
    log_internal_registry("settings", FLIPPER_SETTINGS_APPS, FLIPPER_SETTINGS_APPS_COUNT);
    log_external_registry("extsettings", FLIPPER_EXTSETTINGS_APPS, FLIPPER_EXTSETTINGS_APPS_COUNT);

    if(!registry_contains_appid(FLIPPER_SERVICES, FLIPPER_SERVICES_COUNT, "bt")) {
        ESP_LOGW(TAG, "Bluetooth service appid 'bt' is not present in FLIPPER_SERVICES");
    }

    if(!registry_contains_appid(FLIPPER_SETTINGS_APPS, FLIPPER_SETTINGS_APPS_COUNT, "bt_settings") &&
       !registry_contains_launch(
           FLIPPER_EXTSETTINGS_APPS, FLIPPER_EXTSETTINGS_APPS_COUNT, "bt_settings")) {
        ESP_LOGW(
            TAG,
            "Bluetooth settings app 'bt_settings' is not present in settings or extsettings registry");
    }
}

static void furi_log_esp_callback(const uint8_t* data, size_t size, void* context) {
    (void)context;
    for(size_t i = 0; i < size; ++i) {
        esp_rom_output_putc((char)data[i]);
    }
}

void app_main(void) {
    ESP_LOGI(TAG, "Starting Furi Core on ESP32...");

    // ESP-IDF: Scheduler is already running!
    furi_init();

    // Register ESP32 log handler
    FuriLogHandler log_handler = {
        .callback = furi_log_esp_callback,
        .context = NULL,
    };
    furi_log_add_handler(log_handler);

    // Services can read momentum_settings before storage is up and the file is
    // loaded below, so give it its defaults before any of them start.
    momentum_settings_set_defaults(&momentum_settings);

    const bool boot_guard_looping = boot_guard_is_looping();

    furi_hal_init_early();
    // T-FLIPPER boot splash straight on the panel while the rest starts up.
    boot_splash_run();
    furi_hal_init();
    flipper_init();
    log_registry_snapshot();

    for(size_t i = 0; i < FLIPPER_SERVICES_COUNT; i++) {
        FuriThread* thread;
        if(service_stack_is_psram_safe(FLIPPER_SERVICES[i].appid)) {
            thread = furi_thread_alloc_service_psram(
                FLIPPER_SERVICES[i].name,
                FLIPPER_SERVICES[i].stack_size,
                FLIPPER_SERVICES[i].app,
                NULL);
        } else {
            thread = furi_thread_alloc_service(
                FLIPPER_SERVICES[i].name,
                FLIPPER_SERVICES[i].stack_size,
                FLIPPER_SERVICES[i].app,
                NULL);
        }
        furi_thread_set_appid(thread, FLIPPER_SERVICES[i].appid);
        furi_thread_start(thread);

        if(FLIPPER_SERVICES[i].appid &&
           strcmp(FLIPPER_SERVICES[i].appid, RECORD_STORAGE) == 0) {
            // Release images carry the SD content this port adds in an `assets`
            // partition. Install it before anything reads the card, so a fresh
            // card is complete by the time settings and asset packs load.
            // No-op on personal builds, which have no such partition.
            asset_installer_run();
            // Storage publishes its record after GUI-backed SD status setup. Opening the
            // record here waits for that point and loads settings before desktop starts.
            momentum_settings_load();
            name_generator_set_prefix_after(momentum_settings.file_naming_prefix_after);
            /* Load the selected SD asset pack (icons and fonts) before the
             * desktop service starts. Nothing else called asset_packs_init(),
             * so pack icons/fonts never replaced the compiled defaults even
             * though the UI let the user select WatchDogs/Momentum. Animations
             * are read from the pack separately by animation_storage.c. */
            if(boot_guard_looping && momentum_settings.asset_pack[0] != '\0') {
                ESP_LOGE(
                    TAG, "Crash loop: disabling asset pack '%s'", momentum_settings.asset_pack);
                momentum_settings.asset_pack[0] = '\0';
                momentum_settings_save();
                boot_guard_crashes = 0;
            }
            asset_packs_init();
        }

        furi_delay_ms(10);
    }

    for(size_t i = 0; i < FLIPPER_ON_SYSTEM_START_COUNT; i++) {
        FLIPPER_ON_SYSTEM_START[i]();
    }

    ESP_LOGI(
        TAG,
        "All services started: internal free=%u largest=%u; entering background",
        (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
        (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT));

    /* Keep an OTA image in pending-verify state until Furi and all registered
     * services have started. A boot failure before this point lets the
     * bootloader select the previously working image on the next reboot. */
    if(esp_ota_mark_app_valid_cancel_rollback() == ESP_OK) {
        ESP_LOGI(TAG, "OTA image passed startup and is marked valid");
    }

    // This blocks forever (thread scrubber)
    furi_background();
}
