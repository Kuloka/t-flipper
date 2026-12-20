/**
 * @file playground.c
 * The T-Display S3 or StickS3 firmware in QEMU. The code under test is the real one: only
 * calls into hardware QEMU does not model are replaced, by the linker.
 *
 * tools/playground/run.py drives it over UART0, one command per line:
 *   k<key><type>  key u d l r o b, type s (short) or l (long)
 *   a<app id>     start an app, or the .fap at that path
 *   s             print the state
 *   p             power off; pc: and crash at the last step of it
 */

#include <furi.h>
#include <furi_hal.h>
#include <gui/gui.h>
#include <input.h>
#include <loader.h>
#include <power/power_service/power.h>

#include <esp_heap_caps.h>
#include <esp_lcd_io_i80.h>
#include <esp_lcd_io_spi.h>
#include <esp_lcd_panel_io_interface.h>
#include <esp_adc/adc_oneshot.h>
#include <esp_wifi.h>
#include <boards/board.h>
#include <driver/i2c.h>
#include <driver/spi_master.h>
#include <driver/rmt_tx.h>
#include <esp_timer.h>
#include <hal/uart_ll.h>
#include <esp_rom_sys.h>

/* ---- the emulated pins read low: without this both buttons look held ---- */

int __real_gpio_get_level(gpio_num_t pin);

int __wrap_gpio_get_level(gpio_num_t pin) {
    if(pin == BOARD_PIN_BUTTON_BOOT || pin == BOARD_PIN_BUTTON_KEY) return 1;
    return __real_gpio_get_level(pin);
}

static bool crash_on_sleep;

void __real_esp_deep_sleep_start(void);

void __wrap_esp_deep_sleep_start(void) {
    esp_rom_printf("\n@sleep\n");
    if(crash_on_sleep) abort();
    __real_esp_deep_sleep_start();
}

/* ---- ADC: the self calibration waits for a flag that never comes ---- */

uint32_t __wrap_adc_hal_self_calibration(int unit, int atten, bool internal_gnd) {
    UNUSED(unit);
    UNUSED(atten);
    UNUSED(internal_gnd);
    return 0;
}

esp_err_t __wrap_adc_oneshot_read(adc_oneshot_unit_handle_t unit, adc_channel_t ch, int* raw) {
    UNUSED(unit);
    UNUSED(ch);
    *raw = 2400; /* a half full cell behind the 1:2 divider */
    return ESP_OK;
}

/* ---- radio: none. Both stacks report that, the apps must cope ---- */

esp_err_t __wrap_esp_wifi_init(const wifi_init_config_t* config) {
    UNUSED(config);
    return ESP_ERR_NO_MEM;
}

esp_err_t __wrap_nimble_port_init(void) {
    return ESP_ERR_NO_MEM;
}

/* ---- SPI and USB: a transfer never ends. Nothing is wired to the header ---- */

esp_err_t __wrap_spi_device_polling_transmit(spi_device_handle_t device, spi_transaction_t* t) {
    UNUSED(device);
    if(t->flags & SPI_TRANS_USE_RXDATA) {
        memset(t->rx_data, 0, sizeof(t->rx_data));
    } else if(t->rx_buffer) {
        memset(t->rx_buffer, 0, ((t->rxlength ? t->rxlength : t->length) + 7) / 8);
    }
    return ESP_OK;
}

esp_err_t __wrap_tinyusb_driver_install(const void* config) {
    UNUSED(config);
    return ESP_ERR_NOT_SUPPORTED;
}

/* ---- RMT (infrared and Sub-GHz transmit): every packet takes 50 ms. The
 * encoder is not run, so its code is not covered here ---- */

#define RMT_PACKET_US 50000

static struct {
    rmt_channel_handle_t channel;
    rmt_tx_done_callback_t done;
    void* context;
    esp_timer_handle_t timer;
} rmt;

static void rmt_done(void* context) {
    UNUSED(context);
    const rmt_tx_done_event_data_t event = {.num_symbols = 1};
    if(rmt.done) rmt.done(rmt.channel, &event, rmt.context);
}

esp_err_t __wrap_rmt_tx_register_event_callbacks(
    rmt_channel_handle_t channel,
    const rmt_tx_event_callbacks_t* callbacks,
    void* context) {
    rmt.channel = channel;
    rmt.done = callbacks->on_trans_done;
    rmt.context = context;
    return ESP_OK;
}

esp_err_t __wrap_rmt_transmit(
    rmt_channel_handle_t channel,
    rmt_encoder_handle_t encoder,
    const void* payload,
    size_t size,
    const rmt_transmit_config_t* config) {
    furi_check(channel && encoder && payload && size && config);
    if(channel != rmt.channel) return ESP_OK; /* infrared waits instead */
    if(!rmt.timer) {
        const esp_timer_create_args_t args = {.callback = rmt_done, .name = "rmt"};
        furi_check(esp_timer_create(&args, &rmt.timer) == ESP_OK);
    }
    esp_timer_stop(rmt.timer);
    return esp_timer_start_once(rmt.timer, RMT_PACKET_US);
}

esp_err_t __wrap_rmt_tx_wait_all_done(rmt_channel_handle_t channel, int timeout_ms) {
    UNUSED(channel);
    UNUSED(timeout_ms);
    vTaskDelay(pdMS_TO_TICKS(RMT_PACKET_US / 1000));
    return ESP_OK;
}

esp_err_t __real_rmt_disable(rmt_channel_handle_t channel);

esp_err_t __wrap_rmt_disable(rmt_channel_handle_t channel) {
    if(channel == rmt.channel) {
        if(rmt.timer) esp_timer_stop(rmt.timer);
        rmt.channel = NULL;
        rmt.done = NULL;
    }
    return __real_rmt_disable(channel);
}

/* ---- panel: keeps the picture, read by run.py out of the emulator's memory ---- */

#define PANEL_W 320
#define PANEL_H 240 /* T-Display S3: 320x170 at 0,35; StickS3: 240x135 at 40,53 */

EXT_RAM_BSS_ATTR uint16_t playground_panel[PANEL_W * PANEL_H];

static struct {
    esp_lcd_panel_io_t base;
    esp_lcd_panel_io_color_trans_done_cb_t done;
    void* done_context;
    int x0, x1, y0, y1;
} io;

static esp_err_t io_rx_param(esp_lcd_panel_io_t* self, int cmd, void* param, size_t size) {
    UNUSED(self);
    UNUSED(cmd);
    memset(param, 0, size);
    return ESP_OK;
}

static esp_err_t io_tx_param(esp_lcd_panel_io_t* self, int cmd, const void* param, size_t size) {
    UNUSED(self);
    const uint8_t* p = param;
    if(size == 4 && cmd == 0x2A) {
        io.x0 = p[0] << 8 | p[1];
        io.x1 = p[2] << 8 | p[3];
    } else if(size == 4 && cmd == 0x2B) {
        io.y0 = p[0] << 8 | p[1];
        io.y1 = p[2] << 8 | p[3];
    }
    return ESP_OK;
}

static esp_err_t io_tx_color(esp_lcd_panel_io_t* self, int cmd, const void* data, size_t size) {
    UNUSED(cmd);
    const uint16_t* pixel = data;
    /* Past the panel or more data than the window holds: garbage on a real one. */
    furi_check(io.x0 <= io.x1 && io.x1 < PANEL_W && io.y0 <= io.y1 && io.y1 < PANEL_H);
    furi_check(size == (size_t)(io.x1 - io.x0 + 1) * (io.y1 - io.y0 + 1) * 2);
    for(int y = io.y0; y <= io.y1; y++) {
        memcpy(&playground_panel[y * PANEL_W + io.x0], pixel, (io.x1 - io.x0 + 1) * 2);
        pixel += io.x1 - io.x0 + 1;
    }
    if(io.done) io.done(self, NULL, io.done_context);
    return ESP_OK;
}

static esp_err_t io_del(esp_lcd_panel_io_t* self) {
    UNUSED(self);
    return ESP_OK;
}

static esp_err_t
    io_callbacks(esp_lcd_panel_io_t* self, const esp_lcd_panel_io_callbacks_t* cbs, void* context) {
    UNUSED(self);
    io.done = cbs->on_color_trans_done;
    io.done_context = context;
    return ESP_OK;
}

esp_err_t __wrap_esp_lcd_new_i80_bus(
    const esp_lcd_i80_bus_config_t* config,
    esp_lcd_i80_bus_handle_t* bus) {
    UNUSED(config);
    *bus = (esp_lcd_i80_bus_handle_t)&io;
    return ESP_OK;
}

static void io_new(esp_lcd_panel_io_color_trans_done_cb_t done, void* context) {
    io.base = (esp_lcd_panel_io_t){
        .rx_param = io_rx_param,
        .tx_param = io_tx_param,
        .tx_color = io_tx_color,
        .del = io_del,
        .register_event_callbacks = io_callbacks,
    };
    io.done = done;
    io.done_context = context;
}

esp_err_t __wrap_esp_lcd_new_panel_io_i80(
    esp_lcd_i80_bus_handle_t bus,
    const esp_lcd_panel_io_i80_config_t* config,
    esp_lcd_panel_io_handle_t* out) {
    UNUSED(bus);
    io_new(config->on_color_trans_done, config->user_ctx);
    *out = &io.base;
    return ESP_OK;
}

esp_err_t __wrap_esp_lcd_new_panel_io_spi(
    esp_lcd_spi_bus_handle_t bus,
    const esp_lcd_panel_io_spi_config_t* config,
    esp_lcd_panel_io_handle_t* out) {
    UNUSED(bus);
    io_new(config->on_color_trans_done, config->user_ctx);
    *out = &io.base;
    return ESP_OK;
}

/* ---- I2C: nobody answers, except the power chip and the codec of the StickS3 ---- */

static uint8_t pm1[256] = {
    [0x00] = 0x50, 0x20, /* ID */
    [0x12] = 0x01, /* not charging */
    [0x22] = 0x0A, 0x0F, /* battery 3850 mV, no USB */
};

static bool i2c_answers(i2c_port_t port, uint8_t address) {
#if BOARD_HAS_M5PM1
    return port == BOARD_PM1_I2C_PORT && (address == 0x6E || address == 0x18);
#else
    UNUSED(port);
    UNUSED(address);
    return false;
#endif
}

esp_err_t __wrap_i2c_master_write_to_device(
    i2c_port_t port,
    uint8_t address,
    const uint8_t* data,
    size_t size,
    TickType_t wait) {
    UNUSED(wait);
    if(!i2c_answers(port, address)) return ESP_FAIL;
    if(address == 0x6E && size == 2) pm1[data[0]] = data[1];
    esp_rom_printf("@i2c %02x: %02x=%02x\n", address, data[0], size > 1 ? data[1] : 0);
    return ESP_OK;
}

esp_err_t __wrap_i2c_master_write_read_device(
    i2c_port_t port,
    uint8_t address,
    const uint8_t* data,
    size_t size,
    uint8_t* out,
    size_t out_size,
    TickType_t wait) {
    UNUSED(wait);
    if(!i2c_answers(port, address) || size != 1 || data[0] + out_size > sizeof(pm1)) return ESP_FAIL;
    memcpy(out, &pm1[data[0]], out_size);
    return ESP_OK;
}

/* ---- commands ---- */

static void send_key(FuriPubSub* input, char key_name, bool is_long) {
    static const char names[] = "udrlob"; /* the order of InputKey */
    const char* found = strchr(names, key_name);
    if(!found || !key_name) return;
    static uint32_t sequence = 1000000;
    InputEvent event = {
        .sequence_source = INPUT_SEQUENCE_SOURCE_HARDWARE,
        .sequence_counter = ++sequence,
        .key = (InputKey)(found - names),
        .type = InputTypePress,
    };
    furi_pubsub_publish(input, &event);
    furi_delay_ms(is_long ? 60 : 20);
    event.type = is_long ? InputTypeLong : InputTypeShort;
    furi_pubsub_publish(input, &event);
    event.type = InputTypeRelease;
    furi_pubsub_publish(input, &event);
}

static void print_state(Loader* loader) {
    esp_rom_printf(
        "\n@state app=%s int=%u largest=%u min=%u psram=%u heap=%s\n",
        loader_is_locked(loader) ? "run" : "-",
        heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
        heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
        heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
        heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
        heap_caps_check_integrity_all(true) ? "ok" : "CORRUPT");
}

static int32_t playground_thread(void* context) {
    UNUSED(context);
    FuriPubSub* input = furi_record_open(RECORD_INPUT_EVENTS);
    Loader* loader = furi_record_open(RECORD_LOADER);
    furi_record_open(RECORD_GUI);
    esp_rom_printf("\n@ready\n");

    char line[160];
    size_t used = 0;
    while(true) {
        uart_dev_t* uart = UART_LL_GET_HW(0);
        while(uart_ll_get_rxfifo_len(uart)) {
            uint8_t c;
            uart_ll_read_rxfifo(uart, &c, 1);
            if(c != '\n') {
                if(used + 1 < sizeof(line)) line[used++] = c;
                continue;
            }
            line[used] = '\0';
            used = 0;
            if(line[0] == 'k') {
                send_key(input, line[1], line[2] == 'l');
            } else if(line[0] == 'a') {
                const LoaderStatus status = loader_start(loader, line + 1, NULL, NULL);
                esp_rom_printf("\n@start %d\n", status);
            } else if(line[0] == 's') {
                print_state(loader);
            } else if(line[0] == 'p') {
                crash_on_sleep = line[1] == 'c';
                power_off(furi_record_open(RECORD_POWER));
            }
        }
        furi_delay_ms(5);
    }
    return 0;
}

/* app_main() ends in furi_background(), with every service running. */
void __real_furi_background(void);

void __wrap_furi_background(void) {
    furi_thread_start(furi_thread_alloc_ex("Playground", 4096, playground_thread, NULL));
    __real_furi_background();
}
