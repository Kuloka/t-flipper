/* gcc -Wall -Werror two_buttons_test.c -o t && ./t */
#include "../../targets/lilygo_t_display_s3/two_buttons.h"
#include <stdio.h>
#include <string.h>

static char out[256];
static void emit(void* ctx, TwoBtnKey key, TwoBtnEvent event) {
    (void)ctx;
    const char* k[] = {"Up", "Down", "Right", "Left", "Ok", "Back"};
    const char* e[] = {"", "+", "-"};
    if(event == TwoBtnAxis) {
        strcat(out, "axis ");
    } else {
        strcat(strcat(strcat(out, k[key]), e[event]), " ");
    }
}

/* steps: pairs of "which buttons are down" (1 BOOT, 2 KEY) and for how long */
static int check(const char* name, const int* steps, int n, const char* want) {
    TwoButtons b = {0};
    uint32_t now = 0xffffff00u; /* also crosses the tick wrap */
    out[0] = 0;
    for(int i = 0; i < n; i += 2)
        for(int t = 0; t < steps[i + 1]; t += 4, now += 4)
            two_buttons_step(&b, steps[i] & 1, steps[i] & 2, now, emit, NULL);
    const int ok = !strcmp(out, want) && b.state == TwoBtnIdle;
    printf("%s %-22s [%s]\n", ok ? "ok  " : "FAIL", name, out);
    return !ok;
}
#define T(name, want, ...) \
    { const int s[] = {__VA_ARGS__}; bad += check(name, s, sizeof(s) / sizeof(*s), want); }

int main(void) {
    int bad = 0;
    T("BOOT click", "Up ", 1, 100, 0, 50)
    T("KEY click", "Down ", 2, 100, 0, 50)
    T("KEY hold", "Ok ", 2, 1500, 0, 50)
    T("BOOT hold", "Back ", 1, 600, 0, 50)
    T("BOOT long hold", "Back Back+ Back- ", 1, 1500, 0, 50)
    T("sideways and back", "axis Left Right axis Up ", 3, 60, 0, 50, 1, 60, 0, 50, 2, 60, 0, 50, 3, 60, 0, 50, 1, 60, 0, 50)
    T("one after the other", "axis ", 1, 60, 3, 60, 2, 60, 0, 50)
    T("hold works sideways", "axis Ok Back ", 3, 60, 0, 50, 2, 500, 0, 50, 1, 500, 0, 50)
    T("both held", "Ok+ Ok- ", 1, 60, 3, 900, 2, 900, 0, 50)
    T("second joins a hold", "Ok ", 2, 500, 3, 900, 0, 50)
    T("rolled over", "Up Down ", 1, 60, 2, 60, 0, 50)
    T("fast clicks", "Down Down Down ", 2, 40, 0, 40, 2, 40, 0, 40, 2, 40, 0, 40)
    return bad;
}
