#include <assets_icons.h>
#include <icon_i.h>

/* A phone with a screen that changes. */
#define FRAME(a, b, c)                                                                     \
    {0x00, 0xf8, 0x07, 0x08, 0x04, 0x68, 0x05, a, 0x04, b, 0x05, c, 0x04, 0x28, 0x05, 0x08, \
     0x04, 0xf8, 0x07, 0x08, 0x04, 0xc8, 0x04, 0x08, 0x04, 0xf8, 0x07, 0x00, 0x00}

static const uint8_t phone_screen_icon_0[] = FRAME(0x68, 0x08, 0xa8);
static const uint8_t phone_screen_icon_1[] = FRAME(0x08, 0xa8, 0x68);
static const uint8_t phone_screen_icon_2[] = FRAME(0xa8, 0x68, 0x08);

static const uint8_t* const phone_screen_icon_frames[] = {
    phone_screen_icon_0,
    phone_screen_icon_1,
    phone_screen_icon_2,
};

const Icon A_PhoneScreen_14 = {
    .width = 14,
    .height = 14,
    .frame_count = 3,
    .frame_rate = 3,
    .frames = phone_screen_icon_frames,
};
