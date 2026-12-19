#pragma once

/** Write the crash that caused this boot, if any, to /ext/crash_log.txt and
 * tell the user once the desktop is up. Call when storage is ready. */
void crash_log_save(void);
