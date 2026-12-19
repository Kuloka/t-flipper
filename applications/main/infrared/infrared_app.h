/**
 * @file infrared_app.h
 * @brief Infrared application - start here.
 *
 * @see infrared_app_i.h for the main application data structure and functions.
 * @see infrared_remote.h for the infrared remote library - loading, storing and manipulating remotes
 */
#pragma once

/**
 * @brief InfraredApp opaque type declaration.
 */
typedef struct InfraredApp InfraredApp;

#include <storage/storage.h>
#include <furi_hal_infrared.h>

#define INFRARED_SETTINGS_PATH    EXT_PATH("infrared/.infrared.settings")
#define INFRARED_SETTINGS_VERSION (1)
#define INFRARED_SETTINGS_MAGIC   (0x1F)

typedef struct {
    FuriHalInfraredTxPin tx_pin;
    bool otg_enabled;
} InfraredSettings;

#define INFRARED_PINS_PATH    EXT_PATH("infrared/.infrared.pins")
#define INFRARED_PINS_VERSION (1)
#define INFRARED_PINS_MAGIC   (0x1F)

typedef enum {
    InfraredOutputBuiltIn,
    InfraredOutputGpio43,
    InfraredOutputCount,
} InfraredOutput;

typedef enum {
    InfraredInputBuiltIn,
    InfraredInputGpio44,
    InfraredInputGpio43,
    InfraredInputCount,
} InfraredInput;

typedef struct {
    uint8_t output;
    uint8_t input;
} InfraredPinSettings;
