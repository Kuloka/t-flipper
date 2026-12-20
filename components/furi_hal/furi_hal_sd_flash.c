/**
 * @file furi_hal_sd_flash.c
 * The "SD card" of boards without a card slot: a FAT volume in the internal
 * flash (BOARD_STORAGE_PARTITION), behind the wear-levelling layer.
 *
 * Same API as furi_hal_sd.c, so storage, USB disk mode and the SD menu work
 * unchanged. Sectors are 4096 bytes, the flash erase unit.
 */

#include "boards/board.h"

#if BOARD_STORAGE_FLASH

#include "furi_hal_sd.h"
#include "../fatfs.h"

#include <string.h>
#include <ff.h>
#include <diskio_impl.h>
#include <esp_log.h>
#include <esp_partition.h>
#include <wear_levelling.h>

static const char* TAG = "FuriHalSd";

#define SD_FATFS_DRIVE "0:"

static const BYTE sd_pdrv = 0;
static wl_handle_t sd_wl = WL_INVALID_HANDLE;
static bool sd_mounted = false;

static bool sd_ready(void) {
    return sd_wl != WL_INVALID_HANDLE;
}

static bool sd_range_ok(uint32_t sector, uint32_t count) {
    const uint32_t total = furi_hal_sd_sector_count();
    return sector < total && count <= total - sector;
}

bool furi_hal_sd_read_sectors_raw(uint32_t sector, void* buf, uint32_t count) {
    if(!sd_ready() || !buf || !sd_range_ok(sector, count)) return false;
    const size_t size = wl_sector_size(sd_wl);
    const esp_err_t err = wl_read(sd_wl, sector * size, buf, count * size);
    if(err != ESP_OK) ESP_LOGE(TAG, "Flash read failed: %s", esp_err_to_name(err));
    return err == ESP_OK;
}

bool furi_hal_sd_write_sectors_raw(uint32_t sector, const void* buf, uint32_t count) {
    if(!sd_ready() || !buf || !sd_range_ok(sector, count)) return false;
    const size_t size = wl_sector_size(sd_wl);
    esp_err_t err = wl_erase_range(sd_wl, sector * size, count * size);
    if(err == ESP_OK) err = wl_write(sd_wl, sector * size, buf, count * size);
    if(err != ESP_OK) ESP_LOGE(TAG, "Flash write failed: %s", esp_err_to_name(err));
    return err == ESP_OK;
}

static DSTATUS sd_fatfs_status(BYTE pdrv) {
    return (pdrv == sd_pdrv && sd_ready()) ? 0 : STA_NOINIT;
}

static DRESULT sd_fatfs_read(BYTE pdrv, BYTE* buff, DWORD sector, UINT count) {
    if(sd_fatfs_status(pdrv)) return RES_NOTRDY;
    return furi_hal_sd_read_sectors_raw(sector, buff, count) ? RES_OK : RES_ERROR;
}

static DRESULT sd_fatfs_write(BYTE pdrv, const BYTE* buff, DWORD sector, UINT count) {
    if(sd_fatfs_status(pdrv)) return RES_NOTRDY;
    return furi_hal_sd_write_sectors_raw(sector, buff, count) ? RES_OK : RES_ERROR;
}

static DRESULT sd_fatfs_ioctl(BYTE pdrv, BYTE cmd, void* buff) {
    if(sd_fatfs_status(pdrv)) return RES_NOTRDY;
    switch(cmd) {
    case CTRL_SYNC:
        return RES_OK;
    case GET_SECTOR_COUNT:
        *((DWORD*)buff) = furi_hal_sd_sector_count();
        return RES_OK;
    case GET_SECTOR_SIZE:
        *((WORD*)buff) = furi_hal_sd_sector_size();
        return RES_OK;
    default:
        return RES_ERROR;
    }
}

static bool sd_make_fs(void) {
    void* work = malloc(FF_MAX_SS);
    if(!work) return false;
    /* No partition table (FM_SFD): the volume starts at sector 0, as in the
     * image the web installer writes. */
    const FRESULT result = f_mkfs(SD_FATFS_DRIVE, FM_FAT | FM_SFD, 0, work, FF_MAX_SS);
    free(work);
    if(result != FR_OK) ESP_LOGE(TAG, "f_mkfs failed: %d", result);
    return result == FR_OK;
}

static bool sd_prepare(void) {
    if(sd_ready()) return true;

    const esp_partition_t* part = esp_partition_find_first(
        ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_FAT, BOARD_STORAGE_PARTITION);
    if(!part) {
        ESP_LOGE(TAG, "No \"" BOARD_STORAGE_PARTITION "\" partition");
        return false;
    }
    const esp_err_t err = wl_mount(part, &sd_wl);
    if(err != ESP_OK) {
        ESP_LOGE(TAG, "wl_mount failed: %s", esp_err_to_name(err));
        sd_wl = WL_INVALID_HANDLE;
        return false;
    }

    static const ff_diskio_impl_t impl = {
        .init = &sd_fatfs_status,
        .status = &sd_fatfs_status,
        .read = &sd_fatfs_read,
        .write = &sd_fatfs_write,
        .ioctl = &sd_fatfs_ioctl,
    };
    fatfs_init();
    ff_diskio_register(sd_pdrv, &impl);

    /* Flashing the firmware alone leaves this partition blank. There is no card
     * to take out and format elsewhere, so do it here. */
    if(f_mount(&fatfs_object, SD_FATFS_DRIVE, 1) == FR_NO_FILESYSTEM) {
        ESP_LOGW(TAG, "Internal storage is blank, formatting");
        sd_make_fs();
    }
    f_mount(NULL, SD_FATFS_DRIVE, 0);

    ESP_LOGI(
        TAG,
        "Internal storage: %lu sectors of %u bytes",
        (unsigned long)furi_hal_sd_sector_count(),
        furi_hal_sd_sector_size());
    return true;
}

void furi_hal_sd_presence_init(void) {
    fatfs_init();
}

bool furi_hal_sd_has_slot(void) {
    return false;
}

bool furi_hal_sd_is_present(void) {
    return true;
}

FuriStatus furi_hal_sd_init(bool power_reset) {
    UNUSED(power_reset);
    return sd_prepare() ? FuriStatusOk : FuriStatusError;
}

FuriStatus furi_hal_sd_get_card_state(void) {
    return sd_ready() ? FuriStatusOk : FuriStatusError;
}

FuriStatus furi_hal_sd_info(FuriHalSdInfo* info) {
    if(!info || !sd_ready()) return FuriStatusError;
    memset(info, 0, sizeof(FuriHalSdInfo));
    strlcpy(info->oem_id, "IN", sizeof(info->oem_id));
    strlcpy(info->product_name, "Flash", sizeof(info->product_name));
    info->manufacturing_month = 1;
    info->manufacturing_year = 2000;
    info->sector_size = furi_hal_sd_sector_size();
    info->capacity = wl_size(sd_wl);
    return FuriStatusOk;
}

uint8_t furi_hal_sd_max_mount_retry_count(void) {
    return 3;
}

bool furi_hal_sd_mount(void) {
    if(sd_mounted) return true;
    if(!sd_prepare()) return false;
    if(f_mount(&fatfs_object, SD_FATFS_DRIVE, 1) != FR_OK) return false;
    sd_mounted = true;
    return true;
}

bool furi_hal_sd_unmount(void) {
    if(!sd_ready()) return true;
    if(f_mount(NULL, SD_FATFS_DRIVE, 0) != FR_OK) return false;
    ff_diskio_unregister(sd_pdrv);
    wl_unmount(sd_wl);
    sd_wl = WL_INVALID_HANDLE;
    sd_mounted = false;
    fatfs_init();
    return true;
}

bool furi_hal_sd_is_mounted(void) {
    return sd_mounted;
}

bool furi_hal_sd_format(void) {
    if(!sd_ready()) return false;
    f_mount(NULL, SD_FATFS_DRIVE, 0);
    sd_mounted = false;
    const bool ok = sd_make_fs();
    sd_mounted = f_mount(&fatfs_object, SD_FATFS_DRIVE, 1) == FR_OK;
    return ok && sd_mounted;
}

bool furi_hal_sd_release_fatfs(void) {
    if(!sd_mounted) return true;
    if(f_mount(NULL, SD_FATFS_DRIVE, 0) != FR_OK) return false;
    sd_mounted = false;
    return true;
}

uint32_t furi_hal_sd_sector_count(void) {
    return sd_ready() ? wl_size(sd_wl) / wl_sector_size(sd_wl) : 0;
}

uint16_t furi_hal_sd_sector_size(void) {
    return sd_ready() ? wl_sector_size(sd_wl) : 0;
}

#endif
