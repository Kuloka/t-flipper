#include "font_info.h"
#include <furi/core/check.h>
#include <stdlib.h>
#include <string.h>

FontInfo* totp_font_info_alloc() {
    FontInfo* font_info = malloc(sizeof(FontInfo));
    furi_check(font_info != NULL);
    // An empty font (no characters in 1..0) until one is loaded. The fonts are
    // files: without them the scenes used to read char_info[0] through NULL.
    memset(font_info, 0, sizeof(FontInfo));
    font_info->start_char = 1;
    font_info->end_char = 0;
    font_info->data = calloc(1, 1);
    font_info->char_info = calloc(1, sizeof(FontCharInfo));
    font_info->name = strdup("No font files");
    furi_check(font_info->data && font_info->char_info && font_info->name);
    return font_info;
}

void totp_font_info_free(FontInfo* font_info) {
    if(font_info == NULL) return;
    if(font_info->char_info != NULL) {
        free(font_info->char_info);
    }

    if(font_info->data != NULL) {
        free(font_info->data);
    }

    if(font_info->name != NULL) {
        free(font_info->name);
    }

    free(font_info);
}