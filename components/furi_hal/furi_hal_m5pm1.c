#include "furi_hal_m5pm1.h"
#include "boards/board.h"

#if BOARD_HAS_M5PM1

#include <driver/i2c.h>
#include <esp_log.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>

#define TAG "M5PM1"

#define PM1_PORT    BOARD_PM1_I2C_PORT
#define PM1_ADDR    0x6E
#define ES8311_ADDR 0x18
#define I2C_WAIT    pdMS_TO_TICKS(20)
#define I2C_TRIES   3

enum {
    RegPowerConfig = 0x06,
    RegI2cConfig = 0x09,
    RegWatchdog = 0x0A,
    RegCommand = 0x0C,
    RegGpioMode = 0x10, /* 1: output */
    RegGpioOut = 0x11,
    RegGpioIn = 0x12,
    RegGpioDrive = 0x13, /* 1: open drain */
    RegGpioFunction = 0x16, /* two bits per pin, 0: plain GPIO */
    RegBattery = 0x22, /* mV, little endian; USB follows at 0x24 */
};

#define POWER_BOOST      (1 << 3) /* 5 V for IR and the sockets */
#define COMMAND_SHUTDOWN 0xA1

#define GPIO_CHARGE  0 /* input, low while charging */
#define GPIO_RAIL    2 /* supply of the panel, the codec and the amplifier */
#define GPIO_SPEAKER 3 /* amplifier enable */

static StaticSemaphore_t lock_storage;
static SemaphoreHandle_t lock;
static bool present;

/* The chip dozes off and misses the first address after a pause. */
static bool reg_read(uint8_t addr, uint8_t reg, uint8_t* data, size_t size) {
    for(int i = 0; i < I2C_TRIES; i++) {
        if(i2c_master_write_read_device(PM1_PORT, addr, &reg, 1, data, size, I2C_WAIT) == ESP_OK) {
            return true;
        }
        vTaskDelay(1);
    }
    return false;
}

static bool reg_write(uint8_t addr, uint8_t reg, uint8_t value) {
    const uint8_t data[] = {reg, value};
    for(int i = 0; i < I2C_TRIES; i++) {
        if(i2c_master_write_to_device(PM1_PORT, addr, data, sizeof(data), I2C_WAIT) == ESP_OK) {
            return true;
        }
        vTaskDelay(1);
    }
    return false;
}

static bool reg_bits(uint8_t reg, uint8_t mask, bool set) {
    uint8_t value;
    xSemaphoreTake(lock, portMAX_DELAY);
    const bool ok = reg_read(PM1_ADDR, reg, &value, 1) &&
                    reg_write(PM1_ADDR, reg, set ? value | mask : value & ~mask);
    xSemaphoreGive(lock);
    return ok;
}

static bool gpio_output(uint8_t pin, bool level) {
    return reg_bits(RegGpioFunction, 3 << (pin * 2), false) && reg_bits(RegGpioOut, 1 << pin, level) &&
           reg_bits(RegGpioDrive, 1 << pin, false) && reg_bits(RegGpioMode, 1 << pin, true);
}

void furi_hal_m5pm1_init(void) {
    lock = xSemaphoreCreateMutexStatic(&lock_storage);

    const i2c_config_t config = {
        .mode = I2C_MODE_MASTER,
        .sda_io_num = BOARD_PIN_PM1_SDA,
        .scl_io_num = BOARD_PIN_PM1_SCL,
        .sda_pullup_en = GPIO_PULLUP_ENABLE,
        .scl_pullup_en = GPIO_PULLUP_ENABLE,
        .master.clk_speed = 100000,
    };
    if(i2c_param_config(PM1_PORT, &config) != ESP_OK ||
       i2c_driver_install(PM1_PORT, I2C_MODE_MASTER, 0, 0, 0) != ESP_OK) {
        ESP_LOGE(TAG, "No I2C bus");
        return;
    }

    /* After a cold start the chip may need a moment; M5GFX waits 200 ms too. */
    uint8_t id[2];
    const TickType_t start = xTaskGetTickCount();
    do {
        present = reg_read(PM1_ADDR, 0x00, id, sizeof(id));
    } while(!present && xTaskGetTickCount() - start < pdMS_TO_TICKS(200));
    if(!present) {
        ESP_LOGE(TAG, "Power chip does not answer, the screen stays dark");
        return;
    }

    bool ok = reg_write(PM1_ADDR, RegI2cConfig, 0); /* no I2C idle sleep */
    ok &= reg_write(PM1_ADDR, RegWatchdog, 0);
    ok &= gpio_output(GPIO_RAIL, true);
    ok &= gpio_output(GPIO_SPEAKER, false);
    ok &= reg_bits(RegGpioFunction, 3 << (GPIO_CHARGE * 2), false);
    ok &= reg_bits(RegGpioMode, 1 << GPIO_CHARGE, false);
    ok &= reg_bits(RegPowerConfig, POWER_BOOST, true);
    vTaskDelay(pdMS_TO_TICKS(10));
    ESP_LOGI(TAG, "Found, ID %02x%02x, power-up %s", id[1], id[0], ok ? "done" : "FAILED");
}

bool furi_hal_m5pm1_is_present(void) {
    return present;
}

bool furi_hal_m5pm1_get_voltages(uint16_t* battery_mv, uint16_t* usb_mv) {
    uint8_t raw[4];
    if(!present || !reg_read(PM1_ADDR, RegBattery, raw, sizeof(raw))) return false;
    *battery_mv = raw[0] | raw[1] << 8;
    *usb_mv = raw[2] | raw[3] << 8;
    return true;
}

bool furi_hal_m5pm1_is_charging(void) {
    uint8_t in;
    return present && reg_read(PM1_ADDR, RegGpioIn, &in, 1) && !(in & (1 << GPIO_CHARGE));
}

void furi_hal_m5pm1_speaker(bool on) {
    if(!present) return;
    if(on) {
        /* Clock from BCLK, 16-bit stereo, DAC to the output at 0 dB. */
        static const uint8_t codec[][2] = {
            {0x00, 0x80},
            {0x01, 0xB5},
            {0x02, 0x18},
            {0x0D, 0x01},
            {0x12, 0x00},
            {0x13, 0x10},
            {0x32, 0xBF},
            {0x37, 0x08},
        };
        for(size_t i = 0; i < sizeof(codec) / sizeof(codec[0]); i++) {
            if(!reg_write(ES8311_ADDR, codec[i][0], codec[i][1])) {
                ESP_LOGW(TAG, "Codec does not answer");
                return;
            }
        }
    }
    reg_bits(RegGpioOut, 1 << GPIO_SPEAKER, on);
}

void furi_hal_m5pm1_power_off(void) {
    if(!present) return;
    reg_write(PM1_ADDR, RegCommand, COMMAND_SHUTDOWN);
    vTaskDelay(pdMS_TO_TICKS(500));
}

#endif
