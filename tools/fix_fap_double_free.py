#!/usr/bin/env python3
"""Remove a call that frees the same thing twice from a .fap without sources.

  python tools/fix_fap_double_free.py APP.fap OFFSET SYMBOL OUT.fap
  python tools/fix_fap_double_free.py APP.fap - FUNCTION OUT.fap

The second form makes FUNCTION of the app return at once, for a helper that
frees what another one has freed already.

OFFSET is where the call to SYMBOL starts in .text (objdump -dr shows it as
R_XTENSA_ASM_EXPAND). The argument load before it and the call become nops.
Nothing is written unless the code there looks exactly like such a call.
"""
import struct
import sys
from pathlib import Path

from elftools.elf.elffile import ELFFile

R_XTENSA_ASM_EXPAND = 11
NOP_N = b"\x3d\xf0"


def return_at_once(source, name, out):
    data = bytearray(Path(source).read_bytes())
    with open(source, "rb") as file:
        elf = ELFFile(file)
        function = elf.get_section_by_name(".symtab").get_symbol_by_name(name)[0]
        at = elf.get_section(function["st_shndx"])["sh_offset"] + function["st_value"]
    # entry a1, n / then mov.n a10, a2, which no relocation touches
    if data[at] != 0x36 or data[at + 3:at + 5] != b"\xad\x02":
        sys.exit(f"unexpected code {data[at:at + 8].hex()}")
    data[at + 3:at + 5] = b"\x1d\xf0"  # retw.n
    Path(out).write_bytes(data)
    print(f"{Path(out).name}: {name} does nothing now")


def main():
    if sys.argv[2] == "-":
        return return_at_once(sys.argv[1], sys.argv[3], sys.argv[4])
    source, offset, name, out = sys.argv[1], int(sys.argv[2], 0), sys.argv[3], sys.argv[4]
    data = bytearray(Path(source).read_bytes())
    with open(source, "rb") as file:
        elf = ELFFile(file)
        text = elf.get_section_by_name(".text")
        rela = elf.get_section_by_name(".rela.text")
        symbols = elf.get_section(rela["sh_link"])
        inside = [(i, r) for i, r in enumerate(rela.iter_relocations())
                  if offset - 2 <= r["r_offset"] < offset + 6]
        calls = [r for _, r in inside if r["r_info_type"] == R_XTENSA_ASM_EXPAND]
        if len(calls) != 1 or symbols.get_symbol(calls[0]["r_info_sym"]).name != name:
            sys.exit(f"no call of {name} at {offset:#x}")
        at = text["sh_offset"] + offset - 2
        code = data[at:at + 8]
        # l32i.n a10, aN, imm / l32r a8 / callx8 a8
        if code[0] != 0xA8 or code[2] != 0x81 or code[5:8] != b"\xe0\x08\x00":
            sys.exit(f"unexpected code {code.hex()}")
        data[at:at + 8] = NOP_N * 4
        for i, r in inside:  # the loader skips this type; the others patch the code
            struct.pack_into("<I", data, rela["sh_offset"] + i * rela["sh_entsize"] + 4,
                             r["r_info_sym"] << 8 | R_XTENSA_ASM_EXPAND)
    Path(out).write_bytes(data)
    print(f"{Path(out).name}: second {name} at {offset:#x} removed")


if __name__ == "__main__":
    main()
