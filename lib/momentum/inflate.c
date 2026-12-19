#include "inflate.h"

#include <miniz.h>
#include <esp_heap_caps.h>

#include <stdint.h>
#include <stdlib.h>

bool inflate_to_callback(
    const void* data,
    size_t size,
    bool zlib_header,
    InflateSink sink,
    void* context) {
    if(!data || !size || !sink) return false;

    const uint32_t caps = MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT;
    tinfl_decompressor* state = heap_caps_malloc(sizeof(tinfl_decompressor), caps);
    uint8_t* dict = heap_caps_calloc(1, TINFL_LZ_DICT_SIZE, caps);
    bool ok = false;

    if(state && dict) {
        tinfl_init(state);
        const uint8_t* in = data;
        size_t in_left = size;
        size_t dict_pos = 0;
        while(true) {
            size_t in_size = in_left;
            size_t out_size = TINFL_LZ_DICT_SIZE - dict_pos;
            const tinfl_status status = tinfl_decompress(
                state,
                in,
                &in_size,
                dict,
                dict + dict_pos,
                &out_size,
                zlib_header ? TINFL_FLAG_PARSE_ZLIB_HEADER : 0);
            in += in_size;
            in_left -= in_size;
            if(out_size && !sink(dict + dict_pos, (int)out_size, context)) break;
            if(status != TINFL_STATUS_HAS_MORE_OUTPUT) {
                ok = status == TINFL_STATUS_DONE;
                break;
            }
            dict_pos = (dict_pos + out_size) & (TINFL_LZ_DICT_SIZE - 1);
        }
    }

    heap_caps_free(dict);
    heap_caps_free(state);
    return ok;
}
