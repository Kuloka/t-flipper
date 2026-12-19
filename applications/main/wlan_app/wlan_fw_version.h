/* Versions of this firmware: "2.4.0-own.8", only the last number counts up.
 * Plain C, so it is tested on a PC. */
#pragma once

#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

/** @return 0 for a version that is not one of ours */
static inline long fw_version_own(const char* version) {
    const char* own = strstr(version, "-own.");
    return own ? strtol(own + 5, NULL, 10) : 0;
}

/** A device with a newer build than the released one must not be offered an old one. */
static inline bool fw_version_is_newer(const char* remote, const char* local) {
    const long a = fw_version_own(remote);
    const long b = fw_version_own(local);
    if(a && b) return a > b;
    return a && strcmp(remote, local) != 0;
}
