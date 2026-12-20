#include "boot_splash_render.h"
#include "boot_splash_dolphin.h"
#include "boot_splash_mask.h"
#include "../components/multiboot/boot_logo.h"

#include <math.h>
#include <stdbool.h>
#include <string.h>

/* The bootloader left the name on the panel, unlit. A radio carrier comes in, gets
 * decoded and lights the letters, and what is left of the
 * signal becomes the sea the dolphin jumps out of. The last frame is a still
 * that stays on screen until the desktop draws. */
#define T_DECODE  380 /* the front starts turning the wave into letters */
#define T_DECODED 950
#define T_SEA     820 /* the sea line opens from the middle */
#define T_TAGLINE 950
#define T_JUMP    950

#define CELL     BOOT_LOGO_CELL
#define CELL_DOT BOOT_LOGO_DOT
#define LOGO_Y   BOOT_LOGO_Y
#define TAG_Y    78
#define CARRIER_Y (LOGO_Y + 7 * CELL / 2)
#define SEA_Y    140

static const char* tag_text = "MOMENTUM PORT";

#define LOGO_COLS BOOT_LOGO_COLS
#define LOGO_X    BOOT_LOGO_X
#define TAG_X     ((SPLASH_W - ((int)strlen(tag_text) * 12 - 2)) / 2)

typedef struct {
    char c;
    uint8_t col[5]; /* bit 0 = top */
} Glyph;

static const Glyph glyphs[] = {
    {'H', {0x7F, 0x08, 0x08, 0x08, 0x7F}}, {'D', {0x7F, 0x41, 0x41, 0x41, 0x3E}},
    {'A', {0x7E, 0x09, 0x09, 0x09, 0x7E}}, {'S', {0x46, 0x49, 0x49, 0x49, 0x31}},
    {'Y', {0x07, 0x08, 0x70, 0x08, 0x07}},
    {',', {0x00, 0x50, 0x30, 0x00, 0x00}},
    {'T', {0x01, 0x01, 0x7F, 0x01, 0x01}}, {'-', {0x08, 0x08, 0x08, 0x08, 0x08}},
    {'F', {0x7F, 0x09, 0x09, 0x09, 0x01}}, {'L', {0x7F, 0x40, 0x40, 0x40, 0x40}},
    {'I', {0x41, 0x41, 0x7F, 0x41, 0x41}}, {'P', {0x7F, 0x09, 0x09, 0x09, 0x06}},
    {'E', {0x7F, 0x49, 0x49, 0x49, 0x41}}, {'R', {0x7F, 0x09, 0x19, 0x29, 0x46}},
    {'M', {0x7F, 0x02, 0x0C, 0x02, 0x7F}}, {'O', {0x3E, 0x41, 0x41, 0x41, 0x3E}},
    {'N', {0x7F, 0x04, 0x08, 0x10, 0x7F}}, {'U', {0x3F, 0x40, 0x40, 0x40, 0x3F}},
    {'W', {0x3F, 0x40, 0x38, 0x40, 0x3F}}, {'V', {0x1F, 0x20, 0x40, 0x20, 0x1F}},
    {'C', {0x3E, 0x41, 0x41, 0x41, 0x22}}, {'.', {0x00, 0x60, 0x60, 0x00, 0x00}},
    {'0', {0x3E, 0x51, 0x49, 0x45, 0x3E}}, {'1', {0x00, 0x42, 0x7F, 0x40, 0x00}},
    {'2', {0x42, 0x61, 0x51, 0x49, 0x46}}, {'3', {0x21, 0x41, 0x45, 0x4B, 0x31}},
    {'4', {0x18, 0x14, 0x12, 0x7F, 0x10}}, {'5', {0x27, 0x45, 0x45, 0x45, 0x39}},
    {'6', {0x3C, 0x4A, 0x49, 0x49, 0x30}}, {'7', {0x01, 0x71, 0x09, 0x05, 0x03}},
    {'8', {0x36, 0x49, 0x49, 0x49, 0x36}}, {'9', {0x06, 0x49, 0x49, 0x29, 0x1E}},
};

static uint8_t glyph_column(char c, int col) {
    if(col > 4) return 0;
    if(c >= 'a' && c <= 'z') c -= 32;
    for(unsigned i = 0; i < sizeof(glyphs) / sizeof(glyphs[0]); i++) {
        if(glyphs[i].c == c) return glyphs[i].col[col];
    }
    return 0;
}

#define DROPS 14

static SplashStyle style = SplashDolphin;
static const uint8_t* picture;

void boot_splash_select(SplashStyle new_style, const uint8_t* new_picture) {
    style = new_style == SplashPicture && !new_picture ? SplashDolphin : new_style;
    picture = new_picture;
    tag_text = style == SplashChristmas ? "MERRY CHRISTMAS" : "MOMENTUM PORT";
}

static struct {
    uint32_t t;
    const char* version;
    int front; /* x of the decoding front */
    int tag_chars;
    bool cursor;
    int sea_half; /* half-width of the opened sea line */
    int16_t carrier[SPLASH_W], ghost[SPLASH_W]; /* -1 = not drawn */
    int16_t sea[SPLASH_W];
    int8_t col_dy[LOGO_COLS];
    uint8_t col_hot[LOGO_COLS]; /* 255 = just decoded */
    bool dolphin;
    int dolphin_x, dolphin_y, dolphin_frame;
    int drop_x[DROPS], drop_y[DROPS];
} f;

static float clamp01(float v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

static float progress(uint32_t t, uint32_t from, uint32_t to) {
    if(t <= from) return 0;
    if(t >= to) return 1;
    return (float)(t - from) / (float)(to - from);
}

/* Two packets of an amplitude-modulated carrier sliding to the right. */
static int carrier_at(int x, float ms) {
    const float open = clamp01(ms / 160.0f);
    if(fabsf((float)x - SPLASH_W / 2) > open * SPLASH_W / 2) return -1;
    const float a = sinf((float)x * 0.021f - ms * 0.0075f);
    const float envelope = a * a * a * a * 40.0f * clamp01((ms - 60.0f) / 220.0f);
    return CARRIER_Y + (int)lroundf(envelope * sinf((float)x * 0.36f - ms * 0.03f));
}

void boot_splash_frame(uint32_t t, const char* version) {
    if(t > SPLASH_DURATION_MS) t = SPLASH_DURATION_MS;
    f.t = t;
    f.version = version ? version : "";

    const float decode = progress(t, T_DECODE, T_DECODED);
    f.front = (int)(decode * (SPLASH_W + 60)) - 10;

    for(int x = 0; x < SPLASH_W; x++) {
        const bool visible = decode < 1 && x > f.front;
        f.carrier[x] = visible ? carrier_at(x, (float)t) : -1;
        f.ghost[x] = visible && t > 45 ? carrier_at(x, (float)t - 45.0f) : -1;
    }

    for(int c = 0; c < LOGO_COLS; c++) {
        const int behind = f.front - (LOGO_X + c * CELL);
        if(behind < 0) {
            f.col_hot[c] = 0;
            f.col_dy[c] = INT8_MIN; /* not decoded yet */
            continue;
        }
        const float settle = clamp01(1.0f - behind / 70.0f);
        f.col_hot[c] = (uint8_t)(settle * 255.0f);
        f.col_dy[c] = (int8_t)(settle * settle * 34.0f * sinf(c * 1.7f + t * 0.02f));
    }

    const float open = progress(t, T_SEA, T_SEA + 320);
    f.sea_half = (int)((1.0f - (1.0f - open) * (1.0f - open)) * (SPLASH_W / 2 + 1));

    const float tag = progress(t, T_TAGLINE, T_TAGLINE + 420);
    const int tag_len = (int)strlen(tag_text);
    f.tag_chars = (int)(tag * tag_len + 0.01f);
    f.cursor = t >= T_TAGLINE && t < SPLASH_DURATION_MS && (tag < 1 || (t / 110) % 2);

    /* Ease out, so the dolphin hangs near the top of the jump on the still. */
    const float j = progress(t, T_JUMP, SPLASH_DURATION_MS);
    const float eased = 1.0f - (1.0f - j) * (1.0f - j);
    f.dolphin = j > 0;
    f.dolphin_x = 128 + (int)(eased * 104.0f);
    f.dolphin_y = SEA_Y + 34 - (int)(sinf(eased * 1.5707963f) * 58.0f);
    f.dolphin_frame = (int)(eased * (DOLPHIN_FRAMES - 1) + 0.5f);

    for(int x = 0; x < SPLASH_W; x++) {
        float y = SEA_Y + 3.0f * sinf(x * 0.085f - t * 0.006f);
        /* Ring left where the dolphin broke the surface. */
        const float d = fabsf((float)x - 150.0f);
        if(j > 0.08f) {
            const float age = (j - 0.08f) / 0.92f;
            y += 7.0f * (1.0f - age) * expf(-(d - age * 70) * (d - age * 70) / 160.0f) *
                 sinf(d * 0.35f);
        }
        f.sea[x] = (int16_t)lroundf(y);
    }

    const float s = progress(t, T_JUMP + 60, T_JUMP + 640);
    for(int i = 0; i < DROPS; i++) {
        const float vx = (i - DROPS / 2 + 0.5f) * 9.0f;
        const float vy = 22.0f + (float)((i * 37) % 17);
        f.drop_x[i] = 150 + (int)(vx * s);
        f.drop_y[i] = s > 0 && s < 1 ? SEA_Y - (int)(4.0f * vy * s * (1.0f - s)) : -100;
    }
}

static uint16_t rgb(int r, int g, int b) {
    const uint16_t v = (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
    return (uint16_t)((v >> 8) | (v << 8));
}

/* Amber at a given brightness; "hot" pushes it towards white. */
static uint16_t amber(int level, int hot) {
    const int r = 255, g = 130 + (235 - 130) * hot / 255, b = 200 * hot / 255;
    return rgb(r * level / 255, g * level / 255, b * level / 255);
}

typedef struct {
    int y0, rows;
    uint16_t* out;
} Stripe;

static void fill(const Stripe* s, int x, int y, int w, int h, uint16_t color) {
    if(x < 0) w += x, x = 0;
    if(x + w > SPLASH_W) w = SPLASH_W - x;
    int top = y - s->y0, bottom = top + h;
    if(top < 0) top = 0;
    if(bottom > s->rows) bottom = s->rows;
    for(int row = top; row < bottom; row++) {
        for(int i = 0; i < w; i++) s->out[row * SPLASH_W + x + i] = color;
    }
}

/* Connect neighbouring samples so steep parts of the wave have no gaps. */
static void trace(const Stripe* s, const int16_t* wave, uint16_t color) {
    for(int x = 0; x < SPLASH_W; x++) {
        if(wave[x] < 0) continue;
        const int prev = x && wave[x - 1] >= 0 ? wave[x - 1] : wave[x];
        const int top = prev < wave[x] ? prev : wave[x];
        const int bottom = prev < wave[x] ? wave[x] : prev;
        fill(s, x, top, 1, bottom - top + 2, color);
    }
}

static void text(const Stripe* s, int x, int y, const char* str, int len, int px, uint16_t color) {
    if(y + 7 * px <= s->y0 || y >= s->y0 + s->rows) return;
    for(int i = 0; i < len; i++, x += 6 * px) {
        for(int c = 0; c < 5; c++) {
            const uint8_t bits = glyph_column(str[i], c);
            for(int r = 0; r < 7; r++) {
                if(bits >> r & 1) fill(s, x + c * px, y + r * px, px, px, color);
            }
        }
    }
}

static void logo(const Stripe* s) {
    for(int c = 0; c < LOGO_COLS; c++) {
        const bool decoded = f.col_dy[c] != INT8_MIN;
        const uint8_t bits = boot_logo[c];
        for(int r = 0; r < 7; r++) {
            if(!(bits >> r & 1)) continue;
            /* Rows scatter differently, so letters assemble instead of sliding. */
            const int dy = decoded ? f.col_dy[c] * (4 + (r * 3 + c) % 5) / 6 : 0;
            fill(s, LOGO_X + c * CELL, LOGO_Y + r * CELL + dy, CELL_DOT, CELL_DOT,
                 decoded ? amber(255, f.col_hot[c]) : amber(BOOT_LOGO_DIM, 0));
        }
    }
}

static void dolphin(const Stripe* s) {
    const int left = f.dolphin_x - DOLPHIN_SIZE, top = f.dolphin_y - DOLPHIN_SIZE;
    for(int row = 0; row < s->rows; row++) {
        const int y = s->y0 + row, sy = (y - top) >> 1;
        if(y < top || sy >= DOLPHIN_SIZE) continue;
        const uint8_t* bits = dolphin_frames[f.dolphin_frame][sy];
        for(int sx = 0; sx < DOLPHIN_SIZE; sx++) {
            uint16_t color = amber(255, 0);
            if(style == SplashChristmas) {
                const uint8_t* cloth = dolphin_hat[f.dolphin_frame][sy];
                const uint8_t* fur = dolphin_fur[f.dolphin_frame][sy];
                if(fur[sx / 8] >> (sx % 8) & 1) {
                    color = rgb(255, 255, 255);
                } else if(cloth[sx / 8] >> (sx % 8) & 1) {
                    color = rgb(230, 30, 30);
                } else if(!(bits[sx / 8] >> (sx % 8) & 1)) {
                    continue;
                }
            } else if(!(bits[sx / 8] >> (sx % 8) & 1)) {
                continue;
            }
            for(int x = left + sx * 2; x < left + sx * 2 + 2; x++) {
                /* Whatever is under water is hidden. */
                if(x >= 0 && x < SPLASH_W && y < f.sea[x]) {
                    s->out[row * SPLASH_W + x] = color;
                }
            }
        }
    }
}

static uint32_t noise(uint32_t v) {
    v ^= v >> 15;
    v *= 0x2C1B3C6D;
    v ^= v >> 12;
    v *= 0x297A2D39;
    return v ^ v >> 15;
}

/* Flakes of two sizes behind the picture, above the sea. */
static void snow(const Stripe* s) {
    const int lit = (int)(200 * progress(f.t, 200, 900));
    for(uint32_t i = 0; i < 70; i++) {
        const uint32_t r = noise(i * 977 + 13);
        const int px = i % 3 ? 1 : 2;
        const float sway = 5.0f * sinf(f.t * 0.002f + (float)i);
        const int x = (int)(r % SPLASH_W) + (int)sway;
        const int y = (int)((r >> 12) % SEA_Y + f.t * (px == 2 ? 40 : 24) / 1000) % SEA_Y;
        const int level = px == 2 ? lit : lit * 5 / 8;
        fill(s, x, y, px, px, rgb(level, level, level));
    }
}

/* The bootloader's letters, torn sideways by `tear` pixels at most. */
static void torn_logo(const Stripe* s, int tear, uint16_t color) {
    for(int r = 0; r < 7; r++) {
        const int dx = tear ? (int)(noise(f.t / 60 * 31 + r) % (2 * tear + 1)) - tear : 0;
        for(int c = 0; c < LOGO_COLS; c++) {
            if(!(boot_logo[c] >> r & 1)) continue;
            fill(s, LOGO_X + c * CELL + dx, LOGO_Y + r * CELL, CELL_DOT, CELL_DOT, color);
        }
    }
}

/* Somebody takes over the broadcast: the logo tears, noise, the mask. */
static const char hello_text[] = "HELLO, FRIEND.";

static void mr_robot(const Stripe* s) {
    const float lost = progress(f.t, 150, 420);
    const float found = progress(f.t, 480, 900);
    if(found <= 0) torn_logo(s, (int)(lost * 60), amber(70 + (int)(lost * 185), 0));

    /* Snow in blocks of 2x2, thick between the two pictures. */
    const uint32_t snow = (uint32_t)(255 * (found > 0 ? 0.55f * (1 - found) : 0.55f * lost));
    const uint32_t seed = f.t / 33 * 7919;
    for(int row = 0; row < s->rows; row++) {
        const int y = s->y0 + row;
        uint16_t* line = s->out + row * SPLASH_W;
        if(found > 0 && y < MASK_H * 2) {
            int dx = 0;
            if(found < 1 && noise(seed + y / 10) % 100 < (uint32_t)(70 * (1 - found))) {
                dx = (int)(noise(seed + y / 10 + 500) % 49) - 24;
            }
            const uint8_t* bits = mask_picture + y / 2 * (MASK_W / 8);
            for(int x = 0; x < MASK_W * 2; x++) {
                const int at = (SPLASH_W - MASK_W * 2) / 2 + x + dx;
                if(at >= 0 && at < SPLASH_W && bits[x / 16] >> (x / 2 % 8) & 1) {
                    line[at] = amber(255, 0);
                }
            }
        }
        if(!snow) continue;
        for(int x = 0; x < SPLASH_W; x++) {
            if((noise(seed + (uint32_t)(y / 2 * SPLASH_W + x / 2)) & 255) < snow) {
                line[x] = amber(200, 0);
            }
        }
    }

    const int len = (int)sizeof(hello_text) - 1;
    const int typed = (int)(progress(f.t, 900, 1500) * len + 0.01f);
    const int x = (SPLASH_W - (len * 12 - 2)) / 2;
    text(s, x, 142, hello_text, typed, 2, amber(255, 0));
    if(f.t >= 900) fill(s, x + typed * 12, 142, 8, 14, amber(255, 0));
}

/* Your picture condenses out of the logo, pixel by pixel. */
static void own_picture(const Stripe* s) {
    const uint32_t shown = (uint32_t)(256 * progress(f.t, 100, 900));
    if(shown < 256) torn_logo(s, 0, amber(BOOT_LOGO_DIM * (256 - shown) / 256, 0));
    for(int row = 0; row < s->rows; row++) {
        const int y = s->y0 + row;
        const uint8_t* bits = picture + y * (SPLASH_W / 8);
        for(int x = 0; x < SPLASH_W; x++) {
            if((noise((uint32_t)(y * SPLASH_W + x)) & 255) >= shown) continue;
            s->out[row * SPLASH_W + x] = bits[x / 8] >> (x % 8) & 1 ? amber(255, 0) : 0;
        }
    }
}

void boot_splash_render(int y0, int rows, uint16_t* out) {
    const Stripe s = {y0, rows, out};
    memset(out, 0, (size_t)rows * SPLASH_W * sizeof(uint16_t));
    if(style == SplashMrRobot) {
        mr_robot(&s);
        return;
    }
    if(style == SplashPicture) {
        own_picture(&s);
        return;
    }

    if(style == SplashChristmas) snow(&s);
    logo(&s);
    trace(&s, f.ghost, amber(70, 0));
    trace(&s, f.carrier, amber(255, 60));
    if(f.front >= 0 && f.front < SPLASH_W && f.t < T_DECODED) {
        fill(&s, f.front, LOGO_Y - 12, 2, 7 * CELL + 24, amber(255, 255));
    }

    text(&s, TAG_X, TAG_Y, tag_text, f.tag_chars, 2, rgb(150, 150, 150));
    if(f.cursor) fill(&s, TAG_X + f.tag_chars * 12, TAG_Y, 8, 14, amber(255, 0));

    if(f.dolphin) dolphin(&s);
    for(int i = 0; i < DROPS; i++) fill(&s, f.drop_x[i], f.drop_y[i], 2, 2, amber(255, 120));

    for(int x = SPLASH_W / 2 - f.sea_half; x < SPLASH_W / 2 + f.sea_half; x++) {
        if(x < 0 || x >= SPLASH_W) continue;
        fill(&s, x, f.sea[x], 1, 2, amber(255, 0));
        /* Broken reflections below the surface. */
        if((x / 6 + 1) % 3) fill(&s, x, f.sea[(x + 40) % SPLASH_W] + 9, 1, 1, amber(110, 0));
        if((x / 4) % 4 == 0) fill(&s, x, f.sea[(x + 90) % SPLASH_W] + 17, 1, 1, amber(60, 0));
    }

    if(f.t >= T_TAGLINE) {
        const int len = (int)strlen(f.version);
        text(&s, SPLASH_W - 4 - len * 6, 4, f.version, len, 1, rgb(90, 90, 90));
    }
}
