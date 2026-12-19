#pragma once

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    QflipperBridgePcLinkNativeSerial,
    QflipperBridgePcLinkCompositeIdle,
    QflipperBridgePcLinkQflipper,
} QflipperBridgePcLinkMode;

/**
 * Background qFlipper bridge.
 *
 * Installs the TinyUSB composite (VID/PID 0483:5740 — a real Flipper Zero) and
 * pipes a Flipper RPC session over CDC-ACM, so the desktop qFlipper app on a
 * host PC can talk to the device. Runs in its own FuriThread so the user stays
 * on the desktop while the bridge is active (toggled from the lock menu).
 *
 * Only the ESP32-S3 / S2 path has USB-OTG; on other targets start() is a no-op
 * that returns false.
 */

/** Install the composite (idempotent — reuses an already-installed one) and
 *  start the bridge thread. A second call while active returns true. */
bool qflipper_bridge_start(void);

/** Stop the bridge thread and close the RPC session, but leave the composite
 *  installed so another consumer such as USB-Storage can reuse it. */
void qflipper_bridge_stop(void);

/** True while the bridge thread is running. */
bool qflipper_bridge_is_active(void);

/** Current host-facing USB mode for the Control Centre status tile. */
QflipperBridgePcLinkMode qflipper_bridge_pc_link_mode(void);

/** Stop qFlipper and fully tear down TinyUSB, returning to native
 *  USB-Serial-JTAG in the same boot. */
bool qflipper_bridge_restore_native_serial(void);

/** Opening the port at this speed and closing it again asks the device to go back
 *  to USB-Serial-JTAG, so that a flasher can reach the bootloader. */
#define QFLIPPER_BRIDGE_RELEASE_BAUD 1200

/** Called from the bridge thread when a host asked for the port. The receiver has
 *  to call qflipper_bridge_restore_native_serial() on another thread, since that
 *  joins the bridge thread. */
typedef void (*QflipperBridgeReleaseCallback)(void* context);

/** Call once before any other function. From then on the bridge also steps aside
 *  when BadUSB or U2F needs the port. */
void qflipper_bridge_init(QflipperBridgeReleaseCallback callback, void* context);

/** Take the serial port back from an app that used it and has been closed. */
void qflipper_bridge_reattach(void);

#ifdef __cplusplus
}
#endif
