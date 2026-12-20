# Stand-ins for the hardware QEMU has no model of. Linked only into the
# playground build (-DFLIPPER_PLAYGROUND=1), see tools/playground/README.md.
idf_component_register(
    SRCS "playground.c"
    REQUIRES furi furi_hal input loader gui toolbox esp_lcd esp_adc esp_wifi bt driver esp_timer
    WHOLE_ARCHIVE
)
foreach(name
    adc_hal_self_calibration adc_oneshot_read
    esp_lcd_new_i80_bus esp_lcd_new_panel_io_i80
    esp_wifi_init nimble_port_init furi_background
    spi_device_polling_transmit tinyusb_driver_install
    esp_lcd_new_panel_io_spi i2c_master_write_to_device i2c_master_write_read_device
    rmt_transmit rmt_tx_wait_all_done rmt_tx_register_event_callbacks rmt_disable
    gpio_get_level esp_deep_sleep_start)
    target_link_options(${COMPONENT_LIB} INTERFACE "-Wl,--wrap=${name}")
endforeach()
