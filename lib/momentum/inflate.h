#pragma once

#include <stdbool.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/** Takes `len` unpacked bytes; returns 0 to stop. */
typedef int (*InflateSink)(const void* data, int len, void* context);

/** Unpack DEFLATE data held in memory, with or without the zlib header.
 *
 * Replaces tinfl_decompress_mem_to_callback(): the ESP32-S3 ROM exports that
 * name, but the body is a stub that returns -1 and unpacks nothing.
 *
 * Its 43 KB of state live in PSRAM, not on the caller's stack.
 *
 * @return true when the stream ended properly and the sink took everything */
bool inflate_to_callback(
    const void* data,
    size_t size,
    bool zlib_header,
    InflateSink sink,
    void* context);

#ifdef __cplusplus
}
#endif
