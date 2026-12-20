#pragma once
#include <furi.h>
#include <gui/gui.h>
#include <gui/view.h>
#include <gui/view_dispatcher.h>
#include <gui/scene_manager.h>
#include <assets_icons.h>
#include <notification/notification_messages.h>

#include <gui/modules/submenu.h>
#include <gui/modules/dialog_ex.h>
#include <gui/modules/popup.h>

#include <storage/storage.h>
#include <storage/storage_sd_api.h>

#include "scenes/storage_settings_scene.h"

#include <settings_helpers/submenu_based.h>
#include <furi_hal_sd.h>

#define STORAGE_SETTINGS_MOUNT_INDEX 2

/* The same screen on a board with a card slot and on one without. */
#define SD_TEXT(card, internal) (furi_hal_sd_has_slot() ? (card) : (internal))
#define SD_NOT_MOUNTED_HEADER   SD_TEXT("SD Card Not Mounted", "Storage Not Mounted")
#define SD_NOT_MOUNTED_TEXT \
    SD_TEXT("Try to reinsert\nor format SD\ncard.", "Restart or\nformat the\nstorage.")

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    // records
    Gui* gui;
    NotificationApp* notification;
    Storage* fs_api;

    // view management
    SceneManager* scene_manager;
    ViewDispatcher* view_dispatcher;

    // view modules
    Submenu* submenu;
    DialogEx* dialog_ex;

    // text
    FuriString* text_string;

    // helpers
    SubmenuSettingsHelperDescriptor* helper_descriptor;
    SubmenuSettingsHelper* settings_helper;

    bool from_favorites;
} StorageSettings;

typedef enum {
    StorageSettingsViewSubmenu,
    StorageSettingsViewDialogEx,
} StorageSettingsView;

#ifdef __cplusplus
}
#endif
