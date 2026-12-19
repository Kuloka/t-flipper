#include "boot_splash.h"
#include "boot_splash_render.h"

#include <furi.h>
#include <furi_hal.h>
#include <toolbox/fw_version.h>

#include <esp_heap_caps.h>

#define SPLASH_STRIPE   8
#define SPLASH_FRAME_MS 33

static void boot_splash_draw(uint32_t t, uint16_t* stripe) {
    boot_splash_frame(t, FURI_ESP32_VERSION);
    for(int y = 0; y < SPLASH_H; y += SPLASH_STRIPE) {
        const int rows = MIN(SPLASH_STRIPE, SPLASH_H - y);
        boot_splash_render(y, rows, stripe);
        furi_hal_display_blit_rgb565(0, y, SPLASH_W, rows, stripe);
    }
}

void boot_splash_run(void) {
    if(furi_hal_display_get_h_res() != SPLASH_W || furi_hal_display_get_v_res() != SPLASH_H) {
        return; // laid out for the T-Embed panel only
    }

    uint16_t* stripe = heap_caps_malloc(
        SPLASH_W * SPLASH_STRIPE * sizeof(uint16_t), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if(!stripe) return;

    /* Driven by the clock, not by a frame count: a slow frame lowers the frame
     * rate but never makes the boot longer. */
    const uint32_t start = furi_get_tick();
    const uint32_t ms = furi_ms_to_ticks(1000);
    uint32_t t = 0;
    while(t < SPLASH_DURATION_MS) {
        boot_splash_draw(t, stripe);
        const uint32_t next = t + SPLASH_FRAME_MS;
        t = (furi_get_tick() - start) * 1000 / ms;
        if(t < next) {
            furi_delay_ms(next - t);
            t = next;
        }
    }
    boot_splash_draw(SPLASH_DURATION_MS, stripe);
    free(stripe);
}
