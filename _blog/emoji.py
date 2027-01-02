#!/usr/bin/env python3
"""Turn _blog/emoji.txt into the sprite sheet and the lookup the blog uses.

    python3 _blog/emoji.py

Writes assets/blog/emoji.png (12 x 12 pixels each) and js/emoji.js. For old
phones it also writes one picture each in assets/blog/px, the list /wap/blog
uses (_data/emoji.json), and the codes in _worker/post.js.
"""
import json
import re
import struct
import sys
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
COLS = 16
SIZE = 12
INK = {
    "K": "3b2a33", "R": "f0402c", "O": "ff8a1c", "Y": "ffc400", "G": "43b649", "B": "2a63d6",
    "S": "3fb6ee", "P": "9a55c4", "M": "ff6fa8", "N": "96552b", "T": "f6c98f", "W": "ffffff",
}
# the round face the "face" ones are drawn on, left half
FACE = ["....YY", "..YYYY", ".YYYYY", ".YYYYY", "YYYYYY", "YYYYYY", "YYYYYY", "YYYYYY", ".YYYYY", ".YYYYY", "..YYYY", "....YY"]


def read():
    blocks = []
    for line in (HERE / "emoji.txt").read_text("utf-8").splitlines():
        if line.startswith("#"):
            continue
        if not line.strip():
            blocks.append([])
        else:
            if not blocks:
                blocks.append([])
            blocks[-1].append(line.strip())
    return [block for block in blocks if block]


def draw(block):
    name, *stands_for = block[0].split()
    rows = block[1:]
    if stands_for and stands_for[-1].startswith("face"):
        skin = (stands_for.pop().split(":") + ["Y"])[1]
        face = [row.replace("Y", skin) for row in FACE]
        for i, row in enumerate(rows):
            at = i + 3
            face[at] = "".join("." if under == "." else over for under, over in zip(face[at], row))
        rows = face
    rows = [row + row[::-1] if len(row) == SIZE // 2 else row for row in rows]
    wrong = [row for row in rows if len(row) != SIZE or set(row) - set(INK) - {"."}]
    if len(rows) != SIZE or wrong:
        sys.exit(f"{name}: needs 12 rows of 12 (or 6), got {len(rows)} rows, wrong: {wrong}")
    return name, [e.replace("\ufe0f", "") for e in stands_for], rows


def png(path, width, height, pixels):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    raw = b"".join(b"\0" + bytes(pixels[y * width * 4 : (y + 1) * width * 4]) for y in range(height))
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def main():
    drawn = [draw(block) for block in read()]
    lines = -(-len(drawn) // COLS)
    width, height = COLS * SIZE, lines * SIZE
    pixels = bytearray(width * height * 4)
    names, lookup = [], {}
    for n, (name, stands_for, rows) in enumerate(drawn):
        names.append(name)
        for emoji in stands_for:
            if emoji in lookup:
                sys.exit(f"{emoji} is both {names[lookup[emoji]]} and {name}")
            lookup[emoji] = n
        for y, row in enumerate(rows):
            for x, ink in enumerate(row):
                if ink != ".":
                    at = ((n // COLS * SIZE + y) * width + n % COLS * SIZE + x) * 4
                    pixels[at : at + 4] = bytes.fromhex(INK[ink]) + b"\xff"
    (ROOT / "assets/blog").mkdir(parents=True, exist_ok=True)
    png(ROOT / "assets/blog/emoji.png", width, height, pixels)
    (ROOT / "js/emoji.js").write_text(
        "// Made by _blog/emoji.py from _blog/emoji.txt\n"
        + "var PX = "
        + json.dumps({"cols": COLS, "rows": lines, "names": names, "lookup": lookup}, ensure_ascii=False, separators=(",", ":"))
        + ";\n",
        "utf-8",
    )

    (ROOT / "assets/blog/px").mkdir(exist_ok=True)
    for name, _, rows in drawn:
        small = b"".join(b"\0" * 4 if ink == "." else bytes.fromhex(INK[ink]) + b"\xff" for row in rows for ink in row)
        png(ROOT / f"assets/blog/px/{name}.png", SIZE, SIZE, small)
    (ROOT / "_data").mkdir(exist_ok=True)
    pairs = sorted(([emoji, names[n]] for emoji, n in lookup.items()), key=lambda pair: -len(pair[0]))
    (ROOT / "_data/emoji.json").write_text(json.dumps(pairs, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    worker = ROOT / "_worker/post.js"
    codes = json.dumps({name: stands_for[0] for name, stands_for, _ in drawn if stands_for}, ensure_ascii=False, separators=(",", ":"))
    worker.write_text(re.sub(r"(?m)^const EMOJI = .*$", lambda _: f"const EMOJI = {codes};", worker.read_text("utf-8")), "utf-8")
    print(f"{len(drawn)} drawn, {len(lookup)} emoji covered")


main()
