#pragma once

/** Where updates over Wi-Fi come from. Kept in NVS, chosen in the menu. */
typedef enum {
    WlanUpdateSourceTFlipper, /**< this firmware, the default */
    WlanUpdateSourceMomuntum, /**< the projects it is based on */
    WlanUpdateSourceSor3nt,
    WlanUpdateSourceCount,
} WlanUpdateSource;

WlanUpdateSource wlan_update_source_get(void);
void wlan_update_source_set(WlanUpdateSource source);
const char* wlan_update_source_name(WlanUpdateSource source);

/** Folder with version.txt and the files of the latest release. */
const char* wlan_update_source_url(WlanUpdateSource source);
