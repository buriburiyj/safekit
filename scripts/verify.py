#!/usr/bin/env python3
"""SafeKit full verification with Playwright (desktop 1280x900 + mobile 390x844).

Usage (needs LD_LIBRARY_PATH=/workspace/deps/root/usr/lib/x86_64-linux-gnu:/workspace/.libs/pw/usr/lib/x86_64-linux-gnu):
  python3 scripts/verify.py                       # against local static server
  python3 scripts/verify.py --base https://yjun-safekit.pages.dev/ --ai
"""
import argparse
import functools
import http.server
import json
import shutil
import socketserver
import threading
import time
import zipfile
from pathlib import Path

import pymupdf
from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
IMGS = HERE / "test-images"
IMG_FILES = [IMGS / "photo-gps.jpg", IMGS / "poster.png", IMGS / "receipt.webp"]

results = []


def check(name, ok, extra=""):
    results.append({"name": name, "ok": bool(ok), "extra": str(extra)[:700]})
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(extra)[:400]) if extra and not ok else ""))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(directory):
    handler = functools.partial(Quiet, directory=directory)

    class S(socketserver.ThreadingTCPServer):
        allow_reuse_address = True
        daemon_threads = True

    srv = S(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def overflow_px(page):
    return page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth")


def attach_logs(page, errors, bad_responses, requests):
    page.on("console", lambda m: errors.append("console:" + m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))
    page.on("response", lambda r: bad_responses.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.on("request", lambda r: requests.append((r.method, r.url)))


def wait_compress_done(page, n, timeout=45000):
    page.wait_for_function(
        """(n) => {
          const items = document.querySelectorAll('#fileList .file-item');
          if (items.length !== n) return false;
          return Array.from(items).every(el => {
            if (el.classList.contains('is-busy')) return false;
            const st = el.querySelector('.file-stats');
            return st && (st.textContent.includes('→') || st.textContent.includes('Error') || st.textContent.includes('error'));
          });
        }""",
        arg=n, timeout=timeout,
    )


def wait_pdf_list(page, n, timeout=20000):
    page.wait_for_function(
        """(n) => {
          const items = document.querySelectorAll('#fileList .file-item');
          return items.length === n && !document.querySelector('#fileList .is-busy');
        }""",
        arg=n, timeout=timeout,
    )


def eval_score(page):
    return page.eval_on_selector("#scamCard .gauge-num strong", "el => Number(el.textContent)")


def read_text(page, sel):
    return page.eval_on_selector(sel, "el => el.textContent")


def scam_reasons_text(page):
    return page.eval_on_selector("#scamCard", "el => el.textContent")


def choose_file(page, files):
    page.set_input_files("#fileInput", [str(f) for f in files])


def desktop_flow(browser, base, shots, dl_dir, do_ai):
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR", accept_downloads=True, color_scheme="light")
    try:
        ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    except Exception:
        pass
    page = ctx.new_page()
    errors, bad_responses, requests = [], [], []
    attach_logs(page, errors, bad_responses, requests)

    page.goto(base, wait_until="load")
    page.wait_for_timeout(500)

    # --- initial structure
    check("desktop title has SafeKit", "SafeKit" in page.title(), page.title())
    tabs = page.eval_on_selector_all(".tab", "els => els.map(e => e.textContent.trim())")
    check("desktop 3 tabs with exact labels", tabs == ["🛡️ 사기 판별", "📄 약관 체크", "🔒 로컬 파일 도구"], tabs)
    check("desktop initial no horizontal overflow", overflow_px(page) <= 1, overflow_px(page))
    check("desktop empty state shown", page.locator("#scamResult .empty").count() == 1)

    # --- sponsor slot / PLUS
    sp = page.eval_on_selector(".sponsor-card", "a => ({href: a.href, text: a.textContent})")
    check("sponsor native slot rendered from SPONSORS", "yjun-free-ai.pages.dev" in sp["href"], sp)
    page.click("#plusBtn")
    page.wait_for_timeout(150)
    plus_open = page.evaluate("() => document.querySelector('#plusDialog').open")
    plus_items = page.locator("#plusDialog .plus-list li").count()
    check("PLUS preview dialog opens with 3 benefits", plus_open and plus_items == 3, (plus_open, plus_items))
    page.click("#plusClose")
    page.wait_for_timeout(100)

    # --- theme toggle
    bg_light = page.evaluate("() => getComputedStyle(document.body).backgroundColor")
    page.click("#themeBtn")
    page.wait_for_timeout(100)
    theme_now = page.evaluate("() => document.documentElement.getAttribute('data-theme')")
    bg_dark = page.evaluate("() => getComputedStyle(document.body).backgroundColor")
    check("dark mode toggle changes theme & background", theme_now == "dark" and bg_dark != bg_light, (theme_now, bg_light, bg_dark))
    page.click("#themeBtn")
    page.wait_for_timeout(100)

    # --- SCAM: parcel example
    page.click("#scamChips .chip >> nth=0")
    page.wait_for_selector("#scamCard")
    page.wait_for_timeout(300)
    score1 = eval_score(page)
    lvl1 = page.eval_on_selector("#scamCard", "el => el.className")
    reasons_text = scam_reasons_text(page)
    n_reasons = page.locator("#scamCard .reason").count()
    check("scam parcel example → danger, score>=50", "lvl-danger" in lvl1 and score1 >= 50, (lvl1, score1))
    check("scam parcel example lists concrete reasons (>=3)", n_reasons >= 3, n_reasons)
    check("scam reasons mention brand impersonation & delivery",
          ("사칭" in reasons_text or "브랜드" in reasons_text) and "택배" in reasons_text, reasons_text[:200])
    check("scam example test buttons = 3", page.locator("#scamChips .chip").count() == 3)
    page.screenshot(path=str(shots / "01-desktop-scam.png"))

    # share copy
    page.click("#scamShareBtn")
    page.wait_for_timeout(350)
    toast_text = read_text(page, "#toast")
    clip = ""
    try:
        clip = page.evaluate("() => navigator.clipboard.readText()")
    except Exception:
        clip = ""
    share_ok = ("복사됨" in toast_text) and (len(clip) == 0 or ("스미싱" in clip and "위험도" in clip))
    check("share for family/friends copies Kakao-ready text", share_ok, {"toast": toast_text, "clip": clip[:120]})

    # safe example
    page.click("#scamChips .chip >> nth=2")
    page.wait_for_timeout(300)
    score_safe = eval_score(page)
    lvl_safe = page.eval_on_selector("#scamCard", "el => el.className")
    check("scam normal notice → safe (score 0)", "lvl-safe" in lvl_safe and score_safe == 0, (lvl_safe, score_safe))

    # custom typosquat URL
    page.fill("#scamInput", "https://kaka0.com/login")
    page.click("#scamCheck")
    page.wait_for_timeout(250)
    ty_text = scam_reasons_text(page)
    lvl_ty = page.eval_on_selector("#scamCard", "el => el.className")
    check("typosquat kaka0.com detected", "위장" in ty_text and ("lvl-danger" in lvl_ty or "lvl-caution" in lvl_ty), (lvl_ty, ty_text[:160]))

    # @ trick + shortener
    page.fill("#scamInput", "https://naver.com@bit.ly/abc")
    page.click("#scamCheck")
    page.wait_for_timeout(250)
    at_text = scam_reasons_text(page)
    check("shortener + @ trick detected", ("단축" in at_text) and ("@ 우회" in at_text), at_text[:160])

    # clear
    page.click("#scamClear")
    page.wait_for_timeout(150)
    check("scam clear resets to empty state", page.locator("#scamResult .empty").count() == 1)

    # AI deep analysis (optional, live only)
    if do_ai:
        page.click("#scamChips .chip >> nth=0")
        page.wait_for_timeout(250)
        page.click("#scamAiBtn")
        try:
            page.wait_for_selector("#scamAiPanel .ai-body, #scamAiPanel .ai-error", timeout=75000)
            has_body = page.locator("#scamAiPanel .ai-body").count() == 1
            body_txt = read_text(page, "#scamAiPanel .ai-body") if has_body else read_text(page, "#scamAiPanel")
            check("AI deep analysis (scam) returns text", has_body and len(body_txt.strip()) >= 15, body_txt[:200])
        except PWTimeout:
            check("AI deep analysis (scam) returns text", False, "timeout")
        page.screenshot(path=str(shots / "07-desktop-scam-ai.png"))

    # --- TERMS
    page.click("#tab-terms")
    page.wait_for_timeout(200)
    check("terms tab shows empty state", page.locator("#termsResult .empty").count() == 1)
    check("terms sample buttons = 3", page.locator("#termsChips .chip").count() == 3)
    page.click("#termsChips .chip >> nth=1")  # subscription terms
    page.wait_for_selector("#termsSummary")
    page.wait_for_timeout(300)
    sum_items = page.eval_on_selector_all("#termsSummary .summary-list li", "els => els.map(e => e.textContent.trim())")
    n_find = page.locator("#termsFindings .finding").count()
    n_high = page.locator("#termsFindings .finding.sev-high").count()
    t_text = read_text(page, "#termsResult")
    check("terms 3-line summary present", len(sum_items) == 3 and all(len(s) > 6 for s in sum_items), sum_items)
    check("subscription terms → many findings (>=5) incl. red", n_find >= 5 and n_high >= 3, (n_find, n_high))
    check("subscription detects refund / jurisdiction / liability",
          all(k in t_text for k in ["환불", "관할", "책임"]), t_text[:240])
    check("terms highlight marks exist", page.locator("#termsFindings mark").count() >= 3)
    page.screenshot(path=str(shots / "02-desktop-terms.png"))

    page.click("#termsChips .chip >> nth=0")  # part-time contract
    page.wait_for_timeout(300)
    w_text = read_text(page, "#termsResult")
    n_find_w = page.locator("#termsFindings .finding").count()
    check("part-time contract detects wage/damages/secret (>=4)",
          n_find_w >= 4 and ("급여" in w_text or "수당" in w_text) and "손해배상" in w_text and "비밀" in w_text, (n_find_w, w_text[:200]))

    page.click("#termsChips .chip >> nth=2")  # second-hand notice
    page.wait_for_timeout(300)
    tr_text = read_text(page, "#termsResult")
    tr_titles = page.eval_on_selector_all("#termsFindings .finding-title", "els => els.map(e => e.textContent)")
    check("second-hand notice: refund + liability flagged, no damages false positive",
          any("환불" in x for x in tr_titles) and any("책임" in x for x in tr_titles) and not any("손해배상" in x for x in tr_titles), tr_titles)

    if do_ai:
        page.click("#termsChips .chip >> nth=1")
        page.wait_for_timeout(250)
        page.click("#termsAiBtn")
        try:
            page.wait_for_selector("#termsAiPanel .ai-body, #termsAiPanel .ai-error", timeout=75000)
            has_body = page.locator("#termsAiPanel .ai-body").count() == 1
            body_txt = read_text(page, "#termsAiPanel .ai-body") if has_body else read_text(page, "#termsAiPanel")
            check("AI deep analysis (terms) returns text", has_body and len(body_txt.strip()) >= 15, body_txt[:200])
        except PWTimeout:
            check("AI deep analysis (terms) returns text", False, "timeout")

    page.click("#termsClear")
    page.wait_for_timeout(150)
    check("terms clear resets", page.locator("#termsResult .empty").count() == 1)

    # --- LOCAL FILES
    page.click("#tab-files")
    page.wait_for_timeout(200)
    badge = read_text(page, ".local-badge")
    check("files tab shows 0-byte upload badge", "0바이트" in badge, badge)
    check("files tab initial no overflow", overflow_px(page) <= 1, overflow_px(page))
    req_mark = len(requests)
    choose_file(page, IMG_FILES)
    wait_compress_done(page, 3)
    page.wait_for_timeout(250)
    stats = page.eval_on_selector_all("#fileList .file-stats", "els => els.map(e => e.textContent)")
    subs = page.eval_on_selector_all("#fileList .file-sub", "els => els.map(e => e.textContent)")
    toolbar = read_text(page, "#fileToolbar .toolbar-info")
    check("compress: 3 images processed with before→after sizes", len(stats) == 3 and all("→" in s and "%" in s for s in stats), stats)
    check("compress: EXIF/GPS removed badge on all items", len(subs) == 3 and all("제거" in s for s in subs), subs)
    check("compress: EXIF detected on JPEG test photo", "감지" in subs[0], subs[0])
    dims_ok = page.evaluate("""() => Array.from(document.querySelectorAll('#fileList .file-sub')).every(el => {
        const m = el.textContent.match(/(\\d+)×(\\d+)/); return m && Math.max(+m[1], +m[2]) <= 1920; })""")
    check("compress: max resolution slider applied (<=1920px)", dims_ok)
    check("compress: bulk summary shows reduction", "→" in toolbar and "%" in toolbar, toolbar)
    page.screenshot(path=str(shots / "03-desktop-files.png"))

    # single download + EXIF strip verification
    with page.expect_download(timeout=15000) as dl:
        page.click("#fileList [data-act='dl'] >> nth=0")
    dl.value.save_as(str(dl_dir / "single.jpg"))
    b = (dl_dir / "single.jpg").read_bytes()
    check("single download is JPEG and much smaller", b[:2] == b"\xff\xd8" and len(b) < IMG_FILES[0].stat().st_size, len(b))
    check("single download has EXIF/GPS stripped", b"Exif\x00\x00" not in b[:131072] and b"SafeKitTestCam" not in b, "")

    # quality slider change → reprocess smaller
    page.eval_on_selector("#qualityRange", "el => { el.value = 45; el.dispatchEvent(new Event('input', {bubbles:true})); }")
    page.wait_for_timeout(500)
    wait_compress_done(page, 3)
    page.wait_for_timeout(250)
    with page.expect_download(timeout=15000) as dl2:
        page.click("#fileList [data-act='dl'] >> nth=0")
    dl2.value.save_as(str(dl_dir / "single-q45.jpg"))
    b2 = (dl_dir / "single-q45.jpg").read_bytes()
    check("quality slider re-compresses to smaller file", len(b2) < len(b), (len(b), len(b2)))

    # ZIP bulk download
    with page.expect_download(timeout=20000) as dlz:
        page.click("#zipBtn")
    dlz.value.save_as(str(dl_dir / "all.zip"))
    znames = zipfile.ZipFile(dl_dir / "all.zip").namelist()
    ok_zip = len(znames) == 3 and all(n.endswith("-safekit.jpg") for n in znames)
    with zipfile.ZipFile(dl_dir / "all.zip") as zf:
        ok_exif = all(b"Exif\x00\x00" not in zf.read(n)[:131072] for n in znames)
    check("ZIP bulk download contains 3 stripped JPEGs", ok_zip and ok_exif, znames)

    # request check: no uploads during local file work
    file_reqs = requests[req_mark:]
    non_get = [r for r in file_reqs if r[0] != "GET" and "/api/analyze" not in r[1]]
    check("files tools made zero upload requests (0 bytes sent)", len(non_get) == 0, non_get[:3])

    # --- PDF mode
    page.click(".seg-btn[data-fmode='pdf']")
    wait_pdf_list(page, 3)
    page.wait_for_timeout(200)
    names0 = page.eval_on_selector_all("#fileList .file-name", "els => els.map(e => e.textContent)")
    check("pdf mode lists 3 images in order", len(names0) == 3 and "photo-gps.jpg" in names0[0], names0)
    page.click("#fileList [data-act='down'] >> nth=0")
    page.wait_for_timeout(150)
    names1 = page.eval_on_selector_all("#fileList .file-name", "els => els.map(e => e.textContent)")
    check("pdf mode reorder (down) works", "poster.png" in names1[0], names1)
    page.click("#fileList [data-act='up'] >> nth=1")
    page.wait_for_timeout(150)
    page.click("#pdfMakeBtn")
    page.wait_for_selector("#pdfDlBtn", timeout=40000)
    page.wait_for_timeout(200)
    pdf_info = read_text(page, "#fileToolbar .toolbar-info")
    check("pdf created in browser (no server)", "PDF 완성" in pdf_info, pdf_info)
    with page.expect_download(timeout=15000) as dlp:
        page.click("#pdfDlBtn")
    dlp.value.save_as(str(dl_dir / "merged.pdf"))
    doc = pymupdf.open(str(dl_dir / "merged.pdf"))
    sizes = [(round(p.rect.width), round(p.rect.height)) for p in doc]
    pix = doc[0].get_pixmap(dpi=30)
    colors = len(set(pix.pixel(x, y) for x in range(0, pix.width, 5) for y in range(0, pix.height, 5)))
    check("merged PDF opens with 3 A4 pages", doc.page_count == 3 and all((w, h) in [(595, 842), (842, 595)] for w, h in sizes), sizes)
    check("merged PDF page has rendered image content", colors > 3, colors)
    doc.close()
    check("pdf mode no horizontal overflow", overflow_px(page) <= 1, overflow_px(page))

    # --- i18n EN / JA
    page.click("#tab-scam")
    page.click(".lang-switch button[data-lang='en']")
    page.wait_for_timeout(250)
    tabs_en = page.eval_on_selector_all(".tab", "els => els.map(e => e.textContent.trim())")
    html_lang_en = page.evaluate("() => document.documentElement.lang")
    check("EN switch: html lang + tab labels", html_lang_en == "en" and tabs_en == ["🛡️ Scam Check", "📄 Contract Check", "🔒 Local Files"], (html_lang_en, tabs_en))
    page.click("#scamChips .chip >> nth=0")
    page.wait_for_timeout(300)
    en_text = scam_reasons_text(page)
    check("EN scam analysis renders English reasons", "impersonation" in en_text.lower() or "delivery" in en_text.lower(), en_text[:160])

    page.click(".lang-switch button[data-lang='ja']")
    page.wait_for_timeout(250)
    tabs_ja = page.eval_on_selector_all(".tab", "els => els.map(e => e.textContent.trim())")
    page.click("#tab-terms")
    page.wait_for_timeout(150)
    page.click("#termsChips .chip >> nth=0")
    page.wait_for_timeout(300)
    ja_titles = page.eval_on_selector_all("#termsFindings .finding-title", "els => els.map(e => e.textContent)")
    ja_sum = page.locator("#termsSummary .summary-list li").count()
    check("JA switch: tab labels + Japanese findings", tabs_ja == ["🛡️ 詐欺判定", "📄 規約チェック", "🔒 ローカルファイル"] and ja_sum == 3 and any("給与" in x or "損害" in x for x in ja_titles), (tabs_ja, ja_titles))

    page.click(".lang-switch button[data-lang='ko']")
    page.wait_for_timeout(250)
    tabs_ko = page.eval_on_selector_all(".tab", "els => els.map(e => e.textContent.trim())")
    check("back to KO restores Korean UI", tabs_ko[0] == "🛡️ 사기 판별" and page.evaluate("() => document.documentElement.lang") == "ko", tabs_ko)

    check("desktop: zero console/page errors", len(errors) == 0, errors[:5])
    check("desktop: zero failed/4xx responses", len(bad_responses) == 0, bad_responses[:5])
    ctx.close()
    return errors, bad_responses


def mobile_flow(browser, base, shots, dl_dir):
    ctx = browser.new_context(
        viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
        locale="ko-KR", accept_downloads=True, color_scheme="light",
    )
    page = ctx.new_page()
    errors, bad_responses, requests = [], [], []
    attach_logs(page, errors, bad_responses, requests)
    page.goto(base, wait_until="load")
    page.wait_for_timeout(500)

    check("mobile 390x844: no horizontal overflow at load", overflow_px(page) <= 1, overflow_px(page))
    tab_fit = page.evaluate("""() => Array.from(document.querySelectorAll('.tab')).map(t => ({txt: t.textContent.trim(), sw: t.scrollWidth, cw: t.clientWidth}))""")
    check("mobile: all 3 tab labels fully visible (not truncated)", all(t["sw"] <= t["cw"] + 1 for t in tab_fit), tab_fit)
    head_fit = page.evaluate("() => { const el = document.querySelector('.topbar-in'); return el.scrollWidth <= el.clientWidth + 1; }")
    check("mobile: header controls fit in one row", head_fit)

    # scam
    page.tap("#scamChips .chip >> nth=0")
    page.wait_for_selector("#scamCard")
    page.wait_for_timeout(350)
    check("mobile: scam result rendered, no overflow", overflow_px(page) <= 1 and "lvl-danger" in page.eval_on_selector("#scamCard", "el => el.className"), overflow_px(page))
    page.screenshot(path=str(shots / "04-mobile-scam.png"), full_page=True)

    # terms
    page.tap("#tab-terms")
    page.wait_for_timeout(200)
    page.tap("#termsChips .chip >> nth=1")
    page.wait_for_selector("#termsSummary")
    page.wait_for_timeout(350)
    check("mobile: terms result rendered, no overflow", overflow_px(page) <= 1 and page.locator("#termsFindings .finding").count() >= 5, overflow_px(page))
    page.screenshot(path=str(shots / "05-mobile-terms.png"), full_page=True)

    # files
    page.tap("#tab-files")
    page.wait_for_timeout(200)
    check("mobile: files tab no overflow", overflow_px(page) <= 1, overflow_px(page))
    choose_file(page, IMG_FILES)
    wait_compress_done(page, 3)
    page.wait_for_timeout(300)
    check("mobile: 3 images compressed, no overflow", overflow_px(page) <= 1, overflow_px(page))
    item_fit = page.evaluate("""() => Array.from(document.querySelectorAll('#fileList .file-item')).every(el => el.getBoundingClientRect().right <= window.innerWidth + 1)""")
    check("mobile: file rows fit inside viewport", item_fit)
    page.tap(".seg-btn[data-fmode='pdf']")
    wait_pdf_list(page, 3)
    page.tap("#pdfMakeBtn")
    page.wait_for_selector("#pdfDlBtn", timeout=40000)
    page.wait_for_timeout(250)
    check("mobile: image→PDF works, no overflow", "PDF 완성" in read_text(page, "#fileToolbar .toolbar-info") and overflow_px(page) <= 1, overflow_px(page))
    page.screenshot(path=str(shots / "06-mobile-files-pdf.png"), full_page=True)

    check("mobile: zero console/page errors", len(errors) == 0, errors[:5])
    check("mobile: zero failed/4xx responses", len(bad_responses) == 0, bad_responses[:5])
    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=None)
    ap.add_argument("--shots", default=str(ROOT / "shots"))
    ap.add_argument("--downloads", default=str(HERE / "downloads"))
    ap.add_argument("--ai", action="store_true")
    args = ap.parse_args()

    shots = Path(args.shots); shots.mkdir(parents=True, exist_ok=True)
    dl_dir = Path(args.downloads); dl_dir.mkdir(parents=True, exist_ok=True)
    srv = None
    if args.base:
        base = args.base if args.base.endswith("/") else args.base + "/"
    else:
        srv, port = serve(str(ROOT / "public"))
        base = f"http://127.0.0.1:{port}/"

    for f in IMG_FILES:
        if not f.exists():
            raise SystemExit(f"missing test image {f} — run scripts/make_test_images.py first")

    print(f"Testing {base} (AI={'on' if args.ai else 'off'})")
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        desktop_flow(browser, base, shots, dl_dir, args.ai)
        mobile_flow(browser, base, shots, dl_dir)
        browser.close()
    if srv:
        srv.shutdown()

    passed = sum(1 for r in results if r["ok"])
    total = len(results)
    (shots / "results.json").write_text(json.dumps({"base": base, "passed": passed, "total": total, "results": results}, ensure_ascii=False, indent=2))
    print(f"\nSUMMARY: {passed}/{total} passed")
    if passed != total:
        print("FAILED:")
        for r in results:
            if not r["ok"]:
                print(" -", r["name"], "::", r["extra"][:300])
        raise SystemExit(1)


if __name__ == "__main__":
    main()
