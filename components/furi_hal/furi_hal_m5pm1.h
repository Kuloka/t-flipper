/**
 * @file furi_hal_m5pm1.h
 * M5PM1, the power chip of the M5Stack StickS3 (I2C 0x6E). It switches the
 * supply of the screen, the codec and the sockets, measures the battery and
 * cuts the power. Boards without it define no BOARD_HAS_M5PM1 and skip the file.
 *
 * Registers: M5PM1_Class and pmic_ops.hpp in m5stack/M5Unified and M5GFX.
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** Power up the board. Before the display: the panel has no supply until then. */
void furi_hal_m5pm1_init(void);

bool furi_hal_m5pm1_is_present(void);

/** Battery and USB voltage. false when the chip did not answer. */
bool furi_hal_m5pm1_get_voltages(uint16_t* battery_mv, uint16_t* usb_mv);

bool furi_hal_m5pm1_is_charging(void);

/** Codec and amplifier. The amplifier disturbs the IR receiver, keep it off
 * while nothing plays. */
void furi_hal_m5pm1_speaker(bool on);

/** Cut the power. Returns when the chip did not obey. */
void furi_hal_m5pm1_power_off(void);

#ifdef __cplusplus
}
#endif
