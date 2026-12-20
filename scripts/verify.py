#!/usr/bin/env python3
"""SafeKit full verification with Playwright (desktop 1280x900 + mobile 390x844).

Usage (needs LD_LIBRARY_PATH=/workspace/deps/root/usr/lib/x86_64-linux-gnu:/workspace/.libs/pw/usr/lib/x86_64-linux-gnu):
  python3 scripts/verify.py                       # against local static server
  python3 scripts/verify.py --base https://yjun-safekit.pages.dev/ --ai
"""
import argparse
import base64
import functools
import http.server
import io
import json
import shutil
import socketserver
import threading
import time
import zipfile
from pathlib import Path

import pymupdf
from PIL import Image
from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
IMGS = HERE / "test-images"
IMG_FILES = [IMGS / "photo-gps.jpg", IMGS / "poster.png", IMGS / "receipt.webp"]
IMG_OCR_SMISHING = IMGS / "smishing-ko.png"
IMG_OCR_CONTRACT = IMGS / "contract-ko.png"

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


def desktop_flow(browser, base, shots, dl_dir, do_ai, acct=None):
    live = base.startswith("http") and "127.0.0.1" not in base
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

    # --- email subscribe box + sponsor inquiry dialog
    check("subscribe box visible with one-line email form",
          page.locator("#subscribeBox").is_visible() and page.locator("#subForm #subEmail").count() == 1 and page.locator("#subBtn").count() == 1)
    sub_fit = page.evaluate("() => { const el = document.querySelector('#subscribeBox'); const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= window.innerWidth + 1; }")
    check("subscribe box fits within viewport", sub_fit)
    page.fill("#subEmail", "not-an-email")
    page.click("#subBtn")
    page.wait_for_timeout(150)
    check("subscribe invalid email → inline error (no request)",
          not page.evaluate("() => document.querySelector('#subStatus').hidden") and "이메일" in read_text(page, "#subStatus"), read_text(page, "#subStatus"))

    sponsor_btn = page.locator("#sponsorAskBtn")
    check("sponsor inquiry button rendered in sponsor slot",
          sponsor_btn.count() == 1 and "스폰서" in (sponsor_btn.text_content() or ""))
    sponsor_btn.click()
    page.wait_for_timeout(180)
    sp_fields = page.evaluate("""() => ({
        open: !!document.querySelector('#sponsorDialog').open,
        company: document.querySelectorAll('#sponsorCompany').length,
        email: document.querySelectorAll('#sponsorEmail').length,
        areas: document.querySelectorAll('#sponsorArea option').length,
        message: document.querySelectorAll('#sponsorMessage').length,
        mailto: (document.querySelector('#sponsorMailto') || {}).href || ''
    })""")
    check("sponsor dialog: 4 fields (company/email/area/message) + mailto fallback",
          sp_fields["open"] and sp_fields["company"] == 1 and sp_fields["email"] == 1 and sp_fields["areas"] == 3 and sp_fields["message"] == 1 and "yjunclaude@gmail.com" in sp_fields["mailto"], sp_fields)
    page.screenshot(path=str(shots / "18-desktop-sponsor-dialog.png"))
    page.click("#sponsorSubmit")
    page.wait_for_timeout(150)
    check("sponsor empty company → inline validation error", page.locator("#sponsorError").is_visible())
    if live and acct:
        page.fill("#sponsorCompany", "SafeKit Verify Co")
        page.fill("#sponsorEmail", acct["email"])
        page.select_option("#sponsorArea", "slot")
        page.fill("#sponsorMessage", "Live verification test inquiry (safe to ignore)")
        page.click("#sponsorSubmit")
        page.wait_for_function("() => !document.querySelector('#sponsorSubmit').disabled && (!document.querySelector('#sponsorStatus').hidden || !document.querySelector('#sponsorError').hidden)", timeout=20000)
        sp_ok = page.evaluate("() => !document.querySelector('#sponsorStatus').hidden && document.querySelector('#sponsorStatus').classList.contains('ok')")
        check("sponsor inquiry POST /api/sponsor-inquiry succeeds live", sp_ok, read_text(page, "#sponsorStatus") + " | " + read_text(page, "#sponsorError"))
    page.click("#sponsorClose")
    page.wait_for_timeout(150)
    check("sponsor dialog closes", page.evaluate("() => !document.querySelector('#sponsorDialog').open"))

    page.click("#plusBtn")
    page.wait_for_timeout(150)
    page.click("#plusSponsorBtn")
    page.wait_for_timeout(150)
    check("PLUS dialog sponsor button opens sponsor dialog",
          page.evaluate("() => !!document.querySelector('#sponsorDialog').open && !document.querySelector('#plusDialog').open"))
    page.click("#sponsorClose")
    page.wait_for_timeout(120)

    if live and acct:
        page.fill("#subEmail", acct["email"])
        page.click("#subBtn")
        page.wait_for_function("() => !document.querySelector('#subBtn').disabled && !document.querySelector('#subStatus').hidden", timeout=20000)
        sub_ok = page.evaluate("() => document.querySelector('#subStatus').classList.contains('ok') && document.querySelector('#subStatus').textContent.length > 5")
        check("subscribe POST /api/subscribe succeeds live", sub_ok, read_text(page, "#subStatus"))
        page.wait_for_timeout(350)
        page.click("#subBtn")
        page.wait_for_function("() => !document.querySelector('#subBtn').disabled && !document.querySelector('#subStatus').hidden", timeout=20000)
        dup_txt = read_text(page, "#subStatus")
        check("subscribe duplicate → already-subscribed message", "이미 구독" in dup_txt, dup_txt)
        page.screenshot(path=str(shots / "19-desktop-subscribe.png"))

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
    check("subscribe box hidden on local files tab", page.evaluate("() => document.querySelector('#subscribeBox').hidden"))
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
    m_sub_fit = page.evaluate("() => { const el = document.querySelector('#subscribeBox'); const r = el.getBoundingClientRect(); return !!el && r.left >= -1 && r.right <= window.innerWidth + 1; }")
    check("mobile: subscribe box fits viewport, no overflow", m_sub_fit and overflow_px(page) <= 1, overflow_px(page))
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



def _dispatch_install_prompt(page):
    page.evaluate("""() => {
      window.__prompted = window.__prompted || 0;
      const ev = new Event('beforeinstallprompt');
      ev.prompt = () => { window.__prompted++; };
      ev.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(ev);
    }""")


def ocr_pwa_auth_desktop(browser, base, shots, acct):
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR", color_scheme="light")
    page = ctx.new_page()
    errors, bad_responses, requests = [], [], []
    attach_logs(page, errors, bad_responses, requests)
    page.goto(base, wait_until="load")
    page.wait_for_timeout(500)

    # ---- PWA install banner (Chromium beforeinstallprompt)
    _dispatch_install_prompt(page)
    page.wait_for_timeout(180)
    bar_visible = page.evaluate("() => !document.querySelector('#pwaBar').hidden")
    bar_mode = page.evaluate("() => document.querySelector('#pwaBar').getAttribute('data-mode')")
    btn_txt = read_text(page, "#pwaInstallBtn")
    check("desktop PWA: beforeinstallprompt → 📲 앱으로 설치 banner", bar_visible and bar_mode == "install" and page.locator("#pwaInstallBtn").is_visible() and "앱으로 설치" in btn_txt, (bar_visible, bar_mode, btn_txt))
    page.screenshot(path=str(shots / "11-desktop-pwa-install.png"))
    page.click("#pwaInstallBtn")
    page.wait_for_timeout(250)
    prompted = page.evaluate("() => window.__prompted")
    bar_hidden = page.evaluate("() => document.querySelector('#pwaBar').hidden")
    check("desktop PWA: install button triggers prompt & hides banner", prompted == 1 and bar_hidden, (prompted, bar_hidden))
    _dispatch_install_prompt(page)
    page.wait_for_timeout(150)
    page.click("#pwaCloseBtn")
    page.wait_for_timeout(150)
    closed = page.evaluate("() => localStorage.getItem('safekit_pwa_dismissed') === '1' && document.querySelector('#pwaBar').hidden")
    _dispatch_install_prompt(page)
    page.wait_for_timeout(150)
    stays_hidden = page.evaluate("() => document.querySelector('#pwaBar').hidden")
    check("desktop PWA: close remembers dismissal in localStorage", closed and stays_hidden, (closed, stays_hidden))

    # ---- OCR: scam photo upload → /api/ocr → auto-fill → gauge
    ocr_posts = []

    def on_req(r):
        if r.url.endswith("/api/ocr") and r.method == "POST":
            try:
                ocr_posts.append(r.post_data_json)
            except Exception:
                pass

    page.on("request", on_req)
    page.set_input_files("#scamOcrFile", str(IMG_OCR_SMISHING))
    page.wait_for_function(
        "() => { const v = document.querySelector('#scamInput').value; return /CJ/.test(v) && /cjlogis/i.test(v); }",
        timeout=90000,
    )
    page.wait_for_selector("#scamCard", timeout=10000)
    page.wait_for_timeout(350)
    text_val = page.input_value("#scamInput")
    score = eval_score(page)
    lvl = page.eval_on_selector("#scamCard", "el => el.className")
    panel_state = page.get_attribute("#scamOcrPanel", "data-state")
    panel_visible = page.locator("#scamOcrPanel").is_visible()
    thumb_ok = page.evaluate("() => { const t = document.querySelector('#scamOcrThumb'); return !!(t && t.naturalWidth > 0 && t.naturalWidth <= 1280); }")
    check("OCR scam: smishing image → text auto-filled from /api/ocr", "CJ대한통운" in text_val and "cjlogis-top.xyz" in text_val and "배송" in text_val, text_val[:200])
    check("OCR scam: auto-runs local engine → danger gauge", "lvl-danger" in lvl and score >= 50, (lvl, score))
    check("OCR scam: preview thumbnail + done status shown", panel_visible and panel_state == "done" and thumb_ok, (panel_visible, panel_state, thumb_ok))
    resized_ok = False
    sent_w = 0
    if ocr_posts and isinstance(ocr_posts[0], dict):
        img_data = ocr_posts[0].get("image", "")
        if img_data.startswith("data:image/jpeg;base64,"):
            raw = base64.b64decode(img_data.split(",", 1)[1])
            im = Image.open(io.BytesIO(raw))
            sent_w = im.width
            resized_ok = im.width == 1280 and im.format == "JPEG"
    check("OCR upload: resized via canvas to JPEG 1280px before sending", resized_ok and len(ocr_posts) == 1, (sent_w, len(ocr_posts)))
    check("OCR scam: no horizontal overflow", overflow_px(page) <= 1, overflow_px(page))
    page.screenshot(path=str(shots / "08-desktop-ocr-scam.png"), full_page=True)

    # ---- OCR rate-limit friendly inline message (mocked upstream_limited)
    def rate_handler(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": False, "error": "upstream_limited"}))

    page.route("**/api/ocr", rate_handler)
    page.click("#scamClear")
    page.wait_for_timeout(150)
    page.set_input_files("#scamOcrFile", str(IMG_OCR_SMISHING))
    page.wait_for_function("() => document.querySelector('#scamOcrPanel').getAttribute('data-state') === 'error'", timeout=20000)
    rate_txt = read_text(page, "#scamOcrStatus")
    check("OCR limit: 429/limit → friendly inline hint", "무료 AI 인식 한도" in rate_txt and "0.01초" in rate_txt, rate_txt[:200])
    page.screenshot(path=str(shots / "12-desktop-ocr-limit.png"))
    page.unroute("**/api/ocr", rate_handler)
    page.click("#scamClear")
    page.wait_for_timeout(150)

    # ---- OCR: terms contract photo upload
    page.click("#tab-terms")
    page.wait_for_timeout(200)
    page.set_input_files("#termsOcrFile", str(IMG_OCR_CONTRACT))
    page.wait_for_function(
        "() => { const v = document.querySelector('#termsInput').value; return /자동결제|자동으로/.test(v) && /환불/.test(v); }",
        timeout=90000,
    )
    page.wait_for_selector("#termsSummary", timeout=10000)
    page.wait_for_timeout(350)
    t_val = page.input_value("#termsInput")
    n_find = page.locator("#termsFindings .finding").count()
    n_sum = page.locator("#termsSummary .summary-list li").count()
    check("OCR terms: contract image → text auto-filled + toxic findings", ("환불" in t_val) and n_find >= 3 and n_sum == 3, (t_val[:140], n_find, n_sum))
    check("OCR terms: panel done + no overflow", page.get_attribute("#termsOcrPanel", "data-state") == "done" and overflow_px(page) <= 1, overflow_px(page))
    page.screenshot(path=str(shots / "09-desktop-ocr-terms.png"), full_page=True)
    page.click("#termsClear")
    page.wait_for_timeout(150)

    # ---- Auth: signup → header → sync history → settings → reload → logout
    page.click("#authBtn")
    page.wait_for_timeout(200)
    check("auth: header 로그인 button opens dialog", page.evaluate("() => document.querySelector('#authDialog').open"))
    page.click("#authTabSignup")
    page.wait_for_timeout(120)
    page.fill("#authEmail", acct["email"])
    page.fill("#authPassword", acct["password"])
    page.fill("#authPassword2", acct["password"])
    page.click("#authSubmit")
    page.wait_for_selector("#authLogoutBtnTop", timeout=30000)
    page.wait_for_timeout(700)
    header_email = read_text(page, ".auth-email")
    check("auth signup: header shows email + avatar + logout", header_email == acct["email"] and page.locator("#authLogoutBtnTop").is_visible() and page.locator("#accountChip .avatar").count() == 1, header_email)
    sync_txt = read_text(page, "#accountSync")
    check("auth signup: account view + cloud sync label", page.locator("#authSignedIn").is_visible() and read_text(page, "#accountEmail") == acct["email"] and "동기화" in sync_txt, sync_txt)
    page.screenshot(path=str(shots / "10-desktop-auth.png"))
    page.click("#authClose")
    page.wait_for_timeout(150)

    page.click("#tab-scam")
    page.wait_for_timeout(150)
    page.click("#scamChips .chip >> nth=0")
    page.wait_for_timeout(300)
    page.click("#tab-terms")
    page.wait_for_timeout(150)
    page.click("#termsChips .chip >> nth=1")
    page.wait_for_timeout(1400)
    me = page.evaluate("""async () => { const r = await fetch('/api/auth/me', { headers: { Authorization: 'Bearer ' + localStorage.getItem('safekit_token') } }); return r.json(); }""")
    hist = me.get("history", []) if isinstance(me, dict) else []
    ok_hist = bool(me.get("ok")) and len(hist) >= 2 and hist[0].get("type") in ("scam", "terms") and len(hist[0].get("snippet", "")) <= 140 and all(("text" not in h and "image" not in h) for h in hist)
    check("sync: recent history saved (≤20, text-summary metadata only)", ok_hist, [(h.get("type"), h.get("snippet", "")[:24]) for h in hist[:3]])

    page.click("#themeBtn")
    page.wait_for_timeout(150)
    page.click(".lang-switch button[data-lang='en']")
    page.wait_for_timeout(1000)
    page.reload(wait_until="load")
    page.wait_for_timeout(1100)
    page.wait_for_selector("#authLogoutBtnTop", timeout=15000)
    page.wait_for_timeout(400)
    persisted = page.evaluate("() => ({ theme: document.documentElement.getAttribute('data-theme'), lang: document.documentElement.lang, email: (document.querySelector('.auth-email') || {}).textContent || '' })")
    check("auth: session persists after reload + cloud theme/lang restored", persisted["email"] == acct["email"] and persisted["theme"] == "dark" and persisted["lang"] == "en", persisted)
    page.click("#accountChip")
    page.wait_for_timeout(250)
    hist_count = page.locator("#historyList .history-item").count()
    check("sync: history list restored after reload in account dialog", hist_count >= 2, hist_count)
    page.screenshot(path=str(shots / "13-desktop-auth-reload.png"))
    page.click("#authLogoutBtn")
    page.wait_for_timeout(450)
    logged_out = page.locator("#authBtn").count() == 1 and not page.evaluate("() => localStorage.getItem('safekit_token')")
    check("auth: logout returns header to 로그인 and clears token", logged_out)
    page.click(".lang-switch button[data-lang='ko']")
    page.wait_for_timeout(250)
    page.click("#themeBtn")
    page.wait_for_timeout(150)

    check("desktop extras: zero console/page errors", len(errors) == 0, errors[:5])
    check("desktop extras: zero failed/4xx responses", len(bad_responses) == 0, bad_responses[:5])
    ctx.close()


def mobile_extras(browser, base, shots, acct):
    iphone_ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"

    # ---- iPhone Safari: 1-line Add-to-Home-Screen banner + dismissal persisted
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="ko-KR", user_agent=iphone_ua, color_scheme="light")
    page = ctx.new_page()
    errors, bad_responses, requests = [], [], []
    attach_logs(page, errors, bad_responses, requests)
    page.goto(base, wait_until="load")
    page.wait_for_timeout(500)
    ios_visible = page.evaluate("() => !document.querySelector('#pwaBar').hidden && document.querySelector('#pwaBar').getAttribute('data-mode') === 'ios'")
    ios_txt = read_text(page, ".pwa-ios") if ios_visible else ""
    btn_hidden = not page.locator("#pwaInstallBtn").is_visible()
    check("iPhone Safari: '공유(↑) → 홈 화면에 추가' 1-line banner", ios_visible and "공유(↑)" in ios_txt and "홈 화면에 추가" in ios_txt and btn_hidden, (ios_visible, ios_txt))
    check("iPhone Safari: no overflow with PWA banner", overflow_px(page) <= 1, overflow_px(page))
    page.screenshot(path=str(shots / "14-mobile-pwa-ios.png"))
    page.tap("#pwaCloseBtn")
    page.wait_for_timeout(150)
    closed = page.evaluate("() => document.querySelector('#pwaBar').hidden && localStorage.getItem('safekit_pwa_dismissed') === '1'")
    page.reload(wait_until="load")
    page.wait_for_timeout(450)
    still = page.evaluate("() => document.querySelector('#pwaBar').hidden")
    check("iPhone Safari: PWA close remembered after reload", closed and still, (closed, still))
    check("iPhone extras: zero console errors", len(errors) == 0, errors[:5])
    ctx.close()

    # ---- Standalone mode: banner hidden
    ctx2 = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="ko-KR", user_agent=iphone_ua, color_scheme="light")
    ctx2.add_init_script("""Object.defineProperty(navigator, 'standalone', { get: () => true });
      const _mm = window.matchMedia.bind(window);
      window.matchMedia = (q) => (String(q).indexOf('display-mode: standalone') >= 0) ? { matches: true, media: q, addEventListener(){}, removeEventListener(){} } : _mm(q);""")
    pg2 = ctx2.new_page()
    pg2.goto(base, wait_until="load")
    pg2.wait_for_timeout(450)
    check("PWA banner hidden when running standalone", pg2.evaluate("() => document.querySelector('#pwaBar').hidden"))
    ctx2.close()

    # ---- Mobile Chrome (Android-like): install banner + logged-in header + mobile OCR
    ctx3 = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="ko-KR", color_scheme="light")
    page = ctx3.new_page()
    errors, bad_responses, requests = [], [], []
    attach_logs(page, errors, bad_responses, requests)
    page.goto(base, wait_until="load")
    page.wait_for_timeout(450)
    _dispatch_install_prompt(page)
    page.wait_for_timeout(180)
    btn_txt = read_text(page, "#pwaInstallBtn")
    m_visible = page.evaluate("() => !document.querySelector('#pwaBar').hidden && document.querySelector('#pwaBar').getAttribute('data-mode') === 'install'")
    check("mobile Chrome: 📲 앱으로 설치 banner + button", m_visible and page.locator("#pwaInstallBtn").is_visible() and "앱으로 설치" in btn_txt, (m_visible, btn_txt))
    page.screenshot(path=str(shots / "15-mobile-pwa-install.png"))
    page.tap("#pwaCloseBtn")
    page.wait_for_timeout(150)

    page.tap("#authBtn")
    page.wait_for_timeout(200)
    page.fill("#authEmail", acct["email"])
    page.fill("#authPassword", acct["password"])
    page.tap("#authSubmit")
    page.wait_for_selector("#authLogoutBtnTop", timeout=30000)
    page.wait_for_timeout(600)
    head_fit = page.evaluate("() => { const el = document.querySelector('.topbar-in'); return el.scrollWidth <= el.clientWidth + 1; }")
    check("mobile logged-in: avatar + logout in header, fits, no overflow", head_fit and page.locator("#accountChip .avatar").count() == 1 and page.locator("#authLogoutBtnTop").is_visible() and overflow_px(page) <= 1, (head_fit, overflow_px(page)))
    page.screenshot(path=str(shots / "16-mobile-loggedin.png"))
    page.tap("#authClose")
    page.wait_for_timeout(200)
    page.tap("#authLogoutBtnTop")
    page.wait_for_timeout(400)

    page.set_input_files("#scamOcrFile", str(IMG_OCR_SMISHING))
    page.wait_for_function("() => /CJ/.test(document.querySelector('#scamInput').value) && /cjlogis/i.test(document.querySelector('#scamInput').value)", timeout=90000)
    page.wait_for_selector("#scamCard", timeout=10000)
    page.wait_for_timeout(350)
    check("mobile OCR: photo upload → auto-fill → danger gauge, no overflow", "lvl-danger" in page.eval_on_selector("#scamCard", "el => el.className") and overflow_px(page) <= 1, overflow_px(page))
    page.screenshot(path=str(shots / "17-mobile-ocr-scam.png"), full_page=True)
    check("mobile extras: zero console errors", len(errors) == 0, errors[:5])
    check("mobile extras: zero failed/4xx responses", len(bad_responses) == 0, bad_responses[:5])
    ctx3.close()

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

    for f in IMG_FILES + [IMG_OCR_SMISHING, IMG_OCR_CONTRACT]:
        if not f.exists():
            raise SystemExit(f"missing test image {f} — run scripts/make_test_images.py first")

    acct = {"email": f"safekit-verify-{int(time.time())}@example.com", "password": "SafeKit1234!"}
    print(f"Testing {base} (AI={'on' if args.ai else 'off'}) account={acct['email']}")
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        desktop_flow(browser, base, shots, dl_dir, args.ai, acct)
        if args.base:
            ocr_pwa_auth_desktop(browser, base, shots, acct)
        mobile_flow(browser, base, shots, dl_dir)
        if args.base:
            mobile_extras(browser, base, shots, acct)
        browser.close()
    if srv:
        srv.shutdown()

    passed = sum(1 for r in results if r["ok"])
    total = len(results)
    (shots / "results.json").write_text(json.dumps({"base": base, "passed": passed, "total": total, "test_account": acct["email"], "results": results}, ensure_ascii=False, indent=2))
    print(f"\nSUMMARY: {passed}/{total} passed")
    if passed != total:
        print("FAILED:")
        for r in results:
            if not r["ok"]:
                print(" -", r["name"], "::", r["extra"][:300])
        raise SystemExit(1)


if __name__ == "__main__":
    main()
