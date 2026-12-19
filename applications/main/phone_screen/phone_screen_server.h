#pragma once

#include <stdbool.h>
#include <stdint.h>

#define PHONE_SCREEN_CODE_LEN 6

/** Serve the screen and the buttons of this device to a browser in the same Wi-Fi.
 *  Goes on after the app is closed and while other apps run. Needs a connection. */
bool phone_screen_start(void);
void phone_screen_stop(void);
bool phone_screen_is_running(void);

/** "http://192.168.1.20/#123456", valid while the server runs */
void phone_screen_url(char* url, uint32_t size);
const char* phone_screen_code(void);

/** True when a browser asked for the screen in the last seconds. */
bool phone_screen_is_watched(void);
