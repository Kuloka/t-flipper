#pragma once

#include <furi.h>

#include <core/pubsub.h>

#include "dolphin.h"
#include "helpers/dolphin_state.h"

typedef enum {
    DolphinEventTypeDeed,
    DolphinEventTypeStats,
    DolphinEventTypeFlush,
    DolphinEventTypeLevel,
    DolphinEventTypeReloadState,
    DolphinEventTypeSettingsGet,
    DolphinEventTypeSettingsSet,
    DolphinEventTypePrepareSleep,
    DolphinEventTypePet,
    DolphinEventTypePetSeen,
} DolphinEventType;

typedef struct {
    DolphinEventType type;
    FuriEventFlag* flag;
    union {
        DolphinDeed deed;
        DolphinStats* stats;
        DolphinSettings* settings;
        PetData* pet;
    };
} DolphinEvent;

struct Dolphin {
    DolphinState* state;
    PetData pet;
    bool pet_dirty;
    FuriPubSub* pubsub;
    FuriMessageQueue* event_queue;
    FuriEventLoop* event_loop;
    FuriEventLoopTimer* butthurt_timer;
    FuriEventLoopTimer* flush_timer;
    FuriEventLoopTimer* clear_limits_timer;
};
