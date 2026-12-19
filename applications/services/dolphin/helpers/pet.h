/* What the pet remembers besides its experience: what you did together, on how many
 * days, and what it earned for that. Plain C, so it is tested on a PC. */
#pragma once

#include "dolphin_deed.h"

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    uint32_t count[DolphinAppMAX];
    uint32_t total;
    uint32_t last_day; /* days since 1970, 0 = the clock was never right */
    uint16_t days;
    uint16_t streak;
    uint16_t best_streak;
    uint32_t earned; /* one bit for each achievement */
    uint32_t unseen; /* earned and not shown yet */
} PetData;

typedef struct {
    const char* name;
    const char* how;
} PetAchievement;

#define PET_ACHIEVEMENTS 16
extern const PetAchievement pet_achievements[PET_ACHIEVEMENTS];

/** @param time seconds since 1970, local. A clock that was not set does not count days. */
void pet_on_deed(PetData* pet, DolphinDeed deed, uint8_t level, uint32_t time);

/** How far the pet is, by what was earned: "Newborn" .. "Legend". */
const char* pet_stage(uint8_t level);

#ifdef __cplusplus
}
#endif
