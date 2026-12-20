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

    make_ocr_images()


def make_ocr_images():
    """Wide (1600px) Korean test images for the photo/screenshot OCR upload flow."""
    from PIL import ImageFont
    font_path = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"
    font_bold = "/workspace/.fonts/NanumSquareNeo-cBd.ttf"

    # 1) Smishing SMS screenshot
    W, H = 1600, 900
    img = Image.new("RGB", (W, H), (240, 241, 244))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([40, 40, W - 40, H - 40], radius=48, fill=(255, 255, 255), outline=(205, 208, 214), width=3)
    f_title = ImageFont.truetype(font_bold, 64)
    f_body = ImageFont.truetype(font_path, 46)
    f_url = ImageFont.truetype(font_path, 48)
    d.text((90, 100), "[CJ대한통운]", font=f_title, fill=(20, 20, 22))
    lines = [
        ("고객님, 주소지 불일치로 배송이 보류되었습니다.", f_body, (30, 32, 36)),
        ("확인 후 재배송을 신청해 주세요.", f_body, (30, 32, 36)),
        ("http://cjlogis-top.xyz/parcel?id=8821", f_url, (25, 90, 200)),
        ("※ 24시간 내 미확인 시 반송됩니다.", f_body, (30, 32, 36)),
    ]
    y = 230
    for text, font, color in lines:
        d.text((90, y), text, font=font, fill=color)
        y += 140 if "http" not in text else 150
    img.save(OUT / "smishing-ko.png", optimize=True)

    # 2) Subscription-like contract scan with toxic clauses
    img2 = Image.new("RGB", (W, H), (250, 250, 248))
    d2 = ImageDraw.Draw(img2)
    d2.rectangle([30, 30, W - 30, H - 30], outline=(190, 190, 186), width=4)
    t_title = ImageFont.truetype(font_bold, 58)
    t_body = ImageFont.truetype(font_path, 38)
    d2.text((80, 80), "유료 구독 서비스 약관", font=t_title, fill=(22, 22, 24))
    rows = [
        "제2조 (자동결제) 이용료는 매월 자동으로 결제되며, 해지하지 않는 한 매월 자동 갱신된다.",
        "제3조 (환불) 이용자는 결제 후 어떠한 경우에도 환불받을 수 없다.",
        "제4조 (위약금) 약정 기간 내 중도 해지 시 총 이용료의 50%를 위약금으로 부과한다.",
        "제6조 (책임의 한계) 회사는 서비스 이용으로 발생한 손해에 대해 책임을 지지 않는다.",
        "제7조 (관할) 분쟁은 회사 소재지를 관할하는 법원을 전속관할 법원으로 한다.",
    ]
    y = 210
    for line in rows:
        d2.text((80, y), line, font=t_body, fill=(28, 28, 32))
        y += 128
    img2.save(OUT / "contract-ko.png", optimize=True)

    for name in ("smishing-ko.png", "contract-ko.png"):
        pth = OUT / name
        im = Image.open(pth)
        print(name, im.size, pth.stat().st_size)


if __name__ == "__main__":
    main()
