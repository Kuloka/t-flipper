/**
 * @file board_m5stick_s3.h
 * Board definition: M5Stack StickS3 (K150)
 *
 * MCU:      ESP32-S3-PICO-1-N8R8, 8 MB flash, 8 MB octal PSRAM
 * Display:  ST7789P3 240x135 (landscape, the M5 button on the right)
 * Input:    KEY1 (the M5 button on the front) and KEY2 (side). The power button
 *           belongs to the power chip: click on, double click off.
 * Storage:  no card slot; /ext is a FAT volume in the internal flash
 * Power:    M5PM1, see furi_hal_m5pm1.h
 *
 * Pins: https://docs.m5stack.com/en/core/StickS3, panel settings and power-up:
 * src/board_detect/m5 in https://github.com/m5stack/M5GFX
 */

#pragma once

/* ---- Board metadata ---- */
#define BOARD_NAME        "M5Stack StickS3"
#define BOARD_ID          "m5stick-s3"
#define BOARD_TARGET      "esp32s3"

/* ---- Buttons, active low ---- */
#define BOARD_PIN_BUTTON_BOOT   12      /* side: Up, hold = Back */
#define BOARD_PIN_BUTTON_KEY    11      /* front: Down, hold = Ok */

/* ---- Power chip, shares the bus with the codec and the motion sensor ---- */
#define BOARD_HAS_M5PM1         1
#define BOARD_PM1_I2C_PORT      I2C_NUM_1
#define BOARD_PIN_PM1_SDA       47
#define BOARD_PIN_PM1_SCL       48
#define BOARD_PIN_BATTERY_ADC   UINT16_MAX /* the power chip measures it */

/* ---- LCD ---- */
#define BOARD_LCD_BUS_I80       0
#define BOARD_LCD_SPI_HOST      SPI3_HOST
#define BOARD_LCD_SPI_FREQ_HZ   (40 * 1000 * 1000)
#define BOARD_PIN_LCD_MOSI      39
#define BOARD_PIN_LCD_SCLK      40
#define BOARD_PIN_LCD_CS        41
#define BOARD_PIN_LCD_DC        45
#define BOARD_PIN_LCD_RST       21
#define BOARD_PIN_LCD_BL        38

#define BOARD_LCD_H_RES         240
#define BOARD_LCD_V_RES         135
#define BOARD_LCD_CMD_BITS      8
#define BOARD_LCD_PARAM_BITS    8
#define BOARD_LCD_SWAP_XY       true
#define BOARD_LCD_MIRROR_X      true
#define BOARD_LCD_MIRROR_Y      false
#define BOARD_LCD_INVERT_COLOR  true
/* The glass is 135x240 at 52,40 of the 240x320 memory: 240 - 135 - 52 = 53. */
#define BOARD_LCD_GAP_X         40
#define BOARD_LCD_GAP_Y         53
#define BOARD_LCD_BL_ACTIVE_LOW false
#define BOARD_LCD_COLOR_ORDER_BGR 1

#define BOARD_LCD_FG_COLOR      0xA0FD  /* Flipper orange, byte-swapped */
#define BOARD_LCD_FG_COLOR_RB   0x5F03
#define BOARD_LCD_BG_COLOR      0x0000

/* ---- Storage: wear-levelled FAT partition instead of an SD card ---- */
#define BOARD_STORAGE_FLASH     1
#define BOARD_STORAGE_PARTITION "storage"
#define BOARD_PIN_SD_CS         UINT16_MAX
#define BOARD_PIN_SD_MISO       UINT16_MAX

/* ---- No touch ---- */
#define BOARD_PIN_TOUCH_SCL     UINT16_MAX
#define BOARD_PIN_TOUCH_SDA     UINT16_MAX
#define BOARD_PIN_TOUCH_RST     UINT16_MAX
#define BOARD_PIN_TOUCH_INT     UINT16_MAX
#define BOARD_TOUCH_I2C_ADDR    0x00
#define BOARD_TOUCH_I2C_PORT    I2C_NUM_1
#define BOARD_TOUCH_I2C_FREQ_HZ 0
#define BOARD_TOUCH_I2C_TIMEOUT 0

/* ---- Optional CC1101 module on the Hat2 socket ---- */
#define BOARD_PIN_CC1101_SCK    5
#define BOARD_PIN_CC1101_MISO   6
#define BOARD_PIN_CC1101_MOSI   7
#define BOARD_PIN_CC1101_CSN    4
#define BOARD_PIN_CC1101_GDO0   3
#define BOARD_PIN_CC1101_GDO2   UINT16_MAX
#define BOARD_PIN_CC1101_SW1    UINT16_MAX
#define BOARD_PIN_CC1101_SW0    UINT16_MAX
#define BOARD_CC1101_SPI_SHARED 1
#define BOARD_HAS_BUILTIN_CC1101 0
#define BOARD_HAS_NRF24         0

/* ---- IR: LED and receiver on board ---- */
#define BOARD_PIN_IR_TX         46
#define BOARD_PIN_IR_RX         42

/* ---- Optional PN532 on the Grove socket: yellow SCL, white SDA ---- */
#define BOARD_PIN_NFC_SDA       10
#define BOARD_PIN_NFC_SCL       9
#define BOARD_NFC_I2C_PORT      I2C_NUM_0
#define BOARD_NFC_EXTERNAL_ONLY 1

/* ---- Audio: ES8311 codec, which takes its clock from BCLK ---- */
#define BOARD_PIN_SPEAKER_BCLK  17
#define BOARD_PIN_SPEAKER_WCLK  15
#define BOARD_PIN_SPEAKER_DOUT  14
/* The microphone sits behind the codec; furi_hal_mic.c only knows PDM. */
#define BOARD_PIN_MIC_DATA      (-1)
#define BOARD_PIN_MIC_CLK       (-1)

/* ---- Features ---- */
#define BOARD_HAS_TOUCH         0
#define BOARD_HAS_ENCODER       0
#define BOARD_HAS_SD_CARD       1       /* /ext exists, see BOARD_STORAGE_FLASH */
#define BOARD_HAS_BLE           1
#define BOARD_HAS_RGB_LED       0
#define BOARD_HAS_VIBRO         0
#define BOARD_HAS_SPEAKER       1
#define BOARD_HAS_IR            1
#define BOARD_HAS_IBUTTON       0
#define BOARD_HAS_RFID          1
#define BOARD_PIN_RFID_RX       44      /* Hat2 */
#define BOARD_PIN_RFID_TX       43
#define BOARD_RFID_UART_NUM     1
#define BOARD_HAS_NFC           1
#define BOARD_HAS_SUBGHZ        1
#define BOARD_HAS_MIC           0

/* ---- No BQ chips: the probes at boot find nothing ---- */
#define BQ27220_ADDR            0x55
#define BQ_I2C_PORT             I2C_NUM_0
#define HIGH_DRAIN_CURRENT_THRESHOLD (-200)
#define FURI_HAL_POWER_VIRTUAL_CAPACITY_MAH (250U)
#define BQ25896_CHARGE_LIMIT    256
