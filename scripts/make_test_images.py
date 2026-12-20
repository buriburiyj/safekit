#!/usr/bin/env python3
"""Create sample images for SafeKit verification (with EXIF/GPS in the JPEG)."""
from pathlib import Path
import random
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent / "test-images"
OUT.mkdir(parents=True, exist_ok=True)


def gradient_noise(w, h, seed, tint):
    random.seed(seed)
    base = Image.linear_gradient("L").resize((w, h)).rotate(90 * (seed % 4))
    n = Image.effect_noise((w, h), 70).convert("L")
    img = Image.merge("RGB", [base, n, Image.linear_gradient("L").resize((w, h))])
    r, g, b = img.split()
    img = Image.merge("RGB", [
        r.point(lambda v: (v * tint[0]) // 255),
        g.point(lambda v: (v * tint[1]) // 255),
        b.point(lambda v: (v * tint[2]) // 255),
    ])
    d = ImageDraw.Draw(img)
    for i in range(26):
        x0 = random.randint(0, w - 200)
        y0 = random.randint(0, h - 200)
        d.ellipse([x0, y0, x0 + random.randint(120, 500), y0 + random.randint(120, 500)],
                  outline=(random.randint(0, 255), random.randint(0, 255), random.randint(0, 255)), width=6)
    return img


def main():
    img = gradient_noise(3000, 2000, 1, (255, 255, 255))
    exif = Image.Exif()
    exif[0x010F] = "SafeKitTestCam"
    exif[0x0110] = "Model X"
    exif[0x0131] = "SafeKit Test"
    exif[0x8825] = {
        1: "N",
        2: (35.0, 52.2, 12.0),
        3: "E",
        4: (128.0, 37.8, 48.0),
    }
    p1 = OUT / "photo-gps.jpg"
    img.save(p1, "JPEG", quality=95, exif=exif)
    assert b"Exif\x00\x00" in p1.read_bytes()[:65536], "EXIF missing in test jpeg"

    img2 = gradient_noise(1600, 1200, 2, (255, 240, 230))
    p2 = OUT / "poster.png"
    img2.save(p2, "PNG", optimize=True)

    img3 = gradient_noise(1400, 1400, 3, (230, 240, 255))
    p3 = OUT / "receipt.webp"
    img3.save(p3, "WEBP", quality=95)

    for p in (p1, p2, p3):
        im = Image.open(p)
        print(p.name, im.size, p.stat().st_size)


if __name__ == "__main__":
    main()
