import math
from PIL import Image, ImageDraw

BLUE_TOP, BLUE_BOTTOM = (10, 132, 255), (0, 92, 220)
OUT = "public/icons"

def tile(size: int, safe: float) -> Image.Image:
    s = size * 4
    img = Image.new("RGB", (s, s))
    d = ImageDraw.Draw(img)
    for y in range(s):
        f = y / (s - 1)
        d.line([(0, y), (s, y)], fill=tuple(round(a + (b - a) * f) for a, b in zip(BLUE_TOP, BLUE_BOTTOM)))
    c, r = s / 2, s * safe / 2
    w = max(2, round(s * 0.055))
    pts = []
    for i in range(181):
        f = i / 180
        a = -math.pi * 0.65 + 2 * math.pi * 1.08 * f
        k = 1 + 0.03 * math.sin(3 * a + 0.7) + 0.05 * f
        pts.append((c + math.cos(a) * r * 0.92 * k, c + math.sin(a) * r * 0.8 * k))
    pen(d, pts, w)
    pen(d, [(c - r * 0.42, c + r * 0.02), (c - r * 0.12, c + r * 0.32), (c + r * 0.46, c - r * 0.3)], w * 1.15)
    return img.resize((size, size), Image.LANCZOS)

def pen(d: ImageDraw.ImageDraw, pts, w: float):
    """A round-nib stroke: stamp dots densely along the polyline (smooth, no joint notches)."""
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / (w * 0.15)))
        for i in range(n + 1):
            x, y = x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n
            d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill="white")

def rounded(img: Image.Image, radius: float) -> Image.Image:
    s = img.size[0]
    mask = Image.new("L", (s * 4, s * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s * 4 - 1, s * 4 - 1], radius=radius * s * 4, fill=255)
    out = img.convert("RGBA")
    out.putalpha(mask.resize((s, s), Image.LANCZOS))
    return out

for n in (192, 512):
    rounded(tile(n, 0.62), 0.22).save(f"{OUT}/icon-{n}.png")
    tile(n, 0.5).save(f"{OUT}/maskable-{n}.png")
tile(180, 0.6).save(f"{OUT}/apple-touch-icon.png")
rounded(tile(64, 0.66), 0.22).save("public/favicon.png")
print("ok")
