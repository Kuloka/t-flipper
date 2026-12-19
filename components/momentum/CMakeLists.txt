idf_component_register(
    SRCS
        "../../lib/momentum/settings.c"
        "../../lib/momentum/settings_core.c"
        "../../lib/momentum/png_icon.c"
        "../../lib/momentum/inflate.c"
        "../../lib/momentum/boot_screen.c"
    INCLUDE_DIRS "../../lib"
    REQUIRES furi furi_hal storage flipper_format esp_rom nvs_flash
)
