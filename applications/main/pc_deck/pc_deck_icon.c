#include <assets_icons.h>
#include <icon_i.h>

/* A monitor with three bars that move. */
#define FRAME(a, b, c, d, e, f)                                                          \
    {0x00, 0xff, 0x3f, 0x01, 0x20, a, b, c, d, e, f, 0x55, 0x2a, 0x01, 0x20, 0xff, 0x3f, \
     0xc0, 0x00, 0xc0, 0x00, 0xf0, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00}

static const uint8_t pc_deck_icon_0[] = FRAME(0x01, 0x20, 0x61, 0x20, 0x6d, 0x2c);
static const uint8_t pc_deck_icon_1[] = FRAME(0x0d, 0x20, 0x0d, 0x2c, 0x6d, 0x2c);
static const uint8_t pc_deck_icon_2[] = FRAME(0x01, 0x2c, 0x6d, 0x2c, 0x6d, 0x2c);

static const uint8_t* const pc_deck_icon_frames[] = {
    pc_deck_icon_0,
    pc_deck_icon_1,
    pc_deck_icon_2,
};

const Icon A_PcDeck_14 = {
    .width = 14,
    .height = 14,
    .frame_count = 3,
    .frame_rate = 3,
    .frames = pc_deck_icon_frames,
};
