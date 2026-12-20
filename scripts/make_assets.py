#!/usr/bin/env python3
"""Generate SafeKit PWA icons + OG image (1200x630) with PIL."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT_ICONS = ROOT / "public" / "icons"
OUT_ICONS.mkdir(parents=True, exist_ok=True)

BOLD = "/workspace/.fonts/NanumSquareNeo-cBd.ttf"
REG = "/workspace/.fonts/NanumSquareNeo-bRg.ttf"
BLUE = (49, 130, 246, 255)
BLUE_DARK = (31, 111, 229, 255)
WHITE = (255, 255, 255, 255)
BG = (245, 245, 243, 255)
INK = (23, 24, 26, 255)
TEXT2 = (67, 70, 76, 255)
MUTED = (117, 122, 130, 255)
BORDER = (228, 229, 231, 255)
SAFE = (11, 154, 85, 255)
WARN = (191, 116, 0, 255)


def font(path, size):
    return ImageFont.truetype(path, size)


def draw_shield(d, cx, cy, size, fill=WHITE, check_fill=BLUE, stroke=None):
    """Draw a shield with a check mark centred at (cx, cy). `size` is overall height."""
    w = size * 0.78
    h = size
    x0 = cx - w / 2
    y0 = cy - h / 2
    pts = [
        (cx, y0),
        (x0 + w, y0 + h * 0.14),
        (x0 + w, y0 + h * 0.48),
        (x0 + w * 0.86, y0 + h * 0.72),
        (cx, y0 + h),
        (x0 + w * 0.14, y0 + h * 0.72),
        (x0, y0 + h * 0.48),
        (x0, y0 + h * 0.14),
    ]
    d.polygon(pts, fill=fill)
    # check mark
    s = size
    p1 = (cx - s * 0.19, cy - s * 0.02)
    p2 = (cx - s * 0.05, cy + s * 0.13)
    p3 = (cx + s * 0.22, cy - s * 0.16)
    d.line([p1, p2, p3], fill=check_fill, width=max(3, int(s * 0.085)), joint="curve")
    for p in (p1, p2, p3):
        r = max(2, int(s * 0.042))
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=check_fill)


def make_icon(size, maskable=False, rounded=True):
    S = 4  # supersample
    big = size * S
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle([0, 0, big, big], fill=BLUE)
        draw_shield(d, big / 2, big / 2, big * 0.50, WHITE, BLUE)
    else:
        radius = int(big * 0.235) if rounded else 0
        d.rounded_rectangle([0, 0, big - 1, big - 1], radius=radius, fill=BLUE)
        # subtle flat inner highlight strip (no gradient)
        draw_shield(d, big / 2, big / 2, big * 0.6, WHITE, BLUE)
    img = img.resize((size, size), Image.LANCZOS)
    return img


def make_og():
    W, H = 1200, 630
    S = 2
    img = Image.new("RGB", (W * S, H * S), BG)
    d = ImageDraw.Draw(img)

    def sc(v):
        return int(v * S)

    # Logo mark
    d.rounded_rectangle([sc(72), sc(64), sc(148), sc(140)], radius=sc(20), fill=BLUE)
    draw_shield(d, sc(110), sc(102), sc(52), WHITE, BLUE)

    d.text((sc(166), sc(70)), "SafeKit", font=font(BOLD, sc(52)), fill=INK)
    d.text((sc(74), sc(170)), "스미싱·사기 판별  ·  약관 독소조항 체크  ·  로컬 파일 도구", font=font(BOLD, sc(30)), fill=TEXT2)

    d.text((sc(72), sc(246)), "의심스러운 문자와 계약서,", font=font(BOLD, sc(60)), fill=INK)
    d.text((sc(72), sc(322)), "사진 한 장까지 한 곳에서.", font=font(BOLD, sc(60)), fill=INK)
    d.text((sc(74), sc(408)), "0.01초 로컬 판별 · 서버 업로드 0바이트 · 무료 · KO/EN/JA", font=font(REG, sc(24)), fill=MUTED)

    cards = [
        ("사기 판별", "스미싱 링크·문자 즉시 검사", BLUE, (49, 130, 246, 26)),
        ("약관 체크", "독소조항 탐지 + 3줄 요약", WARN, (224, 138, 0, 34)),
        ("로컬 파일 도구", "압축·EXIF 제거·PDF 합치기", SAFE, (11, 154, 85, 28)),
    ]
    cw, ch, gap = 336, 112, 24
    x = 72
    y = 462
    for title, desc, color, soft in cards:
        # PIL RGB has no alpha blending via fill; emulate soft tint
        tint = tuple(int(BG[i] * 0.88 + color[i] * 0.12) for i in range(3))
        d.rounded_rectangle([sc(x), sc(y), sc(x + cw), sc(y + ch)], radius=sc(18), fill=(255, 255, 255), outline=BORDER, width=sc(2))
        d.rounded_rectangle([sc(x + 18), sc(y + 32), sc(x + 66), sc(y + 80)], radius=sc(12), fill=tint)
        d.ellipse([sc(x + 33), sc(y + 47), sc(x + 51), sc(y + 65)], fill=color)
        d.text((sc(x + 82), sc(y + 24)), title, font=font(BOLD, sc(25)), fill=INK)
        d.text((sc(x + 82), sc(y + 60)), desc, font=font(REG, sc(18)), fill=MUTED)
        x += cw + gap

    d.text((sc(72), sc(592)), "yjun-safekit.pages.dev", font=font(BOLD, sc(20)), fill=MUTED)
    d.text((sc(820), sc(592)), "생활 안전 도구 3종 · 무료 웹앱", font=font(REG, sc(19)), fill=MUTED)

    img = img.resize((W, H), Image.LANCZOS)
    img.save(ROOT / "public" / "og-image.png", optimize=True)


def main():
    make_icon(192).save(OUT_ICONS / "icon-192.png", optimize=True)
    make_icon(512).save(OUT_ICONS / "icon-512.png", optimize=True)
    make_icon(512, maskable=True).save(OUT_ICONS / "icon-maskable-512.png", optimize=True)
    make_og()
    print("assets written")


if __name__ == "__main__":
    main()
