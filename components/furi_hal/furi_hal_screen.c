#include "furi_hal_screen.h"
#include "boards/board.h"

#include <esp_log.h>
#include <esp_partition.h>
#include <esp_rom_crc.h>
#include <soc/gpio_num.h>

#include <stddef.h>
#include <string.h>

#include <driver/gpio.h>

#define PIN(p) ((p) == UINT16_MAX ? -1 : (int8_t)(p))

static FuriHalScreen screen = {
    .flags = (BOARD_LCD_SWAP_XY ? FuriHalScreenSwapXY : 0) |
             (BOARD_LCD_MIRROR_X ? FuriHalScreenMirrorX : 0) |
             (BOARD_LCD_MIRROR_Y ? FuriHalScreenMirrorY : 0) |
             (BOARD_LCD_INVERT_COLOR ? FuriHalScreenInvert : 0) |
#if defined(BOARD_LCD_COLOR_ORDER_BGR) && BOARD_LCD_COLOR_ORDER_BGR
             FuriHalScreenBgr |
#endif
             (BOARD_LCD_BL_ACTIVE_LOW ? FuriHalScreenBacklightLow : 0),
    .width = BOARD_LCD_H_RES,
    .height = BOARD_LCD_V_RES,
    .gap_x = BOARD_LCD_GAP_X,
    .gap_y = BOARD_LCD_GAP_Y,
#ifdef BOARD_LCD_SPI_FREQ_HZ
    .spi_mhz = BOARD_LCD_SPI_FREQ_HZ / 1000000,
#endif
    .mosi = PIN(BOARD_PIN_LCD_MOSI),
    .sclk = PIN(BOARD_PIN_LCD_SCLK),
    .cs = PIN(BOARD_PIN_LCD_CS),
    .dc = PIN(BOARD_PIN_LCD_DC),
    .rst = PIN(BOARD_PIN_LCD_RST),
    .bl = PIN(BOARD_PIN_LCD_BL),
    .name = BOARD_ID,
};

#if BOARD_SCREEN_CONFIG

static bool loaded = false;
static bool custom = false;

static bool pin_ok(int pin, bool optional, bool output) {
    if(pin < 0) return optional;
    return output ? GPIO_IS_VALID_OUTPUT_GPIO(pin) : GPIO_IS_VALID_GPIO(pin);
}

/* GPIO 26-37 belong to the flash and the octal PSRAM: one of them in the record
 * would hang the boot before USB is up. */
static bool record_ok(const FuriHalScreen* r) {
    if(r->magic != FURI_HAL_SCREEN_MAGIC || r->version != FURI_HAL_SCREEN_VERSION) return false;
    if(r->crc != esp_rom_crc32_le(0, (const uint8_t*)r, offsetof(FuriHalScreen, crc))) return false;
    if(r->width < 128 || r->width > FURI_HAL_SCREEN_MAX) return false;
    if(r->height < 64 || r->height > FURI_HAL_SCREEN_MAX) return false;
    if(r->spi_mhz < 1 || r->spi_mhz > 80) return false;

    const int8_t out[] = {r->mosi, r->sclk, r->dc, r->cs, r->rst, r->bl};
    for(unsigned i = 0; i < sizeof(out); i++) {
        if(!pin_ok(out[i], i >= 3, true) || (out[i] >= 26 && out[i] <= 37)) return false;
    }
    for(unsigned i = 0; i < sizeof(r->buttons); i++) {
        const int8_t pin = r->buttons[i];
        if(!pin_ok(pin, i >= 2, false) || (pin >= 26 && pin <= 37)) return false;
    }
    return true;
}

static void load(void) {
    if(loaded) return;
    loaded = true;

    const esp_partition_t* part =
        esp_partition_find_first(ESP_PARTITION_TYPE_DATA, 0x40, "boardcfg");
    FuriHalScreen record;
    if(!part || esp_partition_read(part, 0, &record, sizeof(record)) != ESP_OK) return;
    if(!record_ok(&record)) {
        if(record.magic != UINT32_MAX) ESP_LOGE("Screen", "Bad record in boardcfg, ignored");
        return;
    }
    record.name[sizeof(record.name) - 1] = '\0';
    screen = record;
    custom = true;
    ESP_LOGI("Screen", "%s, %ux%u", screen.name, screen.width, screen.height);
}

bool furi_hal_screen_is_custom(void) {
    load();
    return custom;
}

bool furi_hal_screen_uses_pin(int pin) {
    load();
    if(!custom || pin < 0) return false;
    const int8_t used[] = {screen.mosi, screen.sclk, screen.cs, screen.dc, screen.rst, screen.bl};
    return memchr(used, pin, sizeof(used)) || memchr(screen.buttons, pin, sizeof(screen.buttons));
}

#else

static void load(void) {
}

bool furi_hal_screen_is_custom(void) {
    return false;
}

bool furi_hal_screen_uses_pin(int pin) {
    (void)pin;
    return false;
}

#endif

const FuriHalScreen* furi_hal_screen(void) {
    load();
    return &screen;
}
