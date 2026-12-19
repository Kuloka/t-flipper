"""Add compiled .u8f font files for asset-pack Fonts/*.c sources.

Upstream asset-pack source trees ship fonts as u8g2 C arrays. The T-Embed
port's asset_packs loader reads binary .u8f files, so compile each
`const uint8_t name[N] U8G2_FONT_SECTION("...") = "...";` literal into
Fonts/<name>.u8f while leaving the original .c file in place.
"""

import argparse
import re
import sys
import zipfile

_DECL = re.compile(
    r'const\s+uint8_t\s+\w+\s*\[(\d+)\]\s+U8G2_FONT_SECTION\([^)]*\)\s*=\s*',
    re.S,
)
_STRING = re.compile(r'"((?:[^"\\]|\\.)*)"', re.S)


def _parse_c_string_literals(source: str) -> bytes:
    match = _DECL.search(source)
    if not match:
        raise ValueError("U8G2_FONT_SECTION declaration not found")
    declared = int(match.group(1))
    out = bytearray()
    pos = match.end()
    count = 0
    # The byte data itself contains ';' characters, so only stop once a
    # non-string token (the terminating ';') follows the concatenated literals.
    while True:
        lm = _STRING.match(source, pos)
        if not lm:
            break
        pos = lm.end()
        count += 1
        literal = lm.group(1)
        i = 0
        while i < len(literal):
            ch = literal[i]
            if ch != "\\":
                out.extend(ch.encode("latin-1"))
                i += 1
                continue
            i += 1
            esc = literal[i]
            if esc in "01234567":
                j = i
                while j < len(literal) and j < i + 3 and literal[j] in "01234567":
                    j += 1
                out.append(int(literal[i:j], 8))
                i = j
            elif esc == "x":
                j = i + 1
                while j < len(literal) and literal[j] in "0123456789abcdefABCDEF":
                    j += 1
                out.append(int(literal[i + 1 : j], 16))
                i = j
            elif esc == "n":
                out.append(10)
                i += 1
            elif esc == "r":
                out.append(13)
                i += 1
            elif esc == "t":
                out.append(9)
                i += 1
            elif esc in '\\"\'?':
                out.extend(esc.encode("latin-1"))
                i += 1
            else:
                raise ValueError("unsupported escape \\" + esc)
        # skip whitespace between adjacent string literals
        while pos < len(source) and source[pos] in " \t\r\n":
            pos += 1
        if pos >= len(source) or source[pos] != '"':
            break
    if source[pos : pos + 1] != ";":
        raise ValueError("missing terminating ';'")
    # A C string initializer may be shorter than the declared array; C zero-fills
    # the rest (the compiler appends one implicit NUL).
    if len(out) > declared or len(out) + 1 < declared:
        raise ValueError("declared size %d, decoded %d" % (declared, len(out)))
    out.extend(b"\x00" * (declared - len(out)))
    if len(out) < 24:
        raise ValueError("font too small: %d" % len(out))
    return bytes(out)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input_zip")
    parser.add_argument("output_zip")
    args = parser.parse_args()

    converted = []
    with zipfile.ZipFile(args.input_zip) as src, zipfile.ZipFile(
        args.output_zip, "w", zipfile.ZIP_DEFLATED
    ) as dst:
        for entry in src.infolist():
            data = src.read(entry)
            dst.writestr(entry, data)
            name = entry.filename
            if name.endswith(".c") and "/Fonts/" in name and "asset_packs/" in name:
                try:
                    binary = _parse_c_string_literals(data.decode("latin-1"))
                except ValueError as exc:
                    print("skip %s: %s" % (name, exc), file=sys.stderr)
                    continue
                u8f = name[:-2] + ".u8f"
                dst.writestr(u8f, binary)
                converted.append((u8f, len(binary)))
    for name, size in converted:
        print("wrote %s (%d bytes)" % (name, size))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
