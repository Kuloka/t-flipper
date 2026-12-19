/* A QR code of one size: version 2, level L, up to 32 bytes of text. That holds
 * "http://255.255.255.255/#123456". Plain C, so it is tested on a PC. */
#pragma once

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#define QR_SIZE     25
#define QR_MAX_TEXT 32
#define QR_DATA     34
#define QR_ECC      10

typedef struct {
    uint8_t dark[QR_SIZE][QR_SIZE];
    uint8_t fixed[QR_SIZE][QR_SIZE];
} Qr;

static inline void qr_set(Qr* qr, int x, int y, bool dark) {
    if(x < 0 || y < 0 || x >= QR_SIZE || y >= QR_SIZE) return;
    qr->dark[y][x] = dark;
    qr->fixed[y][x] = 1;
}

static inline uint8_t qr_gf_mul(uint8_t a, uint8_t b) {
    uint8_t r = 0;
    for(int i = 7; i >= 0; i--) {
        r = (uint8_t)((r << 1) ^ ((r >> 7) * 0x1D));
        if(b >> i & 1) r ^= a;
    }
    return r;
}

static inline bool qr_make(Qr* qr, const char* text) {
    const size_t len = strlen(text);
    if(len > QR_MAX_TEXT) return false;
    memset(qr, 0, sizeof(*qr));

    /* byte mode, length, text: all of it is shifted by the four bits of the mode */
    uint8_t code[QR_DATA + QR_ECC] = {0};
    code[0] = (uint8_t)(0x40 | len >> 4);
    code[1] = (uint8_t)(len << 4);
    for(size_t i = 0; i < len; i++) {
        code[i + 1] |= (uint8_t)text[i] >> 4;
        code[i + 2] = (uint8_t)((uint8_t)text[i] << 4);
    }
    for(size_t i = len + 2, n = 0; i < QR_DATA; i++, n++) code[i] = n % 2 ? 0x11 : 0xEC;

    uint8_t divisor[QR_ECC] = {0};
    divisor[QR_ECC - 1] = 1;
    uint8_t root = 1;
    for(int i = 0; i < QR_ECC; i++) {
        for(int j = 0; j < QR_ECC; j++) {
            divisor[j] = qr_gf_mul(divisor[j], root);
            if(j + 1 < QR_ECC) divisor[j] ^= divisor[j + 1];
        }
        root = qr_gf_mul(root, 2);
    }
    uint8_t* ecc = code + QR_DATA;
    for(int i = 0; i < QR_DATA; i++) {
        const uint8_t factor = code[i] ^ ecc[0];
        memmove(ecc, ecc + 1, QR_ECC - 1);
        ecc[QR_ECC - 1] = 0;
        for(int j = 0; j < QR_ECC; j++) ecc[j] ^= qr_gf_mul(divisor[j], factor);
    }

    for(int i = 0; i < QR_SIZE; i++) {
        qr_set(qr, 6, i, i % 2 == 0);
        qr_set(qr, i, 6, i % 2 == 0);
    }
    static const int8_t corners[3][2] = {{3, 3}, {QR_SIZE - 4, 3}, {3, QR_SIZE - 4}};
    for(int c = 0; c < 3; c++) {
        for(int dy = -4; dy <= 4; dy++) {
            for(int dx = -4; dx <= 4; dx++) {
                const int ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy;
                const int ring = ax > ay ? ax : ay;
                qr_set(qr, corners[c][0] + dx, corners[c][1] + dy, ring != 2 && ring != 4);
            }
        }
    }
    for(int dy = -2; dy <= 2; dy++) {
        for(int dx = -2; dx <= 2; dx++) {
            const bool edge = dx == 2 || dx == -2 || dy == 2 || dy == -2;
            qr_set(qr, 18 + dx, 18 + dy, edge || (!dx && !dy));
        }
    }
    /* level L, mask 0, with its check bits */
    const uint32_t format = 0x77C4;
    for(int i = 0; i < 15; i++) {
        const bool bit = format >> i & 1;
        if(i < 6) qr_set(qr, 8, i, bit);
        else if(i < 8) qr_set(qr, 8, i + 1, bit);
        else if(i == 8) qr_set(qr, 7, 8, bit);
        else qr_set(qr, 14 - i, 8, bit);
        if(i < 8) qr_set(qr, QR_SIZE - 1 - i, 8, bit);
        else qr_set(qr, 8, QR_SIZE - 15 + i, bit);
    }
    qr_set(qr, 8, QR_SIZE - 8, true);

    int bit = 0;
    for(int right = QR_SIZE - 1; right >= 1; right -= 2) {
        if(right == 6) right = 5;
        for(int v = 0; v < QR_SIZE; v++) {
            for(int j = 0; j < 2; j++) {
                const int x = right - j;
                const bool up = ((right + 1) & 2) == 0;
                const int y = up ? QR_SIZE - 1 - v : v;
                if(qr->fixed[y][x]) continue;
                bool dark = false;
                if(bit < (QR_DATA + QR_ECC) * 8) dark = code[bit / 8] >> (7 - bit % 8) & 1;
                bit++;
                qr->dark[y][x] = dark ^ ((x + y) % 2 == 0);
            }
        }
    }
    return true;
}
