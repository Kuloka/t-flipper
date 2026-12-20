/**
 * @file crash_log.c
 * What went down, kept across the reboot that follows a crash.
 *
 * The panic handler is wrapped (--wrap in main/CMakeLists.txt). It copies the
 * reason, the task and the call chain to RTC memory, which a reset leaves
 * alone; the next boot writes them to the storage. tools/decode_crash.ps1 turns
 * the addresses into source lines.
 */

#include "crash_log.h"

#include <furi.h>
#include <furi_hal_power.h>
#include <dialogs/dialogs.h>
#include <storage/storage.h>
#include <toolbox/fw_version.h>

#include <esp_attr.h>
#include <esp_debug_helpers.h>
#include <esp_cpu_utils.h>
#include <esp_memory_utils.h>
#include <esp_private/panic_internal.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <xtensa_context.h>

#include <string.h>

#define CRASH_MAGIC    0x48535243UL /* "CRSH" */
#define CRASH_DEPTH    16
#define CRASH_LOG_PATH EXT_PATH("crash_log.txt")
#define CRASH_LOG_MAX  (32U * 1024U)

typedef struct {
    uint32_t magic;
    uint32_t uptime_s;
    uint32_t pc, address, cause;
    uint32_t depth;
    uint32_t chain[CRASH_DEPTH];
    uint32_t core;
    char task[16];
    char reason[48];
    char version[16];
} CrashRecord;

RTC_NOINIT_ATTR static CrashRecord record;

static DRAM_ATTR const char crash_version[] = FURI_ESP32_VERSION;

/* Runs with the flash cache possibly off: no flash strings, no library calls
 * outside IRAM and ROM. */
static void IRAM_ATTR crash_copy(char* out, const char* text, size_t size) {
    size_t i = 0;
    if(text && esp_ptr_in_dram(text)) {
        for(; i + 1 < size && text[i]; i++) out[i] = text[i];
    }
    out[i] = '\0';
}

void __real_esp_panic_handler(panic_info_t* info);

void IRAM_ATTR __wrap_esp_panic_handler(panic_info_t* info) {
    const XtExcFrame* frame = info->frame;
    if(record.magic != CRASH_MAGIC && frame) {
        record.uptime_s = (uint32_t)(esp_timer_get_time() / 1000000);
        record.pc = frame->pc;
        record.address = frame->excvaddr;
        record.cause = info->pseudo_excause ? 0x100U | frame->exccause : frame->exccause;
        record.core = info->core;
        const TaskHandle_t task = xTaskGetCurrentTaskHandleForCore(info->core);
        crash_copy(record.task, task ? pcTaskGetName(task) : NULL, sizeof(record.task));
        crash_copy(record.reason, furi_crash_message, sizeof(record.reason));
        crash_copy(record.version, crash_version, sizeof(record.version));

        esp_backtrace_frame_t step = {
            .pc = frame->pc,
            .sp = frame->a1,
            .next_pc = frame->a0,
            .exc_frame = frame,
        };
        record.depth = 0;
        do {
            record.chain[record.depth++] = esp_cpu_process_stack_pc(step.pc);
        } while(record.depth < CRASH_DEPTH && step.next_pc &&
                esp_backtrace_get_next_frame(&step));
        record.magic = CRASH_MAGIC;
    }
    __real_esp_panic_handler(info);
}

static int32_t crash_log_notice(void* context) {
    FuriString* text = context;
    furi_delay_ms(4000); /* after the desktop and its first animation */
    DialogsApp* dialogs = furi_record_open(RECORD_DIALOGS);
    DialogMessage* message = dialog_message_alloc();
    dialog_message_set_header(message, "Restarted after a crash", 64, 2, AlignCenter, AlignTop);
    dialog_message_set_text(
        message, furi_string_get_cstr(text), 64, 32, AlignCenter, AlignCenter);
    dialog_message_set_buttons(message, NULL, "OK", NULL);
    dialog_message_show(dialogs, message);
    dialog_message_free(message);
    furi_record_close(RECORD_DIALOGS);
    furi_string_free(text);
    return 0;
}

void crash_log_save(void) {
    esp_reset_reason_t reset;
    const uint32_t off_tries = furi_hal_power_get_off_trouble(&reset);
    if(reset == ESP_RST_UNKNOWN) reset = esp_reset_reason();
    const bool crashed = reset == ESP_RST_PANIC || reset == ESP_RST_INT_WDT ||
                         reset == ESP_RST_TASK_WDT || reset == ESP_RST_WDT ||
                         reset == ESP_RST_BROWNOUT;
    const bool known = record.magic == CRASH_MAGIC && record.depth <= CRASH_DEPTH;
    record.magic = 0;
    if(!crashed && !off_tries) return;

    FuriString* line = furi_string_alloc();
    if(!crashed) {
        furi_string_printf(
            line, "%s: woke %lu times right after power off\n", FURI_ESP32_VERSION, off_tries);
    } else if(reset == ESP_RST_BROWNOUT) {
        furi_string_printf(line, "%s: brownout, the supply voltage dropped\n", FURI_ESP32_VERSION);
    } else if(!known) {
        furi_string_printf(line, "%s: watchdog reset %d\n", FURI_ESP32_VERSION, (int)reset);
    } else {
        record.task[sizeof(record.task) - 1] = '\0';
        record.reason[sizeof(record.reason) - 1] = '\0';
        record.version[sizeof(record.version) - 1] = '\0';
        furi_string_printf(
            line,
            "%s: task \"%s\" core %lu, up %lu s, cause %lu at 0x%08lx %s\n  ",
            record.version,
            record.task,
            record.core,
            record.uptime_s,
            record.cause,
            record.address,
            record.reason);
        for(uint32_t i = 0; i < record.depth; i++) {
            furi_string_cat_printf(line, "0x%08lx ", record.chain[i]);
        }
        furi_string_cat(line, "\n");
    }
    if(crashed && off_tries) furi_string_cat(line, "  during power off\n");
    FURI_LOG_E("CrashLog", "%s", furi_string_get_cstr(line));

    Storage* storage = furi_record_open(RECORD_STORAGE);
    File* file = storage_file_alloc(storage);
    if(storage_file_open(file, CRASH_LOG_PATH, FSAM_WRITE, FSOM_OPEN_APPEND)) {
        if(storage_file_size(file) > CRASH_LOG_MAX) {
            storage_file_seek(file, 0, true);
            storage_file_truncate(file);
        }
        storage_file_write(file, furi_string_get_cstr(line), furi_string_size(line));
    }
    storage_file_close(file);
    storage_file_free(file);
    furi_record_close(RECORD_STORAGE);

    if(!crashed) {
        furi_string_free(line);
        return;
    }
    if(reset == ESP_RST_BROWNOUT) {
        furi_string_set(line, "Not enough power.\nTry another cable or port");
    } else {
        furi_string_printf(
            line, "In: %s\nDetails: crash_log.txt", known ? record.task : "unknown");
    }
    /* Never joined: one small thread object after a crash is not worth a timer. */
    furi_thread_start(furi_thread_alloc_ex("CrashNotice", 3072, crash_log_notice, line));
}
