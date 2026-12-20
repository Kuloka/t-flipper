#include "boot_splash.h"
#include "boot_splash_render.h"

#include <furi.h>
#include <furi_hal.h>
#include <toolbox/fw_version.h>
#include <momentum/boot_screen.h>

#include <esp_heap_caps.h>
#include <nvs_flash.h>

#define SPLASH_STRIPE   8
#define SPLASH_FRAME_MS 33

/* Other panel sizes: the same picture, scaled to the width or the height. */
static void boot_splash_draw_scaled(uint16_t* row, uint16_t* line) {
    const int panel_w = furi_hal_display_get_h_res();
    const int panel_h = furi_hal_display_get_v_res();
    int w = panel_w;
    int h = panel_w * SPLASH_H / SPLASH_W;
    if(h > panel_h) {
        h = panel_h;
        w = panel_h * SPLASH_W / SPLASH_H;
    }
    const int top = (panel_h - h) / 2;
    int rendered = -1;
    for(int y = 0; y < h; y++) {
        const int source = y * SPLASH_H / h;
        if(source != rendered) {
            boot_splash_render(source, 1, row);
            rendered = source;
        }
        for(int x = 0; x < w; x++) line[x] = row[x * SPLASH_W / w];
        furi_hal_display_blit_rgb565((panel_w - w) / 2, top + y, w, 1, line);
    }
}

static void boot_splash_draw(uint32_t t, uint16_t* stripe) {
    boot_splash_frame(t, FURI_ESP32_VERSION);
    if(furi_hal_display_get_h_res() != SPLASH_W || furi_hal_display_get_v_res() != SPLASH_H) {
        boot_splash_draw_scaled(stripe, stripe + SPLASH_W);
        return;
    }
    for(int y = 0; y < SPLASH_H; y += SPLASH_STRIPE) {
        const int rows = MIN(SPLASH_STRIPE, SPLASH_H - y);
        boot_splash_render(y, rows, stripe);
        furi_hal_display_blit_rgb565(0, y, SPLASH_W, rows, stripe);
    }
}

void boot_splash_run(void) {
    /* furi_hal_init() repairs the partition if this fails; then it is the dolphin. */
    nvs_flash_init();
    const BootScreen screen = boot_screen_get();
    if(screen == BootScreenOff) return;

    uint8_t* picture = NULL;
    if(screen == BootScreenPicture) {
        picture = malloc(BOOT_SCREEN_BYTES);
        if(picture && !boot_screen_load(picture)) {
            free(picture);
            picture = NULL;
        }
    }
    boot_splash_select(
        screen == BootScreenMrRobot  ? SplashMrRobot :
        screen == BootScreenPicture ? SplashPicture :
        screen == BootScreenChristmas ? SplashChristmas :
                                      SplashDolphin,
        picture);

    uint16_t* stripe = heap_caps_malloc(
        SPLASH_W * SPLASH_STRIPE * sizeof(uint16_t), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if(!stripe) {
        free(picture);
        return;
    }

    /* The panel is black here, or shows the first frame: the bootloader draws it. */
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
    boot_splash_select(SplashDolphin, NULL);
    free(picture);
}
