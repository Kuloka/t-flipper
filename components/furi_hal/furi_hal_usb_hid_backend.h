#pragma once

#include "furi_hal_usb_hid.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Internal HID backend interface.
 * Two implementations ship: a TinyUSB-based one for SoCs with USB-OTG
 * (furi_hal_usb_hid_tinyusb.c) and a no-op stub for others
 * (furi_hal_usb_hid_stub.c). furi_hal_usb.c dispatches here when the
 * usb_hid interface is selected via furi_hal_usb_set_config(). */
bool furi_hal_usb_hid_backend_start(const FuriHalUsbHidConfig* cfg);
void furi_hal_usb_hid_backend_stop(void);

/* True once a HID-only stack is up. The U2F transport uses this to tell
 * "nothing installed yet" from "BadUsb already brought a stack up", because
 * esp_tinyusb cannot install a second one. */
bool furi_hal_usb_hid_backend_is_installed(void);

/* Remove the HID-only stack and give the port back to USB-Serial-JTAG. The
 * backend keeps it up after stop(), because BadUsb stops and starts it while it
 * is open; call this once the app is gone. */
bool furi_hal_usb_hid_backend_uninstall(void);

#ifdef __cplusplus
}
#endif
