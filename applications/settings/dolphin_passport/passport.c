#include <furi.h>
#include <furi_hal_version.h>

#include <gui/gui.h>
#include <gui/elements.h>
#include <dolphin/dolphin.h>
#include <dolphin/helpers/dolphin_state.h>

#include <assets_icons.h>

/* Momentum's passport, art and behaviour.
 *
 * It differs from OFW's in more than looks: OFW drew two frame pieces plus nine
 * portraits (3 moods x 3 levels), Momentum draws one 128x64 frame and three
 * portraits with no level variant. Asset packs are authored against Momentum's
 * icon names, so a pack's Passport art could never bind while this app asked for
 * OFW's. */

typedef enum {
    PassportPageCard,
    PassportPageStory,
    PassportPageAchievements,
    PassportPageCount = PassportPageAchievements + (PET_ACHIEVEMENTS + 3) / 4,
} PassportPage;

typedef struct {
    FuriSemaphore* semaphore;
    PetData pet;
    uint8_t page;
    uint32_t news; /* achievements to announce, the lowest bit first */
    DolphinStats* stats;
    ViewPort* view_port;
    bool progress_total;
} PassportContext;

static void input_callback(InputEvent* input, void* _ctx) {
    PassportContext* ctx = _ctx;

    if(ctx->news) {
        if(input->type != InputTypeShort) return;
        ctx->news = input->key == InputKeyBack ? 0 : ctx->news & (ctx->news - 1);
        /* announced from the desktop: that is where the user goes back to */
        if(!ctx->news) furi_semaphore_release(ctx->semaphore);
        view_port_update(ctx->view_port);
        return;
    }

    if(input->type == InputTypeShort || input->type == InputTypeRepeat) {
        const bool next = input->key == InputKeyRight || input->key == InputKeyDown;
        const bool back = input->key == InputKeyLeft || input->key == InputKeyUp;
        if(next && ctx->page + 1 < PassportPageCount) ctx->page++;
        if(back && ctx->page) ctx->page--;
        if(next || back) view_port_update(ctx->view_port);
    }

    if((input->type == InputTypeShort) && (input->key == InputKeyOk)) {
        ctx->progress_total = !ctx->progress_total;
        view_port_update(ctx->view_port);
    }

    if((input->type == InputTypeShort) && (input->key == InputKeyBack)) {
        furi_semaphore_release(ctx->semaphore);
    }
}

static void passport_draw_news(Canvas* canvas, const PassportContext* ctx) {
    const PetAchievement* it = &pet_achievements[__builtin_ctz(ctx->news)];
    canvas_draw_icon(canvas, 1, 8, &I_passport_happy_46x49);
    canvas_set_font(canvas, FontSecondary);
    canvas_draw_str(canvas, 52, 14, "New achievement");
    canvas_set_font(canvas, FontPrimary);
    canvas_draw_str(canvas, 52, 29, it->name);
    canvas_set_font(canvas, FontSecondary);
    elements_text_box(canvas, 52, 35, 76, 24, AlignLeft, AlignTop, it->how, false);
}

static void passport_draw_story(Canvas* canvas, const PassportContext* ctx) {
    static const char* const likes[DolphinAppMAX] = {
        "radio", "RFID", "cards", "remotes", "keys", "scripts", "apps"};
    const PetData* pet = &ctx->pet;
    uint8_t best = 0;
    for(uint8_t i = 1; i < DolphinAppMAX; i++) {
        if(pet->count[i] > pet->count[best]) best = i;
    }
    char line[40];
    canvas_set_font(canvas, FontPrimary);
    canvas_draw_str(canvas, 2, 10, pet_stage(ctx->stats->level));
    canvas_set_font(canvas, FontSecondary);
    snprintf(line, sizeof(line), "Together: %u days", pet->days);
    canvas_draw_str(canvas, 2, 24, line);
    snprintf(line, sizeof(line), "In a row: %u, best %u", pet->streak, pet->best_streak);
    canvas_draw_str(canvas, 2, 35, line);
    snprintf(line, sizeof(line), "Done: %lu things", (unsigned long)pet->total);
    canvas_draw_str(canvas, 2, 46, line);
    snprintf(line, sizeof(line), "Likes: %s", pet->total ? likes[best] : "nothing yet");
    canvas_draw_str(canvas, 2, 57, line);
}

static void passport_draw_achievements(Canvas* canvas, const PassportContext* ctx) {
    char line[24];
    snprintf(
        line, sizeof(line), "%d of %d", __builtin_popcount(ctx->pet.earned), PET_ACHIEVEMENTS);
    canvas_set_font(canvas, FontPrimary);
    canvas_draw_str(canvas, 2, 10, "Achievements");
    canvas_set_font(canvas, FontSecondary);
    canvas_draw_str_aligned(canvas, 121, 10, AlignRight, AlignBottom, line);

    const uint32_t first = (ctx->page - PassportPageAchievements) * 4;
    for(uint32_t i = first; i < first + 4 && i < PET_ACHIEVEMENTS; i++) {
        const int32_t y = 13 + (i - first) * 13;
        const bool earned = ctx->pet.earned & (1u << i);
        canvas_draw_rframe(canvas, 2, y + 2, 9, 9, 1);
        if(earned) canvas_draw_box(canvas, 4, y + 4, 5, 5);
        /* what is not earned yet says how to earn it */
        canvas_draw_str(
            canvas, 15, y + 10, earned ? pet_achievements[i].name : pet_achievements[i].how);
    }
}

static void render_callback(Canvas* canvas, void* _ctx) {
    PassportContext* ctx = _ctx;

    if(ctx->news || ctx->page != PassportPageCard) {
        canvas_clear(canvas);
        if(ctx->news) {
            passport_draw_news(canvas, ctx);
            return;
        }
        if(ctx->page == PassportPageStory) {
            passport_draw_story(canvas, ctx);
        } else {
            passport_draw_achievements(canvas, ctx);
        }
        elements_scrollbar(canvas, ctx->page, PassportPageCount);
        return;
    }
    DolphinStats* stats = ctx->stats;

    char level_str[12];
    char xp_str[12];
    const char* mood_str;
    const Icon* portrait;

    if(stats->butthurt <= 4) {
        portrait = &I_passport_happy_46x49;
        mood_str = "Mood: Happy";
    } else if(stats->butthurt <= 7) {
        portrait = &I_passport_okay_46x49;
        mood_str = "Mood: Bored";
    } else if(stats->butthurt <= 9) {
        portrait = &I_passport_bad_46x49;
        mood_str = "Mood: Sad";
    } else {
        portrait = &I_passport_bad_46x49;
        mood_str = "Mood: Angry";
    }

    bool max_level = (size_t)stats->level == DOLPHIN_LEVEL_COUNT + 1;

    uint32_t xp_have;
    uint32_t xp_target;
    if(ctx->progress_total) {
        xp_have = stats->icounter;
        xp_target = DOLPHIN_LEVELS[DOLPHIN_LEVEL_COUNT - 1];
    } else {
        xp_have = dolphin_state_xp_above_last_levelup(stats->icounter);
        xp_target = dolphin_state_xp_to_levelup(stats->icounter) + xp_have;
    }

    uint32_t xp_progress = 0;
    if(!max_level && xp_target > 0) {
        xp_progress = (xp_target - xp_have) * 64 / xp_target;
    }

    // multipass
    canvas_draw_icon(canvas, 0, 0, &I_passport_128x64);

    // portrait
    canvas_draw_icon(canvas, 11, 2, portrait);

    const char* my_name = furi_hal_version_get_name_ptr();
    snprintf(level_str, sizeof(level_str), "Level: %hu", stats->level);
    canvas_draw_str(canvas, 59, 10, my_name ? my_name : "Unknown");
    canvas_draw_str(canvas, 59, 22, mood_str);
    canvas_draw_str(canvas, 59, 34, level_str);

    if(max_level) {
        snprintf(xp_str, sizeof(xp_str), "Max Level!");
    } else {
        snprintf(xp_str, sizeof(xp_str), "%lu/%lu", (unsigned long)xp_have, (unsigned long)xp_target);
    }
    canvas_set_font(canvas, FontBatteryPercent);
    canvas_draw_str(canvas, 59, 42, xp_str);
    canvas_set_font(canvas, FontSecondary);

    canvas_set_color(canvas, ColorWhite);
    canvas_draw_box(canvas, 123 - xp_progress, 45, xp_progress + (xp_progress > 0), 5);
    canvas_set_color(canvas, ColorBlack);
}

int32_t passport_app(void* p) {
    FuriSemaphore* semaphore = furi_semaphore_alloc(1, 0);
    ViewPort* view_port = view_port_alloc();

    Dolphin* dolphin = furi_record_open(RECORD_DOLPHIN);
    DolphinStats stats = dolphin_stats(dolphin);
    PassportContext* ctx = malloc(sizeof(PassportContext));
    dolphin_get_pet(dolphin, &ctx->pet, true);
    furi_record_close(RECORD_DOLPHIN);

    ctx->page = PassportPageCard;
    ctx->news = p && strcmp(p, "new") == 0 ? ctx->pet.unseen : 0;
    ctx->stats = &stats;
    ctx->view_port = view_port;
    ctx->semaphore = semaphore;
    ctx->progress_total = false;

    view_port_draw_callback_set(view_port, render_callback, ctx);
    view_port_input_callback_set(view_port, input_callback, ctx);
    Gui* gui = furi_record_open(RECORD_GUI);
    gui_add_view_port(gui, view_port, GuiLayerFullscreen);
    view_port_update(view_port);

    furi_check(furi_semaphore_acquire(semaphore, FuriWaitForever) == FuriStatusOk);

    gui_remove_view_port(gui, view_port);
    view_port_free(view_port);
    furi_record_close(RECORD_GUI);
    furi_semaphore_free(semaphore);
    free(ctx);

    return 0;
}
