#include "wlan_update_source.h"

#include <nvs.h>

#define WLAN_UPDATE_SOURCE_NAMESPACE "wlan_update"
/* Not "source": that one held 0 = Momuntum before T-FLIPPER had updates of its own. */
#define WLAN_UPDATE_SOURCE_KEY "origin"

static const struct {
    const char* name;
    const char* url;
} sources[WlanUpdateSourceCount] = {
    [WlanUpdateSourceTFlipper] =
        {"T-FLIPPER", "https://kuloka.github.io/t-flipper/releases/ota/t-embed-cc1101"},
    [WlanUpdateSourceMomuntum] =
        {"Momuntum",
         "https://elicoftz.github.io/Momuntum_Flipper_For_T_Embed/release/t-embed/latest"},
    [WlanUpdateSourceSor3nt] = {"Sor3nt", "https://sor3nt.github.io/release/t-embed/latest"},
};

WlanUpdateSource wlan_update_source_get(void) {
    nvs_handle_t handle;
    uint8_t value = WlanUpdateSourceTFlipper;
    if(nvs_open(WLAN_UPDATE_SOURCE_NAMESPACE, NVS_READONLY, &handle) == ESP_OK) {
        nvs_get_u8(handle, WLAN_UPDATE_SOURCE_KEY, &value);
        nvs_close(handle);
    }
    return value < WlanUpdateSourceCount ? (WlanUpdateSource)value : WlanUpdateSourceTFlipper;
}

void wlan_update_source_set(WlanUpdateSource source) {
    nvs_handle_t handle;
    if(nvs_open(WLAN_UPDATE_SOURCE_NAMESPACE, NVS_READWRITE, &handle) == ESP_OK) {
        nvs_set_u8(handle, WLAN_UPDATE_SOURCE_KEY, (uint8_t)source);
        nvs_commit(handle);
        nvs_close(handle);
    }
}

const char* wlan_update_source_name(WlanUpdateSource source) {
    return sources[source < WlanUpdateSourceCount ? source : WlanUpdateSourceTFlipper].name;
}

const char* wlan_update_source_url(WlanUpdateSource source) {
    return sources[source < WlanUpdateSourceCount ? source : WlanUpdateSourceTFlipper].url;
}
