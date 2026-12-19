#include "pet.h"

#define PET_DAY      86400u
#define PET_YEAR2025 1735689600u

const PetAchievement pet_achievements[PET_ACHIEVEMENTS] = {
    {"Hello", "Do one thing together"},
    {"First wave", "Use the radio"},
    {"Radio ham", "Use the radio 100 times"},
    {"Card reader", "Read a card"},
    {"Card sharp", "Use cards 50 times"},
    {"Couch king", "Send 100 IR commands"},
    {"Copycat", "Learn an IR button"},
    {"Autopilot", "Run a keyboard script"},
    {"Explorer", "Open 50 apps"},
    {"Night owl", "Use me between 1 and 5"},
    {"Three days", "Use me 3 days in a row"},
    {"Whole week", "Use me 7 days in a row"},
    {"Whole month", "Use me 30 days in a row"},
    {"Well known", "Reach level 5"},
    {"Grown up", "Reach level 15"},
    {"Legend", "Reach level 30"},
};

const char* pet_stage(uint8_t level) {
    if(level >= 30) return "Legend";
    if(level >= 20) return "Veteran";
    if(level >= 15) return "Grown up";
    if(level >= 10) return "Teenager";
    if(level >= 5) return "Kid";
    return "Newborn";
}

void pet_on_deed(PetData* pet, DolphinDeed deed, uint8_t level, uint32_t time) {
    if(deed >= DolphinDeedMAX) return;
    const DolphinApp app = dolphin_deed_get_app(deed);
    pet->count[app]++;
    pet->total++;

    const uint32_t day = time / PET_DAY;
    const uint32_t hour = time % PET_DAY / 3600u;
    const bool clock_set = time >= PET_YEAR2025;
    if(clock_set && day != pet->last_day) {
        /* The clock may have been put back: that breaks nothing, it is a new day. */
        pet->streak = day == pet->last_day + 1u ? pet->streak + 1u : 1u;
        if(pet->streak > pet->best_streak) pet->best_streak = pet->streak;
        pet->days++;
        pet->last_day = day;
    }

    const bool reached[PET_ACHIEVEMENTS] = {
        true,
        pet->count[DolphinAppSubGhz] >= 1,
        pet->count[DolphinAppSubGhz] >= 100,
        deed == DolphinDeedNfcReadSuccess || deed == DolphinDeedRfidReadSuccess,
        pet->count[DolphinAppNfc] + pet->count[DolphinAppRfid] >= 50,
        pet->count[DolphinAppIr] >= 100,
        deed == DolphinDeedIrLearnSuccess,
        deed == DolphinDeedBadUsbPlayScript,
        pet->count[DolphinAppPlugin] >= 50,
        clock_set && hour >= 1 && hour < 5,
        pet->streak >= 3,
        pet->streak >= 7,
        pet->streak >= 30,
        level >= 5,
        level >= 15,
        level >= 30,
    };
    for(uint32_t i = 0; i < PET_ACHIEVEMENTS; i++) {
        const uint32_t bit = 1u << i;
        if(reached[i] && !(pet->earned & bit)) {
            pet->earned |= bit;
            pet->unseen |= bit;
        }
    }
}
