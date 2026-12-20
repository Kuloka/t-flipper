/* The logo on the T-Embed panel, drawn by the bootloader.
 *
 * Checking the firmware, starting the PSRAM and copying the code into it takes
 * seconds, and no firmware code runs until then. So the bootloader lights the
 * panel itself. The firmware sees the backlight pin driven as a plain output,
 * leaves the panel alone and continues with the splash animation.
 *
 * Plain GPIO writes: the picture is sent once, and the panel needs 100 ms to
 * wake up anyway. Only for boards with this panel and these pins. */
#include "sdkconfig.h"

#ifdef CONFIG_MOMENTUM_BOOT_LOGO
#include "logo.h"
#include "boot_logo.h"

#include "esp_log.h"
#include "esp_rom_gpio.h"
#include "esp_rom_sys.h"
#include "soc/gpio_reg.h"
#include "soc/gpio_sig_map.h"
#include "soc/soc.h"

/* Same as components/furi_hal/boards/board_lilygo_t_embed_cc1101.h */
#define PIN_MOSI   9
#define PIN_SCLK   11
#define PIN_CC1101 12 /* shares the bus, keep it deselected */
#define PIN_SD     13 /* same */
#define PIN_POWER  15
#define PIN_DC     16
#define PIN_LIGHT  21
#define PIN_RST    40
#define PIN_CS     41
#define GAP_Y      35

#define LOW(pin)                                                                \
    REG_WRITE((pin) < 32 ? GPIO_OUT_W1TC_REG : GPIO_OUT1_W1TC_REG, BIT((pin) & 31))
#define HIGH(pin)                                                               \
    REG_WRITE((pin) < 32 ? GPIO_OUT_W1TS_REG : GPIO_OUT1_W1TS_REG, BIT((pin) & 31))

static void output(int pin, bool level) {
    if(level) {
        HIGH(pin);
    } else {
        LOW(pin);
    }
    esp_rom_gpio_pad_select_gpio(pin);
    esp_rom_gpio_connect_out_signal(pin, SIG_GPIO_OUT_IDX, false, false);
    REG_WRITE(pin < 32 ? GPIO_ENABLE_W1TS_REG : GPIO_ENABLE1_W1TS_REG, BIT(pin & 31));
}

static void send(uint32_t value, int bits) {
    for(uint32_t bit = 1UL << (bits - 1); bit; bit >>= 1) {
        REG_WRITE(GPIO_OUT_W1TC_REG, BIT(PIN_SCLK) | BIT(PIN_MOSI));
        if(value & bit) REG_WRITE(GPIO_OUT_W1TS_REG, BIT(PIN_MOSI));
        REG_WRITE(GPIO_OUT_W1TS_REG, BIT(PIN_SCLK));
    }
}

static void command(uint8_t value) {
    LOW(PIN_DC);
    send(value, 8);
    HIGH(PIN_DC);
}

static bool lit(int x, int y) {
    x -= BOOT_LOGO_X;
    y -= BOOT_LOGO_Y;
    if(x < 0 || y < 0 || x >= BOOT_LOGO_COLS * BOOT_LOGO_CELL) return false;
    if(y >= BOOT_LOGO_ROWS * BOOT_LOGO_CELL) return false;
    if(x % BOOT_LOGO_CELL >= BOOT_LOGO_DOT || y % BOOT_LOGO_CELL >= BOOT_LOGO_DOT) return false;
    return boot_logo[x / BOOT_LOGO_CELL] >> (y / BOOT_LOGO_CELL) & 1;
}

void boot_logo_show(void) {
    output(PIN_LIGHT, false);
    output(PIN_POWER, true);
    output(PIN_CC1101, true);
    output(PIN_SD, true);
    output(PIN_CS, true);
    output(PIN_SCLK, true);
    output(PIN_MOSI, false);
    output(PIN_DC, true);
    output(PIN_RST, false);
    esp_rom_delay_us(1000);
    HIGH(PIN_RST);
    esp_rom_delay_us(10000);

    LOW(PIN_CS);
    command(0x11); /* leave sleep */
    const uint32_t awake = esp_log_early_timestamp();
    esp_rom_delay_us(6000);
    command(0x36); /* landscape, as BOARD_LCD_SWAP_XY and BOARD_LCD_MIRROR_Y */
    send(0xA0, 8);
    command(0xC0); /* color order, as BOARD_LCD_LCMCTRL */
    send(0x2C, 8);
    command(0x3A); /* RGB565 */
    send(0x55, 8);
    command(0x21); /* inverted panel */
    command(0x13); /* normal mode */
    command(0x2A);
    send(BOOT_LOGO_W - 1, 32);
    command(0x2B);
    send((uint32_t)GAP_Y << 16 | (GAP_Y + BOOT_LOGO_H - 1), 32);
    command(0x2C);

    const uint32_t amber = (BOOT_LOGO_DIM & 0xF8) << 8 | ((130 * BOOT_LOGO_DIM / 255) & 0xFC) << 3;
    for(int y = 0; y < BOOT_LOGO_H; y++) {
        for(int x = 0; x < BOOT_LOGO_W; x++) send(lit(x, y) ? amber : 0, 16);
    }

    while(esp_log_early_timestamp() - awake < 100) esp_rom_delay_us(1000);
    command(0x29); /* display on */
    HIGH(PIN_CS);
    HIGH(PIN_LIGHT);
}
#endif
