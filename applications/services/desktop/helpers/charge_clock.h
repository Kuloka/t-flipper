#pragma once

#include <gui/gui.h>

/** A clock on the whole screen while the device lies on the charger. */
typedef struct ChargeClock ChargeClock;

ChargeClock* charge_clock_alloc(Gui* gui);

/** Call a few times a second from one thread.
 *  @param allowed nothing else is on the screen and the user wants the clock */
void charge_clock_poll(ChargeClock* clock, bool allowed);

/** Call on every key press, from any thread: puts the clock off. */
void charge_clock_touch(ChargeClock* clock);
