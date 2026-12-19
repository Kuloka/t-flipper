#include "../wlan_app.h"
#include "../wlan_update_source.h"

// Persistente Wahl der Update-Quelle (siehe wlan_update_source.h), erreichbar
// aus dem Hauptmenü. Wird von scene_fw_update beim nächsten "Update"-Aufruf
// gelesen, nicht mehr pro Lauf abgefragt.

static void update_source_set_cb(VariableItem* item) {
    uint8_t idx = variable_item_get_current_value_index(item);
    variable_item_set_current_value_text(item, wlan_update_source_name(idx));
    wlan_update_source_set(idx);
}

void wlan_app_scene_update_source_settings_on_enter(void* context) {
    WlanApp* app = context;
    VariableItemList* list = app->variable_item_list;
    variable_item_list_reset(list);

    const WlanUpdateSource idx = wlan_update_source_get();
    VariableItem* it = variable_item_list_add(
        list, "Update Source", WlanUpdateSourceCount, update_source_set_cb, app);
    variable_item_set_current_value_index(it, idx);
    variable_item_set_current_value_text(it, wlan_update_source_name(idx));

    view_dispatcher_switch_to_view(app->view_dispatcher, WlanAppViewVariableItemList);
}

bool wlan_app_scene_update_source_settings_on_event(void* context, SceneManagerEvent event) {
    UNUSED(context);
    UNUSED(event);
    return false;
}

void wlan_app_scene_update_source_settings_on_exit(void* context) {
    WlanApp* app = context;
    variable_item_list_reset(app->variable_item_list);
}
