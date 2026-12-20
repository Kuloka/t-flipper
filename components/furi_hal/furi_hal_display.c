/**
 * @file furi_hal_display.c
 * Display HAL — board-driven configuration via boards/board.h
 *
 * Flipper GUI: 128x64 mono → aspect-fit scaled and centered on display
 */

#include "furi_hal_display.h"
#include "furi_hal_display_scale.h"
#include "furi_hal_light.h"
#include "furi_hal_resources.h"
#include "furi_hal_screen.h"
#include "furi_hal_spi_bus.h"
#include "boards/board.h"

#include <stdlib.h>
#include <string.h>
#include <esp_log.h>
#include <esp_heap_caps.h>
#include <esp_system.h>
#include <driver/gpio.h>
#include <soc/gpio_reg.h>
#include <soc/gpio_sig_map.h>
#include <driver/spi_master.h>
#include <esp_lcd_panel_io.h>
#if BOARD_LCD_BUS_I80
#include <esp_lcd_io_i80.h>
#endif
#include <esp_lcd_panel_vendor.h>
#include <esp_lcd_panel_ops.h>
#include <freertos/semphr.h>

static const char* TAG = "FuriHalDisplay";

/* Panel size and the rectangle the UI is scaled into. Set once at init, so one
 * firmware fits every panel (see furi_hal_screen.h). */
static struct {
    uint16_t h_res, v_res;
    uint16_t w, h; /* scaled UI */
    uint16_t x, y; /* its top left corner */
} geo;

#define LCD_H_RES     geo.h_res
#define LCD_V_RES     geo.v_res
#define SCALED_WIDTH  geo.w
#define SCALED_HEIGHT geo.h
#define MARGIN_X      geo.x
#define MARGIN_Y      geo.y

/* Flipper framebuffer dimensions */
#define FB_WIDTH  128
#define FB_HEIGHT 64

/* Always-on left/right inset (in physical LCD pixels) kept as plain background
 * color so the UI never sits flush against the screen's left/right edges. A
 * board may override this in its board.h; otherwise this default applies
 * everywhere. Set to 0 to disable. */
#ifndef BOARD_LCD_SIDE_MARGIN
#define BOARD_LCD_SIDE_MARGIN 4
#endif
#define DISPLAY_SIDE_MARGIN BOARD_LCD_SIDE_MARGIN

/* The largest centered rectangle of 128:64 that leaves the side margins free. */
static void furi_hal_display_init_geometry(void) {
    geo.h_res = furi_hal_screen()->width;
    geo.v_res = furi_hal_screen()->height;
    const uint32_t usable = geo.h_res - 2 * DISPLAY_SIDE_MARGIN;
    if(usable * FB_HEIGHT <= (uint32_t)geo.v_res * FB_WIDTH) {
        geo.w = usable;
        geo.h = usable * FB_HEIGHT / FB_WIDTH;
    } else {
        geo.h = geo.v_res;
        geo.w = (uint32_t)geo.v_res * FB_WIDTH / FB_HEIGHT;
    }
    geo.x = (geo.h_res - geo.w) / 2;
    geo.y = (geo.v_res - geo.h) / 2;
}

/* Colors from board config — both are set at runtime so the user can pick
 * UI Background (fg_color, the field that fills "unset" mono pixels) and
 * UI Foreground (bg_color, what fills "set" pixels = drawn UI elements). */
static uint16_t fg_color;
static uint16_t bg_color;

/* Background gradient. The LUT spans the FULL panel height, not just the
 * scaled canvas, so the centering margins continue the same ramp instead
 * of showing a flat band at top and bottom. Rebuilt only when the setting
 * changes, so rendering costs one array read per row. */
/* RGB565 gives red/blue only 32 levels, so a ramp across ~156 rows lands on
 * the same packed value for several rows in a row and the steps read as hard
 * lines. Each ramp position therefore stores 4 ordered-dither variants; the
 * render picks one by pixel coordinate, which scatters each step boundary
 * across neighbouring pixels and reads as a smooth blend. Costs one extra
 * index in the inner loop and 2.5 KB of table. */
#define GRAD_DITHER 4
static uint16_t (*grad_lut)[GRAD_DITHER] = NULL;
static bool grad_enabled = false;
/* false = ramp runs down the panel (indexed by y), true = across it (by x). */
static bool grad_horizontal = false;

/* Quiet look of an idle device: the lit part of the picture goes out and the
 * rest glows instead. What the frame on its way is painted with is set at the
 * start of furi_hal_display_draw(). */
static bool quiet = false;
static uint16_t paper_color, ink_color;
static bool ramp_on;
/* Most of the picture is drawn already: it is dark as it is and stays that way. */
static bool quiet_dark;

/* Bus configuration from board config */
#if BOARD_LCD_BUS_I80
/* A home-made board: its own bus, away from the radio header on SPI2. */
#define LCD_SPI_HOST SPI3_HOST
#define LCD_MISO_PIN (-1)
#else
#define LCD_SPI_HOST BOARD_LCD_SPI_HOST
/* Only a card on the same bus has a line back. The driver takes -1 for none. */
#define LCD_MISO_PIN \
    (BOARD_PIN_SD_MISO == UINT16_MAX ? -1 : (int)BOARD_PIN_SD_MISO)
#endif
#define LCD_CMD_BITS   BOARD_LCD_CMD_BITS
#define LCD_PARAM_BITS BOARD_LCD_PARAM_BITS

/* Stripe-based rendering: render & DMA-send N lines at a time.
 * Reduces DMA buffer from full-frame (~100KB) to a small stripe (~5KB). */
#define STRIPE_HEIGHT 8

static esp_lcd_panel_handle_t panel_handle = NULL;
static uint16_t* rgb565_buf = NULL; // STRIPE_HEIGHT lines only
static SemaphoreHandle_t lcd_flush_done = NULL;
static DisplayScale x_scale[FURI_HAL_SCREEN_MAX];
static DisplayScale y_scale[FURI_HAL_SCREEN_MAX];

/* The frame on the panel, kept to draw it again when only the hint changes. */
static uint8_t last_frame[FB_WIDTH * FB_HEIGHT / 8];
static bool last_frame_valid = false;
/* An app draws on the panel itself: nothing of ours may be put over it. */
static volatile bool foreign_frame = false;
static volatile FuriHalDisplayHint hint = FuriHalDisplayHintNone;

static bool furi_hal_display_flush_done_callback(
    esp_lcd_panel_io_handle_t panel_io,
    esp_lcd_panel_io_event_data_t* edata,
    void* user_ctx) {
    UNUSED(panel_io);
    UNUSED(edata);
    UNUSED(user_ctx);

    BaseType_t yield = pdFALSE;
    if(lcd_flush_done) {
        xSemaphoreGiveFromISR(lcd_flush_done, &yield);
    }

    return yield == pdTRUE;
}

static void furi_hal_display_prepare_flush(void) {
    if(!lcd_flush_done) return;

    xSemaphoreTake(lcd_flush_done, 0);
}

static void furi_hal_display_wait_flush(void) {
    if(!lcd_flush_done) return;

    if(xSemaphoreTake(lcd_flush_done, pdMS_TO_TICKS(250)) != pdTRUE) {
        ESP_LOGW(TAG, "Timed out waiting for LCD flush");
    }
}

static bool furi_hal_display_send_bitmap(
    int x_start, int y_start, int x_end, int y_end, const void* pixels) {
    furi_hal_display_prepare_flush();
    esp_err_t err = esp_lcd_panel_draw_bitmap(
        panel_handle, x_start, y_start, x_end, y_end, pixels);
    if(err != ESP_OK) {
        /* A failed command queues no colour transfer, hence no completion
         * callback. Skip this frame and let the next redraw retry. */
        ESP_LOGW(
            TAG, "LCD transfer failed: %s; DMA free=%u largest=%u",
            esp_err_to_name(err), (unsigned)heap_caps_get_free_size(MALLOC_CAP_DMA),
            (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_DMA));
        return false;
    }
    furi_hal_display_wait_flush();
    return true;
}

static void display_fill_color(uint16_t color) {
    uint16_t* line = heap_caps_malloc(LCD_H_RES * sizeof(uint16_t), MALLOC_CAP_DMA);
    if(!line) return;
    for(int i = 0; i < LCD_H_RES; i++) line[i] = color;
    furi_hal_spi_bus_lock();
    for(int y = 0; y < LCD_V_RES; y++) {
        if(!furi_hal_display_send_bitmap(0, y, LCD_H_RES, y + 1, line)) break;
    }
    furi_hal_spi_bus_unlock();
    free(line);
}

/* RGB888 -> RGB565 with the ESP32-S3 SPI byte swap. Mirrors
 * ui_color_pack_swap() in components/notification/notification.c. */
static inline uint16_t display_pack_swap(uint8_t r, uint8_t g, uint8_t b) {
    uint16_t v = ((uint16_t)(r & 0xF8) << 8) | ((uint16_t)(g & 0xFC) << 3) | (b >> 3);
    return ((v & 0xFF) << 8) | (v >> 8);
}

/* Background color for one panel row: the gradient when enabled, else the
 * flat UI Background. */
/* phase = the pixel coordinate along the axis the ramp does NOT run on. */
static inline uint16_t display_row_color(size_t panel_y, size_t phase) {
    if(!ramp_on || grad_horizontal) return paper_color;
    if(panel_y >= LCD_V_RES) panel_y = LCD_V_RES - 1;
    return grad_lut[panel_y][phase & (GRAD_DITHER - 1)];
}

/* Column colour for the horizontal ramp. */
static inline uint16_t display_col_color(size_t panel_x, size_t phase) {
    if(!ramp_on || !grad_horizontal) return paper_color;
    if(panel_x >= LCD_H_RES) panel_x = LCD_H_RES - 1;
    return grad_lut[panel_x][phase & (GRAD_DITHER - 1)];
}

void furi_hal_display_set_bg_gradient(
    const uint32_t* stops_rgb888, uint8_t count, uint8_t mode, bool horizontal) {
    /* Fewer than two stops is not a gradient -- fall back to the flat color. */
    if(!grad_lut || !stops_rgb888 || count < 2) {
        grad_enabled = false;
        return;
    }
    if(count > FURI_HAL_DISPLAY_GRADIENT_MAX_STOPS) {
        count = FURI_HAL_DISPLAY_GRADIENT_MAX_STOPS;
    }

    grad_horizontal = horizontal;
    const size_t extent = horizontal ? LCD_H_RES : LCD_V_RES;

    for(size_t y = 0; y < extent; y++) {
        /* t = position along the ramp axis, 0..255 fixed point. */
        uint32_t t = (extent > 1) ? (uint32_t)(y * 255U) / (extent - 1) : 0;

        if(mode == FuriHalDisplayGradientMirror) {
            /* Ramp down to the middle and back, so top and bottom edges match. */
            t = (t <= 127) ? (t * 2) : ((255 - t) * 2);
            if(t > 255) t = 255;
        }

        uint8_t r, g, b;
        if(mode == FuriHalDisplayGradientBands) {
            /* Hard steps: N equal bands, no blending at all. */
            uint32_t idx = (t * count) / 256;
            if(idx >= count) idx = count - 1;
            uint32_t c = stops_rgb888[idx];
            r = (c >> 16) & 0xFF;
            g = (c >> 8) & 0xFF;
            b = c & 0xFF;
        } else {
            uint32_t span = count - 1;    /* number of segments */
            uint32_t pos = t * span;      /* 0 .. 255*span */
            uint32_t i = pos / 256;
            if(i >= span) i = span - 1;
            uint32_t f = pos - (i * 256); /* blend factor in segment, 0..255 */
            if(f > 255) f = 255;

            if(mode == FuriHalDisplayGradientSmooth) {
                /* smoothstep f^2*(3-2f): colors linger near each stop. */
                f = (f * f * (3 * 255 - 2 * f)) / (255 * 255);
                if(f > 255) f = 255;
            }

            uint32_t c0 = stops_rgb888[i];
            uint32_t c1 = stops_rgb888[i + 1];
            r = (uint8_t)((((c0 >> 16) & 0xFF) * (255 - f) + ((c1 >> 16) & 0xFF) * f) / 255);
            g = (uint8_t)((((c0 >> 8) & 0xFF) * (255 - f) + ((c1 >> 8) & 0xFF) * f) / 255);
            b = (uint8_t)(((c0 & 0xFF) * (255 - f) + (c1 & 0xFF) * f) / 255);
        }
        /* Ordered dither: nudge each channel by a fraction of one
         * quantisation step before packing. Red/blue quantise to 8/255,
         * green to 4/255, so the offsets are scaled per channel. */
        static const uint8_t bayer[GRAD_DITHER] = {0, 2, 1, 3};
        for(size_t d = 0; d < GRAD_DITHER; d++) {
            uint32_t rd = r + bayer[d] * 2; /* 5-bit channel: step 8 -> 0,4,2,6 */
            uint32_t gd = g + bayer[d];     /* 6-bit channel: step 4 -> 0,2,1,3 */
            uint32_t bd = b + bayer[d] * 2;
            if(rd > 255) rd = 255;
            if(gd > 255) gd = 255;
            if(bd > 255) bd = 255;
            grad_lut[y][d] = display_pack_swap((uint8_t)rd, (uint8_t)gd, (uint8_t)bd);
        }
    }
    grad_enabled = true;
}

/* Paint a rectangle with the background: one gradient row per line when the
 * gradient is on, otherwise a flat fill. Chunks vertically at STRIPE_HEIGHT to stay
 * within the buffer capacity. Caller must hold the SPI bus lock. */
static void display_paint_bg_rect(size_t x, size_t y, size_t w, size_t h) {
    if(w == 0 || h == 0 || w > LCD_H_RES) return;

    for(size_t y_off = 0; y_off < h; y_off += STRIPE_HEIGHT) {
        size_t chunk_h = h - y_off;
        if(chunk_h > STRIPE_HEIGHT) chunk_h = STRIPE_HEIGHT;

        for(size_t row = 0; row < chunk_h; row++) {
            uint16_t* dst = &rgb565_buf[row * w];
            const size_t panel_y = y + y_off + row;
            if(ramp_on && grad_horizontal) {
                /* Ramp varies across the row; dither phase comes from y. */
                for(size_t i = 0; i < w; i++) {
                    dst[i] = display_col_color(x + i, panel_y);
                }
            } else if(ramp_on) {
                for(size_t i = 0; i < w; i++) {
                    dst[i] = display_row_color(panel_y, x + i);
                }
            } else {
                for(size_t i = 0; i < w; i++) dst[i] = paper_color;
            }
        }

        if(!furi_hal_display_send_bitmap(
               x, y + y_off, x + w, y + y_off + chunk_h, rgb565_buf)) break;
    }
}

#if BOARD_LCD_BUS_I80
static esp_lcd_panel_io_handle_t furi_hal_display_new_i80_io(void) {
    /* Nothing is ever read back; a floating RD line would put the panel on the
     * data bus. */
    const gpio_config_t rd_cfg = {
        .pin_bit_mask = 1ULL << BOARD_PIN_LCD_RD,
        .mode = GPIO_MODE_OUTPUT,
    };
    ESP_ERROR_CHECK(gpio_config(&rd_cfg));
    gpio_set_level((gpio_num_t)BOARD_PIN_LCD_RD, 1);

    esp_lcd_i80_bus_handle_t bus = NULL;
    const esp_lcd_i80_bus_config_t bus_cfg = {
        .dc_gpio_num = BOARD_PIN_LCD_DC,
        .wr_gpio_num = BOARD_PIN_LCD_WR,
        .clk_src = LCD_CLK_SRC_DEFAULT,
        .data_gpio_nums =
            {
                BOARD_PIN_LCD_D0,
                BOARD_PIN_LCD_D1,
                BOARD_PIN_LCD_D2,
                BOARD_PIN_LCD_D3,
                BOARD_PIN_LCD_D4,
                BOARD_PIN_LCD_D5,
                BOARD_PIN_LCD_D6,
                BOARD_PIN_LCD_D7,
            },
        .bus_width = 8,
        .max_transfer_bytes = LCD_H_RES * STRIPE_HEIGHT * sizeof(uint16_t),
    };
    ESP_ERROR_CHECK(esp_lcd_new_i80_bus(&bus_cfg, &bus));

    esp_lcd_panel_io_handle_t io_handle = NULL;
    const esp_lcd_panel_io_i80_config_t io_config = {
        .cs_gpio_num = BOARD_PIN_LCD_CS,
        .pclk_hz = BOARD_LCD_I80_FREQ_HZ,
        .trans_queue_depth = 1,
        .on_color_trans_done = furi_hal_display_flush_done_callback,
        .lcd_cmd_bits = LCD_CMD_BITS,
        .lcd_param_bits = LCD_PARAM_BITS,
        .dc_levels = {.dc_data_level = 1},
    };
    ESP_ERROR_CHECK(esp_lcd_new_panel_io_i80(bus, &io_config, &io_handle));
    return io_handle;
}
#endif

#if !BOARD_LCD_BUS_I80 || BOARD_SCREEN_CONFIG
static esp_lcd_panel_io_handle_t furi_hal_display_new_spi_io(void) {
    const FuriHalScreen* screen = furi_hal_screen();
    /* Initialize SPI bus */
    spi_bus_config_t bus_cfg = {
        .mosi_io_num = screen->mosi,
        .miso_io_num = LCD_MISO_PIN,
        .sclk_io_num = screen->sclk,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .max_transfer_sz = LCD_H_RES * STRIPE_HEIGHT * sizeof(uint16_t),
    };
    esp_err_t spi_err = spi_bus_initialize(LCD_SPI_HOST, &bus_cfg, SPI_DMA_CH_AUTO);
    /* ESP_ERR_INVALID_STATE is OK — bus may already be initialized by SubGHz on shared-bus boards */
    if(spi_err != ESP_OK && spi_err != ESP_ERR_INVALID_STATE) {
        ESP_ERROR_CHECK(spi_err);
    }


    /* Create panel IO (SPI) */
    esp_lcd_panel_io_handle_t io_handle = NULL;
    esp_lcd_panel_io_spi_config_t io_config = {
        .dc_gpio_num = screen->dc,
        .cs_gpio_num = screen->cs,
        .pclk_hz = screen->spi_mhz * 1000 * 1000,
        .lcd_cmd_bits = LCD_CMD_BITS,
        .lcd_param_bits = LCD_PARAM_BITS,
        .spi_mode = 0,
        .trans_queue_depth = 1,
        .on_color_trans_done = furi_hal_display_flush_done_callback,
        .user_ctx = NULL,
    };
    ESP_ERROR_CHECK(esp_lcd_new_panel_io_spi(LCD_SPI_HOST, &io_config, &io_handle));
    return io_handle;
}
#endif

static esp_lcd_panel_io_handle_t furi_hal_display_new_io(void) {
#if BOARD_LCD_BUS_I80
    if(!furi_hal_screen_is_custom()) return furi_hal_display_new_i80_io();
#endif
#if !BOARD_LCD_BUS_I80 || BOARD_SCREEN_CONFIG
    return furi_hal_display_new_spi_io();
#endif
}

/* The bootloader of the T-Embed puts the logo on the panel and leaves the backlight
 * as a plain output that is high. The firmware itself always drives it by PWM, so
 * this is never true after an old bootloader, not even after a restart. */
static bool furi_hal_display_is_lit(int backlight) {
#ifdef CONFIG_MOMENTUM_BOOT_LOGO
    return backlight >= 0 && backlight < 32 && (REG_READ(GPIO_ENABLE_REG) & BIT(backlight)) &&
           (REG_READ(GPIO_OUT_REG) & BIT(backlight)) &&
           REG_GET_FIELD(GPIO_FUNC0_OUT_SEL_CFG_REG + backlight * 4, GPIO_FUNC0_OUT_SEL) ==
               SIG_GPIO_OUT_IDX;
#else
    UNUSED(backlight);
    return false;
#endif
}

void furi_hal_display_init(void) {
    const FuriHalScreen* screen = furi_hal_screen();
    const uint8_t flags = screen->flags;
    const bool lit = furi_hal_display_is_lit(screen->bl);
    furi_hal_display_init_geometry();
    grad_lut = heap_caps_malloc(
        MAX(LCD_H_RES, LCD_V_RES) * sizeof(*grad_lut), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    ESP_LOGI(TAG, "Initializing display for %s", screen->name);
    furi_hal_spi_bus_init();
    if(!lcd_flush_done) {
        lcd_flush_done = xSemaphoreCreateBinary();
        ESP_ERROR_CHECK(lcd_flush_done ? ESP_OK : ESP_ERR_NO_MEM);
    }

    esp_lcd_panel_io_handle_t io_handle = furi_hal_display_new_io();

    /* Create ST7789 panel. ILI9341, ST7796 and ST7735 take the same commands
     * for everything used here, so the driver serves them too. */
    esp_lcd_panel_dev_config_t panel_config = {
        .reset_gpio_num = screen->rst,
        .rgb_ele_order = (flags & FuriHalScreenBgr) ? LCD_RGB_ELEMENT_ORDER_BGR :
                                                      LCD_RGB_ELEMENT_ORDER_RGB,
        .bits_per_pixel = 16,
    };
    /* Use the driver's single reset sequence so boot does not spend extra time black. */
    ESP_ERROR_CHECK(esp_lcd_new_panel_st7789(io_handle, &panel_config, &panel_handle));
    if(!lit) {
        ESP_ERROR_CHECK(esp_lcd_panel_reset(panel_handle));
        ESP_ERROR_CHECK(esp_lcd_panel_init(panel_handle));
    }

    /* Display orientation and corrections from board config (these (re)write
     * MADCTL with our colour order + mirror/swap bits, and INVON/INVOFF). */
    ESP_ERROR_CHECK(esp_lcd_panel_invert_color(panel_handle, flags & FuriHalScreenInvert));
    ESP_ERROR_CHECK(esp_lcd_panel_swap_xy(panel_handle, flags & FuriHalScreenSwapXY));
    ESP_ERROR_CHECK(esp_lcd_panel_mirror(
        panel_handle, flags & FuriHalScreenMirrorX, flags & FuriHalScreenMirrorY));
    ESP_ERROR_CHECK(esp_lcd_panel_set_gap(panel_handle, screen->gap_x, screen->gap_y));

    /* Pin down pixel format + normal display mode.
     *    COLMOD 0x55 = 16 bits/pixel (RGB565) — matches bits_per_pixel=16 above;
     *    NORON (0x13) = normal display mode (not partial/idle). Both are no-ops
     *    when the state is already right and cost nothing. */
    {
        const uint8_t colmod = 0x55;
        ESP_ERROR_CHECK(esp_lcd_panel_io_tx_param(io_handle, 0x3A /* COLMOD */, &colmod, 1));
    }
    ESP_ERROR_CHECK(esp_lcd_panel_io_tx_param(io_handle, 0x13 /* NORON */, NULL, 0));
#ifdef BOARD_LCD_LCMCTRL
    if(!furi_hal_screen_is_custom()) {
        const uint8_t lcmctrl = BOARD_LCD_LCMCTRL;
        ESP_ERROR_CHECK(esp_lcd_panel_io_tx_param(io_handle, 0xC0 /* LCMCTRL */, &lcmctrl, 1));
    }
#endif

    /* Turn on display */
    ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel_handle, true));

    fg_color = BOARD_LCD_FG_COLOR;
    bg_color = BOARD_LCD_BG_COLOR;

    display_scale_init(x_scale, SCALED_WIDTH, FB_WIDTH);
    display_scale_init(y_scale, SCALED_HEIGHT, FB_HEIGHT);

    /* Allocate DMA-capable RGB565 stripe buffer (STRIPE_HEIGHT lines only).
     * Sized to the full LCD width so the same scratch buffer can paint the
     * full-width top/bottom margin strips as well as the scaled UI stripes. */
    size_t stripe_bytes = LCD_H_RES * STRIPE_HEIGHT * sizeof(uint16_t);
    rgb565_buf = heap_caps_malloc(stripe_bytes, MALLOC_CAP_DMA);
    if(!rgb565_buf) {
        ESP_LOGE(TAG, "Failed to allocate RGB565 stripe buffer (%d bytes)",
                 (int)stripe_bytes);
        return;
    }

    /* Black until the splash draws; the logo of the bootloader stays. */
    if(!lit) display_fill_color(0);

    ESP_LOGI(TAG, "Display initialized (%dx%d, scaled %dx%d, stripe=%d lines, buf=%d bytes)",
             FB_WIDTH, FB_HEIGHT, SCALED_WIDTH, SCALED_HEIGHT, STRIPE_HEIGHT, (int)stripe_bytes);
}

/* Double arrow, one bit per pixel, for a moment after the two buttons changed
 * from Up/Down to Left/Right or back. */
#define HINT_SIZE 21
static bool hint_pixel(int x, int y, bool sideways) {
    if(!x || !y || x == HINT_SIZE - 1 || y == HINT_SIZE - 1) return true; /* frame */
    int a = (sideways ? x : y) - HINT_SIZE / 2; /* along the arrow */
    int c = (sideways ? y : x) - HINT_SIZE / 2; /* across it */
    a = abs(a);
    c = abs(c);
    return a <= 7 && (a >= 4 ? c <= 7 - a : c == 0);
}

static void hint_draw(uint8_t* frame, bool sideways) {
    const int left = (FB_WIDTH - HINT_SIZE) / 2;
    const int top = (FB_HEIGHT - HINT_SIZE) / 2;
    for(int y = 0; y < HINT_SIZE; y++) {
        for(int x = 0; x < HINT_SIZE; x++) {
            uint8_t* byte = &frame[((top + y) >> 3) * FB_WIDTH + left + x];
            const uint8_t bit = 1U << ((top + y) & 7);
            if(hint_pixel(x, y, sideways)) {
                *byte |= bit;
            } else {
                *byte &= ~bit;
            }
        }
    }
}

static void furi_hal_display_draw(const uint8_t* data);

/* Caller holds the bus lock, which also guards last_frame. */
static void furi_hal_display_redraw(void) {
    if(hint == FuriHalDisplayHintNone) {
        furi_hal_display_draw(last_frame);
        return;
    }
    static uint8_t with_hint[sizeof(last_frame)];
    memcpy(with_hint, last_frame, sizeof(with_hint));
    hint_draw(with_hint, hint == FuriHalDisplayHintSideways);
    furi_hal_display_draw(with_hint);
}

void furi_hal_display_commit(const uint8_t* data, uint32_t size) {
    UNUSED(size);
    if(!panel_handle || !rgb565_buf || !data) return;

    furi_hal_spi_bus_lock();
    memcpy(last_frame, data, sizeof(last_frame));
    last_frame_valid = true;
    foreign_frame = false;
    furi_hal_display_redraw();
    furi_hal_spi_bus_unlock();
}

void furi_hal_display_set_hint(FuriHalDisplayHint value) {
    if(hint == value) return;
    hint = value;
    if(!panel_handle || !rgb565_buf) return;
    furi_hal_spi_bus_lock();
    if(last_frame_valid && !foreign_frame) furi_hal_display_redraw();
    furi_hal_spi_bus_unlock();
}

static uint32_t display_luma(uint16_t color) {
    const uint16_t v = (uint16_t)((color >> 8) | (color << 8));
    return (v >> 11) * 2 * 3 + ((v >> 5) & 0x3F) * 6 + (v & 0x1F) * 2;
}

void furi_hal_display_set_quiet(bool value) {
    if(quiet == value) return;
    quiet = value;
    if(!panel_handle || !rgb565_buf) return;
    furi_hal_spi_bus_lock();
    if(last_frame_valid && !foreign_frame) furi_hal_display_redraw();
    furi_hal_spi_bus_unlock();
}

/* Caller holds the bus lock. */
static void furi_hal_display_draw(const uint8_t* data) {
    paper_color = fg_color;
    ink_color = bg_color;
    ramp_on = grad_enabled;
    uint16_t glow = 0;
    if(quiet) {
        /* Animations near the middle must not flicker between the two ways. */
        uint32_t drawn = 0;
        for(size_t i = 0; i < FB_WIDTH * FB_HEIGHT / 8; i++) drawn += __builtin_popcount(data[i]);
        if(drawn > FB_WIDTH * FB_HEIGHT * 6 / 10) quiet_dark = true;
        if(drawn < FB_WIDTH * FB_HEIGHT * 4 / 10) quiet_dark = false;
        /* The brighter of the two colors is the one that can glow. */
        glow = display_luma(fg_color) > display_luma(bg_color) ? fg_color : bg_color;
        paper_color = 0; /* the margins are dark in both cases */
        ink_color = quiet_dark ? 0 : glow;
        ramp_on = false;
    }

    /*
     * Stripe-based rendering: render STRIPE_HEIGHT lines into the small DMA
     * buffer, send via SPI, then render the next stripe.
     * Saves ~95KB of internal DMA-capable SRAM.
     *
     * u8g2 tile buffer layout:
     * 8 pages of 128 bytes each (128 columns × 8 pages = 1024 bytes)
     * Byte at [page * 128 + x]: bit n = pixel at (x, page*8 + n)
     * Bit 0 = top pixel in tile, bit 7 = bottom pixel in tile
     */

    /* Repaint the margin strips with the current fg_color every frame so the
     * entire screen tracks UI Color changes. Without this the init-time fill
     * persists and the margins keep showing the boot-time orange while the
     * central framebuffer area updates.
     *
     * Top/bottom strips span the full width; left/right strips (the always-on
     * DISPLAY_SIDE_MARGIN inset, plus any extra from aspect-fit centering) span
     * only the height of the scaled image so they don't overdraw the corners. */
    if(MARGIN_Y > 0) {
        display_paint_bg_rect(0, 0, LCD_H_RES, MARGIN_Y);
        display_paint_bg_rect(
            0, MARGIN_Y + SCALED_HEIGHT,
            LCD_H_RES, LCD_V_RES - MARGIN_Y - SCALED_HEIGHT);
    }
    if(MARGIN_X > 0) {
        display_paint_bg_rect(0, MARGIN_Y, MARGIN_X, SCALED_HEIGHT);
        display_paint_bg_rect(
            MARGIN_X + SCALED_WIDTH, MARGIN_Y,
            LCD_H_RES - MARGIN_X - SCALED_WIDTH, SCALED_HEIGHT);
    }

    if(quiet && quiet_dark) paper_color = glow;

    uint8_t ink[FB_WIDTH + 1];
    uint16_t shades[SCALE_FULL + 1]; /* without a gradient the mixes are always the same */
    for(uint32_t part = 0; part <= SCALE_FULL; part++) {
        shades[part] = display_scale_mix(paper_color, ink_color, part);
    }

    for(size_t stripe_y = 0; stripe_y < SCALED_HEIGHT; stripe_y += STRIPE_HEIGHT) {
        size_t stripe_h = STRIPE_HEIGHT;
        if(stripe_y + stripe_h > SCALED_HEIGHT) {
            stripe_h = SCALED_HEIGHT - stripe_y;
        }

        /* Render stripe into buffer */
        for(size_t row = 0; row < stripe_h; row++) {
            const size_t sy = stripe_y + row;
            display_scale_row(data, FB_WIDTH, FB_HEIGHT, y_scale[sy], ink);
            uint16_t* dst = &rgb565_buf[row * SCALED_WIDTH];
            const size_t panel_y = MARGIN_Y + sy;
            /* The ramp runs along one axis, the dither phase along the other. */
            const uint16_t* row_ramp =
                ramp_on && !grad_horizontal ? grad_lut[panel_y] : NULL;
            for(size_t sx = 0; sx < SCALED_WIDTH; sx++) {
                const uint32_t part = display_scale_ink(ink, x_scale[sx]);
                if(!ramp_on) {
                    dst[sx] = shades[part];
                } else if(part == SCALE_FULL) {
                    dst[sx] = ink_color;
                } else {
                    const uint16_t paper =
                        row_ramp ? row_ramp[sx & (GRAD_DITHER - 1)] :
                                   grad_lut[MARGIN_X + sx][panel_y & (GRAD_DITHER - 1)];
                    dst[sx] = part ? display_scale_mix(paper, ink_color, part) : paper;
                }
            }
        }

        /* DMA send this stripe */
        if(!furi_hal_display_send_bitmap(
               MARGIN_X, MARGIN_Y + stripe_y,
               MARGIN_X + SCALED_WIDTH, MARGIN_Y + stripe_y + stripe_h,
               rgb565_buf)) break;
    }
}

void furi_hal_display_set_backlight(uint8_t brightness) {
    furi_hal_light_set(LightBacklight, brightness);
}

void furi_hal_display_sleep(void) {
    if(!panel_handle) return;
    furi_hal_spi_bus_lock();
    /* SLPIN: stop the panel's internal oscillator/booster to cut idle current */
    esp_lcd_panel_disp_on_off(panel_handle, false);
    furi_hal_spi_bus_unlock();
}

uint16_t furi_hal_display_get_h_res(void) {
    return LCD_H_RES;
}

uint16_t furi_hal_display_get_v_res(void) {
    return LCD_V_RES;
}

esp_lcd_panel_handle_t furi_hal_display_get_panel_handle(void) {
    foreign_frame = true;
    return panel_handle;
}

void furi_hal_display_blit_rgb565(
    uint16_t x,
    uint16_t y,
    uint16_t width,
    uint16_t height,
    const uint16_t* data) {
    if(!panel_handle || !rgb565_buf || !data || !width || !height) return;
    if(x >= LCD_H_RES || y >= LCD_V_RES) return;
    if((uint32_t)x + width > LCD_H_RES || (uint32_t)y + height > LCD_V_RES) return;

    furi_hal_spi_bus_lock();
    foreign_frame = true;
    for(uint16_t row = 0; row < height; row += STRIPE_HEIGHT) {
        uint16_t rows = STRIPE_HEIGHT;
        if(row + rows > height) rows = height - row;

        memcpy(
            rgb565_buf,
            &data[(size_t)row * width],
            (size_t)width * rows * sizeof(uint16_t));

        if(!furi_hal_display_send_bitmap(
               x, y + row, x + width, y + row + rows, rgb565_buf)) break;
    }
    furi_hal_spi_bus_unlock();
}

void furi_hal_display_set_fg_color(uint16_t color) {
    fg_color = color;
}

uint16_t furi_hal_display_get_fg_color(void) {
    return fg_color;
}

void furi_hal_display_set_bg_color(uint16_t color) {
    bg_color = color;
}

uint16_t furi_hal_display_get_bg_color(void) {
    return bg_color;
}
