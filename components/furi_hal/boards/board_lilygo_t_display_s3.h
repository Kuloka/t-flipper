/**
 * @file board_lilygo_t_display_s3.h
 * Board definition: LilyGo T-Display S3 (with or without touch)
 *
 * MCU:      ESP32-S3R8, 16 MB flash, 8 MB octal PSRAM
 * Display:  ST7789 320x170 RGB565 on an 8-bit parallel (i80) bus
 * Input:    two buttons, GPIO0 (BOOT) and GPIO14
 * Storage:  no card slot; /ext is a FAT volume in the internal flash
 *
 * The board carries no radio, NFC, IR or audio parts. CC1101, PN532 and IR
 * modules work when wired to the header pins named below.
 *
 * Pins checked against examples/factory/pin_config.h and factory.ino in
 * https://github.com/Xinyuan-LilyGO/T-Display-S3
 */

#pragma once

/* ---- Board metadata ---- */
#define BOARD_NAME        "LilyGo T-Display S3"
#define BOARD_ID          "t-display-s3"
#define BOARD_TARGET      "esp32s3"

/* ---- Buttons ---- */
#define BOARD_PIN_BUTTON_BOOT   0       /* BOOT, active low */
#define BOARD_PIN_BUTTON_KEY    14      /* active low */
/* Turns the board on again. Not BOOT: the chip reads that pin when it starts. */
#define BOARD_PIN_WAKE          BOARD_PIN_BUTTON_KEY

/* ---- Battery: GPIO4 behind a 1:2 divider, only valid without USB ---- */
#define BOARD_PIN_BATTERY_ADC   4
#define BOARD_BATTERY_DIVIDER   (2.0f)
/* With USB plugged in the pin shows the charger output, above any battery. */
#define BOARD_BATTERY_USB_THRESHOLD_V (4.3f)

/* ---- LCD (ST7789, i80 8-bit) ---- */
#define BOARD_LCD_BUS_I80       1
/* Another screen can be described in flash, see furi_hal_screen.h. */
#define BOARD_SCREEN_CONFIG     1
#define BOARD_PIN_LCD_D0        39
#define BOARD_PIN_LCD_D1        40
#define BOARD_PIN_LCD_D2        41
#define BOARD_PIN_LCD_D3        42
#define BOARD_PIN_LCD_D4        45
#define BOARD_PIN_LCD_D5        46
#define BOARD_PIN_LCD_D6        47
#define BOARD_PIN_LCD_D7        48
#define BOARD_PIN_LCD_WR        8
#define BOARD_PIN_LCD_RD        9
#define BOARD_PIN_LCD_DC        7
#define BOARD_PIN_LCD_CS        6
#define BOARD_PIN_LCD_RST       5
#define BOARD_PIN_LCD_BL        38
#define BOARD_LCD_I80_FREQ_HZ   (16 * 1000 * 1000)
/* Not an SPI panel */
#define BOARD_PIN_LCD_MOSI      UINT16_MAX
#define BOARD_PIN_LCD_SCLK      UINT16_MAX

#define BOARD_LCD_H_RES         320
#define BOARD_LCD_V_RES         170
#define BOARD_LCD_CMD_BITS      8
#define BOARD_LCD_PARAM_BITS    8
#define BOARD_LCD_SWAP_XY       true
#define BOARD_LCD_MIRROR_X      false
#define BOARD_LCD_MIRROR_Y      true
#define BOARD_LCD_INVERT_COLOR  true
#define BOARD_LCD_GAP_X         0
#define BOARD_LCD_GAP_Y         35
#define BOARD_LCD_BL_ACTIVE_LOW false
#define BOARD_LCD_COLOR_ORDER_BGR 0

/* The bus sends memory bytes in order, as SPI does, so colours are stored
 * byte-swapped here too. */
#define BOARD_LCD_FG_COLOR      0xA0FD
#define BOARD_LCD_FG_COLOR_RB   0x5F03
#define BOARD_LCD_BG_COLOR      0x0000

/* ---- Storage: wear-levelled FAT partition instead of an SD card ---- */
#define BOARD_STORAGE_FLASH     1
#define BOARD_STORAGE_PARTITION "storage"
#define BOARD_PIN_SD_CS         UINT16_MAX
#define BOARD_PIN_SD_MISO       UINT16_MAX

/* ---- Touch: probed by target_input.c, the buttons work on both versions ---- */
#define BOARD_TOUCH_PROBE       1
#define BOARD_PIN_TOUCH_SCL     UINT16_MAX
#define BOARD_PIN_TOUCH_SDA     UINT16_MAX
#define BOARD_PIN_TOUCH_RST     UINT16_MAX
#define BOARD_PIN_TOUCH_INT     UINT16_MAX
#define BOARD_TOUCH_I2C_ADDR    0x00
#define BOARD_TOUCH_I2C_PORT    I2C_NUM_1
#define BOARD_TOUCH_I2C_FREQ_HZ 0
#define BOARD_TOUCH_I2C_TIMEOUT 0

/* ---- Optional CC1101 module on the header ---- */
#define BOARD_PIN_CC1101_SCK    11
#define BOARD_PIN_CC1101_MISO   12
#define BOARD_PIN_CC1101_MOSI   13
#define BOARD_PIN_CC1101_CSN    10
#define BOARD_PIN_CC1101_GDO0   3
#define BOARD_PIN_CC1101_GDO2   UINT16_MAX
#define BOARD_PIN_CC1101_SW1    UINT16_MAX
#define BOARD_PIN_CC1101_SW0    UINT16_MAX
#define BOARD_CC1101_SPI_SHARED 1
#define BOARD_HAS_BUILTIN_CC1101 0
#define BOARD_HAS_NRF24         0

/* ---- Panel power: must be HIGH when running from the battery ---- */
#define BOARD_PIN_PWR_EN        15

/* ---- Optional IR LED driver and receiver on the header ---- */
#define BOARD_PIN_IR_TX         2
#define BOARD_PIN_IR_RX         1

/* ---- Optional PN532 on the Qwiic socket ---- */
#define BOARD_PIN_NFC_SDA       43
#define BOARD_PIN_NFC_SCL       44
#define BOARD_NFC_I2C_PORT      I2C_NUM_0
#define BOARD_NFC_EXTERNAL_ONLY 1       /* no second reader to switch to */

/* ---- Audio: none. -1 leaves the I2S signals unrouted. ---- */
#define BOARD_PIN_SPEAKER_BCLK  (-1)
#define BOARD_PIN_SPEAKER_WCLK  (-1)
#define BOARD_PIN_SPEAKER_DOUT  (-1)
#define BOARD_PIN_MIC_DATA      (-1)
#define BOARD_PIN_MIC_CLK       (-1)

/* ---- Features ---- */
#define BOARD_HAS_TOUCH         0
#define BOARD_HAS_ENCODER       0
#define BOARD_HAS_SD_CARD       1       /* /ext exists, see BOARD_STORAGE_FLASH */
#define BOARD_HAS_BLE           1
#define BOARD_HAS_RGB_LED       0
#define BOARD_HAS_VIBRO         0
#define BOARD_HAS_SPEAKER       0
#define BOARD_HAS_IR            1
#define BOARD_HAS_IBUTTON       0
#define BOARD_HAS_RFID          1
#define BOARD_PIN_RFID_RX       44      /* shared with the Qwiic socket */
#define BOARD_PIN_RFID_TX       43
#define BOARD_RFID_UART_NUM     1
#define BOARD_HAS_NFC           1
#define BOARD_HAS_SUBGHZ        1
#define BOARD_HAS_MIC           0

/* ---- No fuel gauge or charger chip: the probes at boot find nothing ---- */
#define BQ27220_ADDR            0x55
#define BQ_I2C_PORT             I2C_NUM_0
#define HIGH_DRAIN_CURRENT_THRESHOLD (-200)
#define FURI_HAL_POWER_VIRTUAL_CAPACITY_MAH (1300U)
#define BQ25896_CHARGE_LIMIT    1280
