#!/usr/bin/env python3
# overview.png's Jump and Draw tiles, redone from a demo shot: dev/demo/overview-tiles.py <overview.png> <shots/jump.png>
# <docs/images/excalidraw.png> <out.png>. Needs Pillow (uv run --with pillow). The other tiles are kept as they are.
import sys
from PIL import Image, ImageDraw
ov_path, jump_shot, exc_png, out = sys.argv[1:5]
ov = Image.open(ov_path).convert("RGB")
W, H, R, K = 732, 366, 18, 4  # tile size, corner radius, supersampling
BORDER = (44, 42, 39)

def tile(content):
    big = Image.new("L", (W * K, H * K), 0)
    ImageDraw.Draw(big).rounded_rectangle([0, 0, W * K - 1, H * K - 1], R * K, fill=255)
    mask = big.resize((W, H), Image.LANCZOS)
    t = Image.new("RGB", (W, H), (0, 0, 0)); t.paste(content, (0, 0))
    line = Image.new("L", (W * K, H * K), 0)
    ImageDraw.Draw(line).rounded_rectangle([0, 0, W * K - 1, H * K - 1], R * K, outline=255, width=K)
    t.paste(Image.new("RGB", (W, H), BORDER), (0, 0), line.resize((W, H), Image.LANCZOS))
    return t, mask

def place(t, mask, x, y):
    ov.paste(Image.new("RGB", (W, H), (0, 0, 0)), (x, y))  # the old tile, gone
    ov.paste(t, (x, y), mask)

# Jump: the whole dialog's width (inside its own border), from its top.
shot = Image.open(jump_shot).convert("RGB")
x0, x1, y0 = 547, 2657, 309
dlg = shot.crop((x0, y0, x1, y0 + round((x1 - x0) * H / W))).resize((W, H), Image.LANCZOS)
place(*tile(dlg), 60, 611)

# Draw: the Excalidraw panel, as tall as the tile, centred on black (as the old tile was).
exc = Image.open(exc_png).convert("RGB")
h = H - 2; w = round(exc.width * h / exc.height)
canvas = Image.new("RGB", (W, H), (0, 0, 0)); canvas.paste(exc.resize((w, h), Image.LANCZOS), ((W - w) // 2, 1))
place(*tile(canvas), 60, 1569)
ov.save(out, optimize=True)
