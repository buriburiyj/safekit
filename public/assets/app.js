/* SafeKit UI controller — tabs, i18n, theme, results, local files, AI request, sponsor slot */
(function () {
  var I18N = window.SAFEKIT_I18N;
  var R = window.SAFEKIT_RULES;
  var A = window.SAFEKIT_ANALYZE;
  var F = window.SAFEKIT_FILES;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  var state = {
    lang: "ko",
    theme: "light",
    tab: "scam",
    plusPreview: false,
    notify: { enabled: false, email: "" },
    pwa: { deferred: null },
    scam: { result: null, ai: null, aiState: "idle", aiReq: 0, timer: null, ocr: { state: "idle", thumb: "", msgKey: "", msgMap: null, req: 0 } },
    terms: { result: null, ai: null, aiState: "idle", aiReq: 0, timer: null, ocr: { state: "idle", thumb: "", msgKey: "", msgMap: null, req: 0 } },
    auth: { token: null, user: null, syncState: "off", syncTimer: null, history: [], authTab: "login" },
    vip: { active: false, label: "" },
    files: {
      mode: "compress", items: [], quality: 0.8, maxDim: 1920, seq: 0,
      procSeq: 0, zipping: false, pdfBusy: false, pdfResult: null, pdfError: null
    }
  };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  /* ---------------------------------------------------------- guest trial gate (무료 체험 2회 → 로그인) */
  var GUEST_KEY = "safekit_guest_v1";
  var GUEST_MAX = 2;
  var guestCounted = { scam: "", terms: "" };
  function isAuthed() { return !!(state.auth && (state.auth.user || state.auth.token)); }
  /* ---------- VIP pass (ad-free, promo-free, bypasses the guest trial gate) ---------- */
  function isVipActive() { return !!(state.vip && state.vip.active); }
  function vipMsgKey(code) {
    return {
      invalid: "vip.invalid",
      used: "vip.used",
      expired: "vip.expired",
      revoked: "vip.revoked"
    }[code] || "vip.invalid";
  }
  var vipNoticeCode = "";
  function applyVipUi() {
    var serverOn = document.documentElement.classList.contains("vip-clean");
    var on = isVipActive() || serverOn;
    if (on) document.documentElement.classList.add("vip-clean");
    var chip = $("#vipChip");
    if (chip) {
      chip.hidden = !on;
      if (on) chip.title = t("vip.chip_title").replace("{label}", state.vip.label || "VIP");
    }
    var nb = $("#vipNotice");
    if (nb) {
      if (vipNoticeCode) {
        nb.textContent = t(vipMsgKey(vipNoticeCode));
        nb.hidden = false;
      } else if (!on) {
        nb.hidden = true;
      }
    }
    if (on) {
      ["sponsorDialog", "plusBtn"].forEach(function (id) {
        var n = $("#" + id);
        if (n) n.hidden = true;
      });
    }
    updateGateUI();
  }
  function initVip() {
    try {
      var params = new URLSearchParams(window.location.search);
      var code = params.get("vip_msg");
      if (code) {
        vipNoticeCode = code;
        params.delete("vip_msg");
        var qs = params.toString();
        window.history.replaceState(window.history.state, "", window.location.pathname + (qs ? "?" + qs : "") + window.location.hash);
      }
    } catch (_) {}
    fetch("/api/vip/status", { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.vip) state.vip = { active: true, label: d.label || "VIP" };
        else if (document.documentElement.classList.contains("vip-clean")) state.vip = { active: true, label: "VIP" };
        else state.vip = { active: false, label: "" };
        applyVipUi();
      })
      .catch(function () { applyVipUi(); });
  }
  function guestUsed() {
    var n = parseInt(lsGet(GUEST_KEY) || "0", 10);
    return isFinite(n) && n > 0 ? n : 0;
  }
  function guestLeft() { return Math.max(0, GUEST_MAX - guestUsed()); }
  function bumpGuest() { var n = guestUsed() + 1; lsSet(GUEST_KEY, String(n)); return n; }
  function updateGateUI() {
    var el = $("#guestBadge");
    if (!el) return;
    if (isAuthed() || isVipActive()) { el.hidden = true; return; }
    var left = guestLeft();
    el.hidden = false;
    el.classList.toggle("is-done", left <= 0);
    el.textContent = left > 0 ? fmt(t("gate.left"), { n: left }) : t("gate.done");
  }
  function openAuthGate() {
    openAuthDialog("signup");
    var msg = $("#authGateMsg");
    if (msg) { msg.textContent = t("gate.login_msg"); msg.hidden = false; }
  }
  function guestCanAnalyze(kind, text, explicit) {
    if (isAuthed() || isVipActive()) return true;
    if (!explicit) return false; // 게스트는 버튼 실행만 체험 (입력 중 자동 미리보기는 로그인 후)
    var key = String(text || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!key) return false;
    if (guestCounted[kind] === key) return true;
    if (guestLeft() > 0) { bumpGuest(); guestCounted[kind] = key; updateGateUI(); return true; }
    openAuthGate();
    return false;
  }

  function t(key) {
    var d = I18N[state.lang] || I18N.ko;
    if (d[key] !== undefined) return d[key];
    if (I18N.ko[key] !== undefined) return I18N.ko[key];
    return key;
  }
  function loc(obj) {
    if (!obj) return "";
    return obj[state.lang] || obj.ko || "";
  }
  function fmt(str, map) {
    return String(str).replace(/\{(\w+)\}/g, function (m, k) { return map[k] !== undefined ? map[k] : m; });
  }

  /* ---------------------------------------------------------- toast */
  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.top = "-1000px"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  /* ---------------------------------------------------------- i18n / theme */
  function setMeta(selector, attr, value) {
    var el = document.head.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  }

  function applyI18n() {
    try { localStorage.setItem("safekit_lang", state.lang); } catch (e) {}
    document.documentElement.lang = t("html.lang");
    document.title = t("doc.title");
    setMeta('meta[name="description"]', "content", t("doc.desc"));
    setMeta('meta[property="og:title"]', "content", t("doc.title"));
    setMeta('meta[property="og:description"]', "content", t("doc.desc"));
    setMeta('meta[name="twitter:title"]', "content", t("doc.title"));
    setMeta('meta[name="twitter:description"]', "content", t("doc.desc"));
    setMeta('meta[property="og:locale"]', "content", state.lang === "ko" ? "ko_KR" : (state.lang === "ja" ? "ja_JP" : "en_US"));

    $$("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
    $$("[data-i18n-placeholder]").forEach(function (el) { el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder"))); });
    $$("[data-i18n-aria]").forEach(function (el) { el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria"))); });
    $$("[data-i18n-title]").forEach(function (el) { el.setAttribute("title", t(el.getAttribute("data-i18n-title"))); });
    $$("[data-i18n-alt]").forEach(function (el) { el.setAttribute("alt", t(el.getAttribute("data-i18n-alt"))); });
    $$(".lang-switch button").forEach(function (b) { b.classList.toggle("is-active", b.getAttribute("data-lang") === state.lang); });

    renderChips();
    renderSponsor();
    renderScam();
    renderTerms();
    renderOcr("scam");
    renderOcr("terms");
    renderFiles();
    renderAuthHeader();
    updateAuthDialogView();
    renderHistory();
  }

  function setTheme(th) {
    state.theme = th === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    try { localStorage.setItem("safekit_theme", state.theme); } catch (e) {}
    if (state.auth.user) scheduleSync();
  }

  /* ---------------------------------------------------------- tabs */
  function setTab(name, skipHash) {
    if (["scam", "terms", "files"].indexOf(name) === -1) name = "scam";
    state.tab = name;
    $$(".tab").forEach(function (b) {
      var on = b.getAttribute("data-tab") === name;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    $$(".panel").forEach(function (p) {
      var on = p.id === "panel-" + name;
      p.classList.toggle("is-active", on);
      p.hidden = !on;
    });
    var subBox = $("#subscribeBox");
    if (subBox) subBox.hidden = name === "files";
    if (!skipHash && history.replaceState) {
      try { history.replaceState(null, "", "#" + name); } catch (e) {}
    }
  }

  /* ---------------------------------------------------------- chips (samples) */
  function renderChips() {
    var scamBox = $("#scamChips");
    if (scamBox) {
      $$(".chip", scamBox).forEach(function (c) { c.remove(); });
      (R.SCAM_SAMPLES[state.lang] || R.SCAM_SAMPLES.ko).forEach(function (s) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "chip"; b.textContent = t(s.key);
        b.addEventListener("click", function () {
          $("#scamInput").value = s.text;
          runScam(true);
        });
        scamBox.appendChild(b);
      });
    }
    var termsBox = $("#termsChips");
    if (termsBox) {
      $$(".chip", termsBox).forEach(function (c) { c.remove(); });
      (R.TERMS_SAMPLES[state.lang] || R.TERMS_SAMPLES.ko).forEach(function (s) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "chip"; b.textContent = t(s.key);
        b.addEventListener("click", function () {
          $("#termsInput").value = s.text;
          runTerms(true);
        });
        termsBox.appendChild(b);
      });
    }
  }

  /* ---------------------------------------------------------- sponsor / PLUS */
  function renderSponsor() {
    var slot = $("#sponsorSlot");
    if (!slot || isVipActive()) return;
    var list = R.SPONSORS || [];
    var html = list.map(function (sp) {
      return '<a class="sponsor-card" href="' + esc(sp.url) + '" target="_blank" rel="noopener sponsored">' +
        '<div class="sponsor-main">' +
        '<div class="sponsor-label">' + esc(t("sponsor.label")) + '<span class="sponsor-badge">' + esc(t("sponsor.house")) + "</span></div>" +
        '<div class="sponsor-title">' + esc(loc(sp.title)) + "</div>" +
        '<div class="sponsor-desc">' + esc(loc(sp.desc)) + "</div>" +
        "</div>" +
        '<span class="sponsor-cta">' + esc(loc(sp.cta)) + " →</span></a>";
    }).join("");
    html += '<div class="sponsor-ask-row"><button type="button" class="sponsor-ask" id="sponsorAskBtn">' + esc(t("sponsor.ask")) + "</button></div>";
    slot.innerHTML = html;
    var ask = $("#sponsorAskBtn");
    if (ask) ask.addEventListener("click", openSponsorDialog);
  }

  /* ---------------------------------------------------------- email subscribe */
  function setSubStatus(cls, key) {
    var el = $("#subStatus");
    if (!el) return;
    if (!key) { el.hidden = true; el.textContent = ""; el.className = "sub-status"; return; }
    el.hidden = false;
    el.className = "sub-status" + (cls ? " " + cls : "");
    el.textContent = t(key);
  }

  function submitSubscribe() {
    var input = $("#subEmail"), btn = $("#subBtn");
    if (!input || !btn) return;
    var email = String(input.value || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { setSubStatus("err", "sub.err_email"); input.focus(); return; }
    btn.disabled = true;
    btn.textContent = t("sub.working");
    setSubStatus("", "");
    fetch("/api/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, lang: state.lang })
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "bad_response" }; });
    }).then(function (data) {
      btn.disabled = false;
      btn.textContent = t("sub.btn");
      if (data && data.ok) {
        lsSet("safekit_sub_email", email);
        input.value = email;
        setSubStatus("ok", data.duplicate ? "sub.dup" : "sub.ok");
      } else if (data && data.error === "invalid_email") {
        setSubStatus("err", "sub.err_email");
      } else {
        setSubStatus("err", "sub.err_net");
      }
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = t("sub.btn");
      setSubStatus("err", "sub.err_net");
    });
  }

  /* ---------------------------------------------------------- sponsor inquiry */
  function openSponsorDialog() {
    var dlg = $("#sponsorDialog");
    if (!dlg) return;
    var err = $("#sponsorError"); if (err) { err.hidden = true; err.textContent = ""; }
    var st = $("#sponsorStatus"); if (st) { st.hidden = true; st.textContent = ""; st.className = "sub-status ok"; }
    var em = $("#sponsorEmail");
    if (em && !em.value && state.auth.user && state.auth.user.email) em.value = state.auth.user.email;
    var ml = $("#sponsorMailto");
    if (ml) ml.setAttribute("href", "mailto:yjunclaude@gmail.com?subject=" + encodeURIComponent("SafeKit sponsor inquiry"));
    if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
    var co = $("#sponsorCompany"); if (co) co.focus();
  }

  function closeSponsorDialog() {
    var dlg = $("#sponsorDialog");
    if (!dlg) return;
    if (dlg.close) dlg.close(); else dlg.removeAttribute("open");
  }

  function showSponsorError(key) {
    var err = $("#sponsorError");
    if (!err) return;
    err.textContent = t(key || "sponsor.err_net");
    err.hidden = false;
  }

  function submitSponsorInquiry() {
    var companyEl = $("#sponsorCompany"), emailEl = $("#sponsorEmail"), areaEl = $("#sponsorArea"), msgEl = $("#sponsorMessage");
    var btn = $("#sponsorSubmit");
    if (!companyEl || !emailEl || !msgEl || !btn) return;
    var company = String(companyEl.value || "").trim();
    var email = String(emailEl.value || "").trim().toLowerCase();
    var area = areaEl ? areaEl.value : "other";
    var message = String(msgEl.value || "").trim();
    var err = $("#sponsorError"); if (err) { err.hidden = true; err.textContent = ""; }
    var st = $("#sponsorStatus"); if (st) st.hidden = true;
    if (!company) { showSponsorError("sponsor.err_company"); companyEl.focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { showSponsorError("sponsor.err_email"); emailEl.focus(); return; }
    if (message.length < 2) { showSponsorError("sponsor.err_message"); msgEl.focus(); return; }
    btn.disabled = true;
    btn.textContent = t("sponsor.working");
    fetch("/api/sponsor-inquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company: company, email: email, area: area, message: message, lang: state.lang })
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "bad_response" }; });
    }).then(function (data) {
      btn.disabled = false;
      btn.textContent = t("sponsor.send");
      if (data && data.ok) {
        companyEl.value = "";
        msgEl.value = "";
        if (st) { st.hidden = false; st.className = "sub-status ok"; st.textContent = t("sponsor.ok"); }
      } else if (data && data.error === "invalid_email") showSponsorError("sponsor.err_email");
      else if (data && data.error === "invalid_company") showSponsorError("sponsor.err_company");
      else if (data && data.error === "invalid_message") showSponsorError("sponsor.err_message");
      else showSponsorError("sponsor.err_net");
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = t("sponsor.send");
      showSponsorError("sponsor.err_net");
    });
  }

  /* ---------------------------------------------------------- SCAM tab */
  var GAUGE_LEN = 2 * Math.PI * 44;

  function emptyCard(titleKey, descKey, kind) {
    var icon = kind === "terms"
      ? '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>'
      : '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M12 9v5M12 17h.01"/></svg>';
    return '<div class="result-card empty">' + icon +
      '<div class="empty-title">' + esc(t(titleKey)) + "</div>" +
      '<div class="empty-desc">' + esc(t(descKey)) + "</div></div>";
  }

  function aiBoxHtml(kind) {
    var st = state[kind];
    if (st.aiState === "loading") {
      return '<div class="ai-panel" id="' + kind + 'AiPanel"><div class="ai-head"><span class="spinner"></span>' + esc(t(kind + ".ai.loading")) + "</div></div>";
    }
    if (st.aiState === "done" && st.ai) {
      return '<div class="ai-panel" id="' + kind + 'AiPanel"><div class="ai-head">' + esc(t(kind + ".ai.title")) + '</div><div class="ai-body">' + esc(st.ai) + "</div></div>";
    }
    if (st.aiState === "error") {
      return '<div class="ai-panel" id="' + kind + 'AiPanel"><div class="ai-head">' + esc(t(kind + ".ai.title")) + '</div><p class="ai-error">' + esc(t(kind + ".ai.error")) + "</p></div>";
    }
    return "";
  }

  function renderScam() {
    var box = $("#scamResult");
    if (!box) return;
    var res = state.scam.result;
    if (!res) { box.innerHTML = emptyCard("scam.empty_title", "scam.empty_desc", "scam"); return; }
    var offset = GAUGE_LEN * (1 - Math.max(0, Math.min(100, res.score)) / 100);
    var html = '<div class="result-card lvl-' + res.level + '" id="scamCard">';
    html += '<div class="score-row">';
    html += '<div class="gauge" role="img" aria-label="' + esc(t("scam.score_label")) + " " + res.score + '">' +
      '<svg viewBox="0 0 112 112" aria-hidden="true"><circle class="gauge-track" cx="56" cy="56" r="44"/>' +
      '<circle class="gauge-bar" cx="56" cy="56" r="44" stroke-dasharray="' + GAUGE_LEN.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '"/></svg>' +
      '<div class="gauge-num"><strong>' + res.score + "</strong><span>" + esc(t("scam.score_unit") || "/100") + "</span></div></div>";
    html += '<div class="score-info"><span class="level-badge">' + esc(t("scam.level." + res.level)) + "</span>" +
      '<p class="verdict-desc" style="margin-top:9px;font-size:14.5px">' + esc(t("scam.verdict." + res.level)) + "</p></div>";
    html += "</div>";

    html += '<div class="reasons-head"><h3>' + esc(t("scam.reasons")) + '</h3><span class="reasons-count">' + res.findings.length + esc(t("scam.count")) + "</span></div>";
    if (res.findings.length) {
      html += '<div class="reason-list">';
      res.findings.forEach(function (f) {
        html += '<div class="reason sev-' + f.sev + '">' +
          '<div class="reason-top"><span class="reason-title">' + esc(loc(f.title)) + '</span><span class="sev-tag ' + f.sev + '">' + esc(t("scam.sev." + f.sev)) + "</span></div>" +
          '<div class="reason-desc">' + esc(loc(f.desc)) + "</div>" +
          (f.evidence ? '<span class="reason-ev">' + esc(f.evidence) + "</span>" : "") +
          "</div>";
      });
      html += "</div>";
    } else {
      html += '<p class="none-note">' + esc(t("scam.no_reason")) + "</p>";
    }

    html += '<div class="share-block">' +
      '<button type="button" class="btn share-hot" id="scamShareBtn">' + esc(t("scam.share.big")) + "</button>" +
      '<p class="share-nudge">' + esc(t("scam.share.nudge")) + "</p>" +
      "</div>";
    html += '<div class="result-actions">' +
      '<button type="button" class="btn ai" id="scamAiBtn"' + (state.scam.aiState === "loading" ? " disabled" : "") + ">" + esc(t("scam.ai")) + "</button>" +
      "</div>";
    if (!isAuthed() && !isVipActive()) html += '<button type="button" class="btn ghost guest-save-btn" id="scamSaveBtn">' + esc(t("gate.save_btn")) + "</button>";
    html += '<p class="ai-consent">' + esc(t("scam.ai.consent")) + "</p>";
    html += '<div id="scamAiBox">' + aiBoxHtml("scam") + "</div>";
    html += '<p class="disclaimer" style="margin-top:12px">' + esc(t("scam.footnote")) + "</p>";
    html += "</div>";
    box.innerHTML = html;

    var aiBtn = $("#scamAiBtn");
    if (aiBtn) aiBtn.addEventListener("click", function () { requestAi("scam"); });
    var shBtn = $("#scamShareBtn");
    if (shBtn) shBtn.addEventListener("click", shareScam);
    var gsBtn = $("#scamSaveBtn");
    if (gsBtn) gsBtn.addEventListener("click", openAuthGate);
  }

  function runScam(record) {
    var text = $("#scamInput").value;
    if (!guestCanAnalyze("scam", text, !!record)) return;
    state.scam.result = A.analyzeScam(text);
    state.scam.ai = null; state.scam.aiState = "idle"; state.scam.aiReq++;
    renderScam();
    if (record) recordHistory("scam", state.scam.result, text);
  }

  function scamSiteUrl() {
    var o = location.origin || "";
    return /^https?:\/\//.test(o) ? o + "/" : "https://yjun-safekit.pages.dev/";
  }
  function buildScamShareText(res) {
    var lines = [t("scam.share.head")];
    lines.push(t("scam.share.level") + ": " + res.score + "/100 (" + t("scam.level." + res.level) + ")");
    if (res.findings.length) {
      lines.push(t("scam.share.reasons") + ":");
      res.findings.slice(0, 6).forEach(function (f) { lines.push("• " + loc(f.title)); });
    }
    var raw = $("#scamInput").value.trim();
    if (raw) {
      lines.push("");
      lines.push(raw.length > 180 ? raw.slice(0, 180) + "…" : raw);
    }
    lines.push("");
    lines.push(t("scam.share.tail"));
    lines.push("");
    lines.push(t("scam.share.site") + ": " + scamSiteUrl());
    return lines.join("\n");
  }
  function shareScam() {
    var res = state.scam.result;
    if (!res) return;
    var text = buildScamShareText(res);
    if (navigator.share) {
      navigator.share({ title: t("scam.share.title"), text: text }).then(function () {
        toast(t("scam.share.shared"));
      }).catch(function (err) {
        if (err && err.name === "AbortError") return;
        copyText(text).then(function (ok) { toast(ok ? t("scam.share.copied") : t("scam.share.fail")); });
      });
      return;
    }
    copyText(text).then(function (ok) {
      toast(ok ? t("scam.share.copied") : t("scam.share.fail"));
    });
  }

  /* ---------------------------------------------------------- TERMS tab */
  function highlightFinding(f) {
    var s = f.display || f.sentence || "";
    var a = Math.max(0, Math.min(s.length, f.markStart || 0));
    var b = Math.max(a, Math.min(s.length, f.markEnd || 0));
    return esc(s.slice(0, a)) + "<mark>" + esc(s.slice(a, b)) + "</mark>" + esc(s.slice(b));
  }

  function renderTerms() {
    var box = $("#termsResult");
    if (!box) return;
    var res = state.terms.result;
    if (!res) { box.innerHTML = emptyCard("terms.empty_title", "terms.empty_desc", "terms"); return; }
    var summary = A.buildTermSummary(res, state.lang, t);
    var html = "";

    html += '<div class="result-card summary-card" id="termsSummary">' +
      '<div class="summary-head"><h2>' + esc(t("terms.summary")) + '</h2><span class="summary-tag">3 LINES</span></div>' +
      '<ol class="summary-list">';
    summary.forEach(function (line, i) {
      html += '<li><span class="summary-num">' + (i + 1) + "</span><span>" + esc(line) + "</span></li>";
    });
    html += "</ol></div>";

    if (res.findings.length) {
      html += '<div class="result-card findings-card" id="termsFindings">' +
        '<div class="findings-head"><h3>' + esc(t("terms.findings")) + " " + res.findings.length + esc(t("terms.count_unit")) + "</h3>" +
        '<div class="findings-counts">' +
        (res.counts.high ? '<span class="count-pill high">' + esc(t("terms.sev.high")) + " " + res.counts.high + "</span>" : "") +
        (res.counts.medium ? '<span class="count-pill medium">' + esc(t("terms.sev.medium")) + " " + res.counts.medium + "</span>" : "") +
        "</div></div>" +
        '<div class="finding-list">';
      res.findings.forEach(function (f) {
        html += '<div class="finding sev-' + f.sev + '">' +
          '<div class="finding-top"><span class="sev-tag ' + f.sev + '">' + esc(t("terms.sev." + f.sev)) + '</span><span class="finding-title">' + esc(loc(f.title)) + "</span></div>" +
          '<div class="finding-quote">' + highlightFinding(f) + "</div>" +
          '<div class="finding-desc">' + esc(loc(f.desc)) + "</div>" +
          "</div>";
      });
      html += "</div></div>";
    } else {
      html += '<div class="result-card" id="termsFindings"><div class="empty-title">' + esc(t("terms.none_title")) + '</div><p class="none-note">' + esc(t("terms.none")) + " " + esc(t("terms.none_desc")) + "</p></div>";
    }

    html += '<div class="result-actions">' +
      '<button type="button" class="btn ai" id="termsAiBtn"' + (state.terms.aiState === "loading" ? " disabled" : "") + ">" + esc(t("terms.ai")) + "</button>" +
      "</div>";
    if (!isAuthed() && !isVipActive()) html += '<button type="button" class="btn ghost guest-save-btn" id="termsSaveBtn">' + esc(t("gate.save_btn")) + "</button>";
    html += '<p class="ai-consent">' + esc(t("terms.ai.consent")) + "</p>";
    html += '<div id="termsAiBox">' + aiBoxHtml("terms") + "</div>";
    html += '<p class="disclaimer" style="margin-top:10px">' + esc(t("terms.disclaimer")) + "</p>";
    box.innerHTML = html;
    var aiBtn = $("#termsAiBtn");
    if (aiBtn) aiBtn.addEventListener("click", function () { requestAi("terms"); });
    var gsBtn = $("#termsSaveBtn");
    if (gsBtn) gsBtn.addEventListener("click", openAuthGate);
  }

  function runTerms(record) {
    var text = $("#termsInput").value;
    if (!guestCanAnalyze("terms", text, !!record)) return;
    state.terms.result = A.analyzeTerms(text);
    state.terms.ai = null; state.terms.aiState = "idle"; state.terms.aiReq++;
    renderTerms();
    if (record) recordHistory("terms", state.terms.result, text);
  }

  /* ---------------------------------------------------------- AI proxy call */
  function cleanAiText(s) {
    return String(s)
      .replace(/\r/g, "")
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/^#{1,6}\s*/gm, "")
      .replace(/^[ \t]*[-*]\s+/gm, "• ")
      .trim();
  }

  function requestAi(kind) {
    var input = kind === "scam" ? $("#scamInput") : $("#termsInput");
    var text = input ? input.value.trim() : "";
    if (!text) return;
    var st = state[kind];
    if (kind === "scam" && !st.result) runScam();
    if (kind === "terms" && !st.result) runTerms();
    if (st.aiState === "loading") return;
    var reqId = ++st.aiReq;
    st.aiState = "loading"; st.ai = null;
    if (kind === "scam") renderScam(); else renderTerms();

    var localCats = [];
    var localScore = null;
    if (st.result) {
      if (kind === "scam") {
        localScore = st.result.score + "/100 (" + st.result.level + ")";
        localCats = st.result.findings.map(function (f) { return loc(f.title); });
      } else {
        localCats = st.result.findings.map(function (f) { return loc(f.title) + " [" + f.sev + "]"; });
      }
    }

    fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: kind,
        lang: state.lang,
        text: text.slice(0, 4000),
        local: localCats.slice(0, 12),
        score: localScore
      })
    }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (data) {
        if (st.aiReq !== reqId) return;
        if (data && data.ok && typeof data.text === "string" && data.text.trim()) {
          st.ai = cleanAiText(data.text).slice(0, 6000);
          st.aiState = "done";
        } else {
          st.aiState = "error";
        }
        if (kind === "scam") renderScam(); else renderTerms();
      })
      .catch(function () {
        if (st.aiReq !== reqId) return;
        st.aiState = "error";
        if (kind === "scam") renderScam(); else renderTerms();
      });
  }

  /* ---------------------------------------------------------- LOCAL FILES tab */
  var IMG_RE = /^image\/(jpe?g|png|webp)$/i;

  function isImageFile(f) {
    return IMG_RE.test(f.type || "") || /\.(jpe?g|png|webp)$/i.test(f.name || "");
  }

  function fileNameBase(name) {
    return String(name || "image").replace(/\.[^.]+$/, "") || "image";
  }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    if (!isAuthed() && !isVipActive()) {
      if (guestLeft() <= 0) { openAuthGate(); return; }
      bumpGuest(); updateGateUI();
    }
    var bad = false;
    files.forEach(function (f) {
      if (!isImageFile(f)) { bad = true; return; }
      var item = {
        id: ++state.files.seq,
        file: f,
        name: f.name || ("image-" + state.files.seq),
        size: f.size,
        thumbUrl: URL.createObjectURL(f),
        exif: false,
        status: "queued",
        out: null,
        error: null
      };
      state.files.items.push(item);
    });
    if (bad) toast(t("files.error_type"));
    state.files.pdfResult = null; state.files.pdfError = null;
    if (state.files.mode === "compress") processItems(state.files.items.filter(function (it) { return it.status === "queued"; }));
    else renderFiles();
  }

  function processItems(list) {
    if (!list.length) return;
    var seq = ++state.files.procSeq;
    var opts = { quality: state.files.quality, maxDim: state.files.maxDim };
    list.forEach(function (it) { it.status = "processing"; it.out = null; it.error = null; it._seq = seq; });
    renderFiles();
    list.forEach(function (it) {
      Promise.all([F.hasExif(it.file), F.compressImage(it.file, opts)]).then(function (pair) {
        if (it._seq !== seq) return;
        it.exif = pair[0];
        var out = pair[1];
        it.out = { blob: out.blob, width: out.width, height: out.height, size: out.blob.size };
        it.status = "done";
        renderFiles();
      }).catch(function (e) {
        if (it._seq !== seq) return;
        it.status = "error";
        it.error = (e && e.message === "decode_failed") ? "decode" : "error";
        renderFiles();
      });
    });
  }

  function reprocessAll() {
    if (!state.files.items.length) { renderFiles(); return; }
    processItems(state.files.items.slice());
  }

  function removeItem(id) {
    var idx = state.files.items.findIndex(function (it) { return it.id === id; });
    if (idx === -1) return;
    var it = state.files.items[idx];
    try { URL.revokeObjectURL(it.thumbUrl); } catch (e) {}
    state.files.items.splice(idx, 1);
    state.files.pdfResult = null; state.files.pdfError = null;
    renderFiles();
  }

  function moveItem(id, dir) {
    var idx = state.files.items.findIndex(function (it) { return it.id === id; });
    var j = idx + dir;
    if (idx === -1 || j < 0 || j >= state.files.items.length) return;
    var tmp = state.files.items[idx];
    state.files.items[idx] = state.files.items[j];
    state.files.items[j] = tmp;
    state.files.pdfResult = null; state.files.pdfError = null;
    renderFiles();
  }

  function pctDiff(orig, out) {
    if (!orig) return 0;
    return Math.round((1 - out / orig) * 100);
  }

  function signedPct(n) { return (n >= 0 ? "-" : "+") + Math.abs(n) + "%"; }

  async function downloadZip() {
    var fstate = state.files;
    if (fstate.zipping) return;
    var done = fstate.items.filter(function (it) { return it.status === "done" && it.out; });
    if (!done.length) return;
    fstate.zipping = true; renderFiles();
    try {
      var entries = [];
      var used = {};
      for (var i = 0; i < done.length; i++) {
        var it = done[i];
        var buf = await it.out.blob.arrayBuffer();
        var base = fileNameBase(it.name);
        var nm = base + "-safekit.jpg";
        if (used[nm]) { nm = base + "-" + (used[nm] + 1) + "-safekit.jpg"; }
        used[base + "-safekit.jpg"] = (used[base + "-safekit.jpg"] || 1) + 1;
        if (used[nm] === undefined) used[nm] = 1;
        entries.push({ name: nm, data: new Uint8Array(buf) });
      }
      var zip = F.buildZip(entries);
      F.downloadBlob(zip, "safekit-compressed.zip");
    } catch (e) {
      toast("ZIP error");
    }
    fstate.zipping = false; renderFiles();
  }

  async function makePdf() {
    var fstate = state.files;
    if (fstate.pdfBusy || !fstate.items.length) return;
    fstate.pdfBusy = true; fstate.pdfResult = null; fstate.pdfError = null;
    renderFiles();
    try {
      var jpegs = [];
      for (var i = 0; i < fstate.items.length; i++) {
        var it = fstate.items[i];
        var out = await F.compressImage(it.file, { quality: 0.9, maxDim: 2400, mime: "image/jpeg" });
        var buf = await out.blob.arrayBuffer();
        jpegs.push({ data: new Uint8Array(buf), width: out.width, height: out.height });
      }
      var blob = F.buildPdf(jpegs);
      fstate.pdfResult = { blob: blob, pages: jpegs.length, size: blob.size };
    } catch (e) {
      fstate.pdfError = (e && e.message === "decode_failed") ? "decode" : "error";
    }
    fstate.pdfBusy = false;
    renderFiles();
  }

  function renderFiles() {
    var fstate = state.files;
    var mode = fstate.mode;
    var isCompress = mode === "compress";

    // Mode buttons
    $$(".seg-btn").forEach(function (b) {
      var on = b.getAttribute("data-fmode") === mode;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    // Dropzone texts
    var dt = $("#dropTitle"), ds = $("#dropSub");
    if (dt) { dt.setAttribute("data-i18n", "files.drop." + mode + ".title"); dt.textContent = t("files.drop." + mode + ".title"); }
    if (ds) { ds.setAttribute("data-i18n", "files.drop." + mode + ".sub"); ds.textContent = t("files.drop." + mode + ".sub"); }
    // Controls visibility
    var cc = $("#compressControls"); if (cc) cc.hidden = !isCompress;
    var ph = $("#pdfHint"); if (ph) ph.hidden = isCompress;
    // Quality output
    var qOut = $("#qualityOut"); if (qOut) qOut.textContent = Math.round(fstate.quality * 100) + "%";

    var items = fstate.items;
    var toolbar = $("#fileToolbar");
    if (toolbar) {
      if (!items.length) {
        toolbar.hidden = true; toolbar.innerHTML = "";
      } else if (isCompress) {
        toolbar.hidden = false;
        var done = items.filter(function (it) { return it.status === "done" && it.out; });
        var busy = items.some(function (it) { return it.status === "processing" || it.status === "queued"; });
        var origSum = items.reduce(function (a, it) { return a + it.size; }, 0);
        var outSum = done.reduce(function (a, it) { return a + it.out.size; }, 0);
        var info;
        if (busy) info = esc(t("files.processing")) + " (" + done.length + "/" + items.length + ")";
        else if (done.length) info = esc(fmt(t("files.bulk_summary"), { n: done.length, from: F.formatBytes(origSum), to: F.formatBytes(outSum), pct: signedPct(pctDiff(origSum, outSum)) }));
        else info = "";
        toolbar.innerHTML = '<div class="toolbar-info">' + info + "</div>" +
          '<div class="toolbar-btns"><button type="button" class="btn primary" id="zipBtn"' + (busy || !done.length || fstate.zipping ? " disabled" : "") + ">" + esc(fstate.zipping ? t("files.zipping") : t("files.download_all")) + "</button></div>";
        var zb = $("#zipBtn"); if (zb) zb.addEventListener("click", downloadZip);
      } else {
        toolbar.hidden = false;
        var sb = fstate.pdfBusy ? t("files.pdf.making") : t("files.pdf.make");
        var extra = "";
        if (fstate.pdfResult) {
          extra = '<button type="button" class="btn primary" id="pdfDlBtn">' + esc(t("files.pdf.download")) + " (" + esc(F.formatBytes(fstate.pdfResult.size)) + ")</button>";
        }
        toolbar.innerHTML = '<div class="toolbar-info">' +
          (fstate.pdfResult ? esc(t("files.pdf.done")) + " · " + esc(fmt(t("files.pdf.pages"), { n: fstate.pdfResult.pages, size: F.formatBytes(fstate.pdfResult.size) })) :
            fstate.pdfError ? esc(fstate.pdfError === "decode" ? t("files.error_decode") : t("files.error_type")) :
            items.length + " · " + esc(state.lang === "ko" ? "이미지" : (state.lang === "ja" ? "枚" : "image(s)"))) +
          '</div><div class="toolbar-btns">' +
          '<button type="button" class="btn subtle" id="pdfMakeBtn"' + (fstate.pdfBusy ? " disabled" : "") + ">" + esc(sb) + "</button>" + extra + "</div>";
        var mb = $("#pdfMakeBtn"); if (mb) mb.addEventListener("click", makePdf);
        var db = $("#pdfDlBtn");
        if (db) db.addEventListener("click", function () {
          if (fstate.pdfResult) F.downloadBlob(fstate.pdfResult.blob, "safekit-merged.pdf");
        });
      }
    }

    var list = $("#fileList");
    if (!list) return;
    if (!items.length) {
      list.innerHTML = '<div class="file-empty">' + esc(t("files.empty")) + "</div>";
      return;
    }
    var html = "";
    items.forEach(function (it, i) {
      if (isCompress) {
        var busy = it.status === "processing" || it.status === "queued";
        var stats, sub = "";
        if (it.status === "done" && it.out) {
          var diff = pctDiff(it.size, it.out.size);
          stats = esc(F.formatBytes(it.size)) + " → <strong>" + esc(F.formatBytes(it.out.size)) + "</strong> (" + signedPct(diff) + ")";
          sub = esc(fmt(t("files.dims"), { w: it.out.width, h: it.out.height })) + ' · <span class="ok">' + esc(it.exif ? t("files.exif_detected") : t("files.exif_removed")) + "</span>";
        } else if (it.status === "error") {
          stats = esc(it.error === "decode" ? t("files.error_decode") : t("files.error_type"));
        } else {
          stats = esc(F.formatBytes(it.size)) + " · " + esc(t("files.processing"));
        }
        html += '<div class="file-item' + (busy ? " is-busy" : "") + '" data-id="' + it.id + '">' +
          '<img class="thumb" src="' + esc(it.thumbUrl) + '" alt="" loading="lazy">' +
          '<div class="file-meta"><div class="file-name" title="' + esc(it.name) + '">' + esc(it.name) + "</div>" +
          '<div class="file-stats">' + stats + "</div>" +
          (sub ? '<div class="file-sub">' + sub + "</div>" : "") +
          "</div>" +
          '<div class="file-btns">' +
          (it.status === "done" && it.out ? '<button type="button" class="mini-btn" data-act="dl" data-id="' + it.id + '">' + esc(t("files.download")) + "</button>" : "") +
          '<button type="button" class="mini-btn sq danger" data-act="rm" data-id="' + it.id + '" aria-label="' + esc(t("files.remove")) + '" title="' + esc(t("files.remove")) + '">✕</button>' +
          "</div></div>";
      } else {
        html += '<div class="file-item" data-id="' + it.id + '">' +
          '<img class="thumb" src="' + esc(it.thumbUrl) + '" alt="" loading="lazy">' +
          '<div class="file-meta"><div class="file-name" title="' + esc(it.name) + '">' + (i + 1) + ". " + esc(it.name) + "</div>" +
          '<div class="file-stats">' + esc(F.formatBytes(it.size)) + " · " + esc(it.file.type || "image") + "</div>" +
          "</div>" +
          '<div class="file-btns">' +
          '<button type="button" class="mini-btn sq" data-act="up" data-id="' + it.id + '"' + (i === 0 ? " disabled" : "") + ' aria-label="' + esc(t("files.up")) + '" title="' + esc(t("files.up")) + '">↑</button>' +
          '<button type="button" class="mini-btn sq" data-act="down" data-id="' + it.id + '"' + (i === items.length - 1 ? " disabled" : "") + ' aria-label="' + esc(t("files.down")) + '" title="' + esc(t("files.down")) + '">↓</button>' +
          '<button type="button" class="mini-btn sq danger" data-act="rm" data-id="' + it.id + '" aria-label="' + esc(t("files.remove")) + '" title="' + esc(t("files.remove")) + '">✕</button>' +
          "</div></div>";
      }
    });
    list.innerHTML = html;
  }

  /* ---------------------------------------------------------- OCR (photo / screenshot) */
  var OCR_MAX_W = 1280;
  var OCR_QUALITY = 0.82;

  function readImageForOcr(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//i.test(file.type || "")) { reject(new Error("not_image")); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error("decode");
          var scale = Math.min(1, OCR_MAX_W / w);
          var tw = Math.max(1, Math.round(w * scale));
          var th = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement("canvas");
          canvas.width = tw; canvas.height = th;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, tw, th);
          ctx.drawImage(img, 0, 0, tw, th);
          var dataUrl = canvas.toDataURL("image/jpeg", OCR_QUALITY);
          try { URL.revokeObjectURL(url); } catch (e) {}
          resolve({ dataUrl: dataUrl, width: tw, height: th, resized: scale < 1 });
        } catch (e) {
          try { URL.revokeObjectURL(url); } catch (e2) {}
          reject(new Error("decode"));
        }
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
        reject(new Error("decode"));
      };
      img.src = url;
    });
  }

  function cleanOcrText(raw) {
    return String(raw || "")
      .replace(/\r/g, "")
      .replace(/^\s*```[a-zA-Z0-9_-]*\s*\n?/, "")
      .replace(/\n?\s*```\s*$/, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, 4000);
  }

  function renderOcr(kind) {
    var st = state[kind];
    if (!st) return;
    var o = st.ocr;
    var panel = $("#" + kind + "OcrPanel");
    if (!panel) return;
    var btn = $("#" + kind + "OcrBtn");
    if (btn) btn.disabled = o.state === "reading";
    if (!o || o.state === "idle") {
      panel.hidden = true;
      panel.setAttribute("data-state", "idle");
      return;
    }
    panel.hidden = false;
    panel.setAttribute("data-state", o.state);
    var thumb = $("#" + kind + "OcrThumb");
    if (thumb) {
      if (o.thumb) { thumb.src = o.thumb; thumb.hidden = false; }
      else { thumb.hidden = true; thumb.removeAttribute("src"); }
    }
    var status = $("#" + kind + "OcrStatus");
    if (status) {
      if (o.state === "reading") {
        status.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>' + esc(t("ocr.reading")) + "</span>";
      } else {
        var txt = t(o.msgKey || "ocr.error");
        if (o.msgMap) txt = fmt(txt, o.msgMap);
        status.textContent = txt;
      }
    }
  }

  function resetOcr(kind) {
    var o = state[kind].ocr;
    o.req++;
    o.state = "idle"; o.thumb = ""; o.msgKey = ""; o.msgMap = null;
    renderOcr(kind);
  }

  function handleOcrFile(kind, file) {
    if (!file) return;
    if (!isAuthed() && !isVipActive() && guestLeft() <= 0) { openAuthGate(); return; }
    var st = state[kind];
    var o = st.ocr;
    if (o.state === "reading") return;
    var reqId = ++o.req;
    clearTimeout(st.timer);
    o.state = "reading"; o.thumb = ""; o.msgKey = "ocr.reading"; o.msgMap = null;
    renderOcr(kind);
    readImageForOcr(file).then(function (img) {
      if (o.req !== reqId) return;
      o.thumb = img.dataUrl;
      renderOcr(kind);
      return fetch("/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: img.dataUrl, lang: state.lang })
      }).then(function (r) {
        return r.json().catch(function () { return { ok: false, error: "bad_response" }; }).then(function (d) {
          if (d && typeof d === "object") d._status = r.status;
          return d;
        });
      }).then(function (data) {
        if (o.req !== reqId) return;
        if (data && data.ok && typeof data.text === "string" && data.text.trim()) {
          var text = cleanOcrText(data.text);
          if (!text) { o.state = "error"; o.msgKey = "ocr.empty"; o.msgMap = null; renderOcr(kind); return; }
          var input = kind === "scam" ? $("#scamInput") : $("#termsInput");
          input.value = text;
          o.state = "done"; o.msgKey = "ocr.done"; o.msgMap = { n: text.length };
          if (kind === "scam") { state.scam.ai = null; state.scam.aiState = "idle"; state.scam.aiReq++; runScam(true); }
          else { state.terms.ai = null; state.terms.aiState = "idle"; state.terms.aiReq++; runTerms(true); }
          renderOcr(kind);
        } else if (data && data.error === "no_text") {
          o.state = "error"; o.msgKey = "ocr.empty"; o.msgMap = null; renderOcr(kind);
        } else if (data && (data.error === "upstream_limited" || data.error === "rate_limited" || data._status === 429)) {
          o.state = "error"; o.msgKey = "ocr.rate"; o.msgMap = null; renderOcr(kind);
        } else {
          o.state = "error"; o.msgKey = "ocr.error"; o.msgMap = null; renderOcr(kind);
        }
      });
    }).catch(function (e) {
      if (o.req !== reqId) return;
      o.state = "error"; o.thumb = "";
      o.msgKey = (e && e.message === "not_image") ? "ocr.not_image" : "ocr.decode";
      o.msgMap = null;
      renderOcr(kind);
    });
  }

  /* ---------------------------------------------------------- history + cloud sync */
  function fmtTime(ts) {
    try {
      var d = new Date(ts);
      var loc = state.lang === "ja" ? "ja-JP" : (state.lang === "en" ? "en-US" : "ko-KR");
      return d.toLocaleDateString(loc, { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }

  function persistHistory() {
    lsSet("safekit_history", JSON.stringify(state.auth.history.slice(0, 20)));
  }

  function recordHistory(kind, res, rawText) {
    if (!res) return;
    if (!isAuthed()) return;
    var text = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!text) return;
    var snippet = text.slice(0, 110);
    var entry = {
      id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
      type: kind,
      ts: Date.now(),
      snippet: snippet
    };
    if (kind === "scam") { entry.score = res.score; entry.level = res.level; }
    else { entry.count = res.findings ? res.findings.length : 0; }
    var hist = state.auth.history.slice();
    var now = Date.now();
    if (hist.length && hist[0].type === kind && hist[0].snippet === snippet && now - hist[0].ts < 60000) hist[0] = entry;
    else hist.unshift(entry);
    state.auth.history = hist.slice(0, 20);
    persistHistory();
    renderHistory();
    if (state.auth.user) scheduleSync();
  }

  function renderHistory() {
    var box = $("#historyList");
    if (!box) return;
    var list = state.auth.history || [];
    if (!list.length) {
      box.innerHTML = '<p class="history-empty">' + esc(t("auth.history_empty")) + "</p>";
      return;
    }
    var html = "";
    list.slice(0, 20).forEach(function (h) {
      var isTerms = h.type === "terms";
      var badge = "";
      if (!isTerms && h.level) {
        badge = '<span class="history-badge ' + esc(h.level) + '">' + esc(t("scam.level." + h.level)) + (h.score != null ? " " + esc(h.score) : "") + "</span>";
      } else if (isTerms) {
        badge = '<span class="history-badge caution">' + esc((h.count != null ? h.count : 0) + t("terms.count_unit")) + "</span>";
      }
      html += '<div class="history-item" data-id="' + esc(h.id) + '">' +
        '<span class="history-type' + (isTerms ? " terms" : "") + '">' + esc(t(isTerms ? "auth.history_terms" : "auth.history_scam")) + "</span>" +
        '<div class="history-main"><div class="history-snip">' + esc(h.snippet) + "</div>" +
        '<div class="history-meta">' + esc(fmtTime(h.ts)) + "</div></div>" + badge + "</div>";
    });
    box.innerHTML = html;
  }

  function cloudStatePayload() {
    return {
      lang: state.lang,
      theme: state.theme,
      plusPreview: !!state.plusPreview,
      notify: { enabled: !!state.notify.enabled, email: state.notify.email || "" }
    };
  }

  function setSyncLabel() {
    var el = $("#accountSync");
    if (!el) return;
    if (!state.auth.user) { el.textContent = ""; return; }
    if (state.auth.syncState === "saving") el.textContent = t("auth.sync_saving");
    else if (state.auth.syncState === "error") el.textContent = t("auth.sync_off");
    else el.textContent = t("auth.sync_ok");
  }

  function scheduleSync() {
    if (!state.auth.token || !state.auth.user) return;
    state.auth.syncState = "saving";
    setSyncLabel();
    clearTimeout(state.auth.syncTimer);
    state.auth.syncTimer = setTimeout(syncNow, 650);
  }

  function syncNow() {
    var token = state.auth.token;
    if (!token) return;
    fetch("/api/user/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      body: JSON.stringify({ state: cloudStatePayload(), history: state.auth.history.slice(0, 20) })
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false }; }).then(function (d) { if (d && typeof d === "object") d._status = r.status; return d; });
    }).then(function (data) {
      if (state.auth.token !== token) return;
      if (data && data.ok) {
        if (Array.isArray(data.history)) {
          state.auth.history = data.history;
          persistHistory();
          renderHistory();
        }
        state.auth.syncState = "ok";
        setSyncLabel();
      } else if (data && data._status === 401) {
        clearAuthLocal();
      } else {
        state.auth.syncState = "error";
        setSyncLabel();
      }
    }).catch(function () {
      if (state.auth.token === token) { state.auth.syncState = "error"; setSyncLabel(); }
    });
  }

  function mergeHistory(localList, cloudList) {
    var byId = {};
    var out = [];
    (cloudList || []).concat(localList || []).forEach(function (x) {
      if (!x || !x.id || !x.snippet) return;
      if (byId[x.id]) return;
      byId[x.id] = 1;
      out.push(x);
    });
    out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return out.slice(0, 20);
  }

  /* ---------------------------------------------------------- auth UI */
  function persistPrefs() {
    lsSet("safekit_lang", state.lang);
    lsSet("safekit_theme", state.theme);
    lsSet("safekit_plus_preview", state.plusPreview ? "1" : "0");
    lsSet("safekit_notify", JSON.stringify(state.notify));
  }

  function avatarHtml(user, large) {
    var initial = String((user && (user.name || user.email)) || "?").trim().charAt(0).toUpperCase() || "?";
    if (user && user.picture) return '<img src="' + esc(user.picture) + '" alt="" referrerpolicy="no-referrer">';
    return esc(initial);
  }

  function bindAvatarFallback(scope, user) {
    if (!scope || !user || !user.picture) return;
    var img = scope.querySelector("img");
    if (!img) return;
    img.addEventListener("error", function () {
      var parent = img.parentNode;
      if (parent) parent.textContent = String((user.name || user.email) || "?").trim().charAt(0).toUpperCase() || "?";
    });
  }

  function renderAuthHeader() {
    var area = $("#authArea");
    if (!area) return;
    updateGateUI();
    var u = state.auth.user;
    document.documentElement.classList.toggle("is-authed", !!u);
    if (!u) {
      area.innerHTML = '<button type="button" class="auth-pill" id="authBtn">' + esc(t("auth.login")) + "</button>";
      var b = $("#authBtn");
      if (b) b.addEventListener("click", function () { openAuthDialog("login"); });
      return;
    }
    area.innerHTML = '<button type="button" class="account-chip" id="accountChip" aria-label="' + esc(t("auth.account_aria")) + '">' +
      '<span class="avatar" aria-hidden="true">' + avatarHtml(u, false) + "</span>" +
      '<span class="auth-email">' + esc(u.email) + "</span>" +
      "</button>" +
      '<button type="button" class="auth-out" id="authLogoutBtnTop">' + esc(t("auth.logout")) + "</button>";
    bindAvatarFallback(area, u);
    var chip = $("#accountChip");
    if (chip) chip.addEventListener("click", openAccountDialog);
    var out = $("#authLogoutBtnTop");
    if (out) out.addEventListener("click", doLogout);
  }

  function updateNotifyUI() {
    var tg = $("#notifyToggle"), em = $("#notifyEmail");
    if (tg) tg.checked = !!state.notify.enabled;
    if (em) {
      if (document.activeElement !== em) em.value = state.notify.email || (state.auth.user ? state.auth.user.email : "");
    }
  }

  function updateAuthDialogView() {
    var signedIn = !!state.auth.user;
    if (signedIn) { var gm = $("#authGateMsg"); if (gm) gm.hidden = true; }
    var so = $("#authSignedOut"), si = $("#authSignedIn");
    if (so) so.hidden = signedIn;
    if (si) si.hidden = !signedIn;
    var title = $("#authTitle");
    if (title) title.textContent = t(signedIn ? "auth.account_title" : "auth.title");
    if (signedIn) {
      var u = state.auth.user;
      var em = $("#accountEmail"); if (em) em.textContent = u.email;
      var pr = $("#accountProvider"); if (pr) pr.textContent = t(u.provider === "google" ? "auth.provider_google" : "auth.provider_password");
      var av = $("#accountAvatar");
      if (av) { av.innerHTML = avatarHtml(u, true); bindAvatarFallback(av, u); }
      setSyncLabel();
      updateNotifyUI();
      renderHistory();
    }
    $$(".auth-tab").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-auth-tab") === state.auth.authTab);
    });
    var cw = $("#authConfirmWrap");
    if (cw) cw.hidden = state.auth.authTab !== "signup";
    var submit = $("#authSubmit");
    if (submit) submit.textContent = t(state.auth.authTab === "signup" ? "auth.tab_signup" : "auth.tab_login");
    var pw = $("#authPassword");
    if (pw) pw.setAttribute("autocomplete", state.auth.authTab === "signup" ? "new-password" : "current-password");
  }

  function openAuthDialog(tab) {
    if (tab) state.auth.authTab = tab;
    var gm = $("#authGateMsg"); if (gm) gm.hidden = true;
    var err = $("#authError"); if (err) { err.hidden = true; err.textContent = ""; }
    updateAuthDialogView();
    var g = $("#googleBtn");
    if (g) g.setAttribute("href", "/api/auth/google/start?origin=" + encodeURIComponent(location.origin) + "&path=" + encodeURIComponent(location.pathname + location.search));
    var dlg = $("#authDialog");
    if (dlg) {
      if (dlg.showModal) { if (!dlg.open) dlg.showModal(); }
      else dlg.setAttribute("open", "");
    }
  }

  function openAccountDialog() { openAuthDialog(state.auth.authTab || "login"); }

  function closeAuthDialog() {
    var dlg = $("#authDialog");
    if (!dlg) return;
    if (dlg.close) dlg.close(); else dlg.removeAttribute("open");
  }

  function showAuthError(key) {
    var err = $("#authError");
    if (!err) return;
    err.textContent = t(key || "auth.err_generic");
    err.hidden = false;
  }

  function authErrKey(code) {
    var map = {
      invalid_email: "auth.err_invalid_email",
      password_too_short: "auth.err_password_too_short",
      password_mismatch: "auth.err_password_mismatch",
      email_taken: "auth.err_email_taken",
      use_google: "auth.err_use_google",
      invalid_credentials: "auth.err_invalid_credentials",
      rate_limited: "auth.err_rate_limited",
      auth_not_configured: "auth.err_not_configured",
      kv_not_bound: "auth.err_not_configured"
    };
    return map[code] || "auth.err_generic";
  }

  function setAuthBusy(busy) {
    var btn = $("#authSubmit");
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = busy ? t("auth.working") : t(state.auth.authTab === "signup" ? "auth.tab_signup" : "auth.tab_login");
  }

  function applyUserData(user, cloud, history) {
    state.auth.user = user || null;
    if (cloud && typeof cloud === "object") {
      if (["ko", "en", "ja"].indexOf(cloud.lang) !== -1) state.lang = cloud.lang;
      if (cloud.theme === "light" || cloud.theme === "dark") state.theme = cloud.theme;
      if (typeof cloud.plusPreview === "boolean") state.plusPreview = cloud.plusPreview;
      if (cloud.notify && typeof cloud.notify === "object") {
        state.notify.enabled = !!cloud.notify.enabled;
        state.notify.email = cloud.notify.email || "";
      }
    }
    if (Array.isArray(history)) state.auth.history = mergeHistory(state.auth.history, history);
    persistHistory();
    persistPrefs();
    document.documentElement.setAttribute("data-theme", state.theme);
    state.auth.syncState = "ok";
    applyI18n();
    renderAuthHeader();
    updateAuthDialogView();
    renderHistory();
  }

  function clearAuthLocal() {
    state.auth.token = null;
    state.auth.user = null;
    state.auth.syncState = "off";
    clearTimeout(state.auth.syncTimer);
    lsDel("safekit_token");
    renderAuthHeader();
    updateAuthDialogView();
    renderHistory();
  }

  function submitAuth() {
    var tab = state.auth.authTab === "signup" ? "signup" : "login";
    var email = String($("#authEmail").value || "").trim().toLowerCase();
    var pw = String($("#authPassword").value || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { showAuthError("auth.err_invalid_email"); return; }
    if (pw.length < 6) { showAuthError("auth.err_password_too_short"); return; }
    if (tab === "signup" && pw !== String($("#authPassword2").value || "")) { showAuthError("auth.err_password_mismatch"); return; }
    showAuthError("");
    var err = $("#authError"); if (err) err.hidden = true;
    setAuthBusy(true);
    fetch("/api/auth/" + tab, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: pw })
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "bad_response" }; }).then(function (d) { if (d && typeof d === "object") d._status = r.status; return d; });
    }).then(function (data) {
      setAuthBusy(false);
      if (data && data.ok && data.token) {
        state.auth.token = data.token;
        lsSet("safekit_token", data.token);
        $("#authPassword").value = "";
        $("#authPassword2").value = "";
        applyUserData(data.user, data.state, data.history);
        var merged = state.auth.history;
        state.auth.syncState = "saving"; setSyncLabel();
        clearTimeout(state.auth.syncTimer);
        state.auth.syncTimer = setTimeout(function () {
          fetch("/api/user/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + state.auth.token },
            body: JSON.stringify({ state: cloudStatePayload(), history: merged.slice(0, 20) })
          }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
            .then(function (d) {
              if (d && d.ok) {
                if (Array.isArray(d.history)) { state.auth.history = d.history; persistHistory(); renderHistory(); }
                state.auth.syncState = "ok";
              } else state.auth.syncState = "error";
              setSyncLabel();
            }).catch(function () { state.auth.syncState = "error"; setSyncLabel(); });
        }, 300);
        updateAuthDialogView();
        toast(t(tab === "signup" ? "auth.welcome" : "auth.welcome_back"));
      } else {
        showAuthError(authErrKey(data && data.error));
      }
    }).catch(function () {
      setAuthBusy(false);
      showAuthError("auth.err_generic");
    });
  }

  function doLogout() {
    var token = state.auth.token;
    if (token) {
      fetch("/api/auth/logout", { method: "POST", headers: { "Authorization": "Bearer " + token } }).catch(function () {});
    }
    clearAuthLocal();
    closeAuthDialog();
    toast(t("auth.logged_out"));
  }

  function consumeAuthHash() {
    var h = String(location.hash || "").replace(/^#/, "");
    if (!h) return false;
    var parts = h.split("&");
    var token = null, errCode = null;
    parts.forEach(function (p) {
      if (p.indexOf("auth=") === 0) token = decodeURIComponent(p.slice(5));
      else if (p.indexOf("auth_error=") === 0) errCode = decodeURIComponent(p.slice(11));
    });
    if (!token && !errCode) return false;
    if (token) {
      state.auth.token = token;
      lsSet("safekit_token", token);
    }
    if (errCode) toast(t("auth.err_google"));
    try { history.replaceState(null, "", location.pathname + location.search + "#" + state.tab); } catch (e) {}
    return true;
  }

  function bootstrapAuth() {
    if (!state.auth.token) return;
    var token = state.auth.token;
    fetch("/api/auth/me", { headers: { "Authorization": "Bearer " + token } })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }).then(function (d) { if (d && typeof d === "object") d._status = r.status; return d; }); })
      .then(function (data) {
        if (state.auth.token !== token) return;
        if (data && data.ok && data.user) {
          applyUserData(data.user, data.state, data.history);
          scheduleSync();
        } else if (data && data._status === 401) {
          clearAuthLocal();
        }
      })
      .catch(function () {});
  }

  /* ---------------------------------------------------------- PWA install banner */
  function isStandalone() {
    try {
      return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
    } catch (e) { return false; }
  }
  function isIOS() {
    var ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  }
  function pwaDismissed() { return lsGet("safekit_pwa_dismissed") === "1"; }
  function showPwaBar(mode) {
    var bar = $("#pwaBar");
    if (!bar) return;
    if (isStandalone() || pwaDismissed()) return;
    bar.setAttribute("data-mode", mode);
    bar.hidden = false;
    document.body.classList.add("pwa-open");
  }
  function hidePwaBar() {
    var bar = $("#pwaBar");
    if (bar) bar.hidden = true;
    document.body.classList.remove("pwa-open");
  }
  function initPwa() {
    window.addEventListener("beforeinstallprompt", function (e) {
      if (e && e.preventDefault) e.preventDefault();
      state.pwa.deferred = e;
      showPwaBar("install");
    });
    window.addEventListener("appinstalled", function () {
      state.pwa.deferred = null;
      hidePwaBar();
    });
    var bar = $("#pwaBar");
    if (!bar) return;
    var close = $("#pwaCloseBtn");
    if (close) close.addEventListener("click", function () {
      lsSet("safekit_pwa_dismissed", "1");
      hidePwaBar();
    });
    var install = $("#pwaInstallBtn");
    if (install) install.addEventListener("click", function () {
      var ev = state.pwa.deferred;
      if (!ev || typeof ev.prompt !== "function") { hidePwaBar(); return; }
      state.pwa.deferred = null;
      try {
        ev.prompt();
        var ch = ev.userChoice;
        if (ch && ch.then) ch.then(hidePwaBar, hidePwaBar);
        else hidePwaBar();
      } catch (e) { hidePwaBar(); }
    });
    if (isIOS() && !isStandalone() && !pwaDismissed()) showPwaBar("ios");
  }

  /* ---------------------------------------------------------- events */
  function bindEvents() {
    // Tabs
    $$(".tab").forEach(function (b) {
      b.addEventListener("click", function () { setTab(b.getAttribute("data-tab")); });
      b.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        var tabs = $$(".tab");
        var idx = tabs.indexOf(b);
        var next = tabs[(idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        next.focus(); setTab(next.getAttribute("data-tab"));
      });
    });

    // Theme
    $("#themeBtn").addEventListener("click", function () {
      setTheme(state.theme === "dark" ? "light" : "dark");
    });

    // Language
    $$(".lang-switch button").forEach(function (b) {
      b.addEventListener("click", function () {
        var nl = b.getAttribute("data-lang");
        if (nl === state.lang) return;
        state.lang = nl;
        state.scam.ai = null; state.scam.aiState = "idle"; state.scam.aiReq++;
        state.terms.ai = null; state.terms.aiState = "idle"; state.terms.aiReq++;
        if ($("#scamInput").value.trim()) state.scam.result = A.analyzeScam($("#scamInput").value);
        if ($("#termsInput").value.trim()) state.terms.result = A.analyzeTerms($("#termsInput").value);
        persistPrefs();
        applyI18n();
        if (state.auth.user) scheduleSync();
      });
    });

    // PLUS dialog
    var dlg = $("#plusDialog");
    var plusBtn = $("#plusBtn");
    if (plusBtn) plusBtn.addEventListener("click", function () {
      if (!state.plusPreview) {
        state.plusPreview = true;
        persistPrefs();
        if (state.auth.user) scheduleSync();
      }
      if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
    });
    $("#plusClose").addEventListener("click", function () { if (dlg.close) dlg.close(); else dlg.removeAttribute("open"); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg && dlg.close) dlg.close(); });
    var plusSponsorBtn = $("#plusSponsorBtn");
    if (plusSponsorBtn) plusSponsorBtn.addEventListener("click", function () {
      if (dlg.close) dlg.close(); else dlg.removeAttribute("open");
      openSponsorDialog();
    });

    // Email subscribe + sponsor inquiry dialog
    var subForm = $("#subForm");
    if (subForm) subForm.addEventListener("submit", function (e) { e.preventDefault(); submitSubscribe(); });
    var subEmailEl = $("#subEmail");
    var savedSub = lsGet("safekit_sub_email");
    if (subEmailEl && savedSub && !subEmailEl.value) subEmailEl.value = savedSub;
    var sponsorDlg = $("#sponsorDialog");
    var sponsorClose = $("#sponsorClose");
    if (sponsorClose) sponsorClose.addEventListener("click", closeSponsorDialog);
    if (sponsorDlg) sponsorDlg.addEventListener("click", function (e) { if (e.target === sponsorDlg) closeSponsorDialog(); });
    var sponsorForm = $("#sponsorForm");
    if (sponsorForm) sponsorForm.addEventListener("submit", function (e) { e.preventDefault(); submitSponsorInquiry(); });

    // Scam input
    var scamInput = $("#scamInput");
    scamInput.addEventListener("input", function () {
      clearTimeout(state.scam.timer);
      if (!isAuthed() && !isVipActive()) return;
      state.scam.timer = setTimeout(function () { runScam(false); }, 180);
    });
    $("#scamCheck").addEventListener("click", function () {
      clearTimeout(state.scam.timer);
      if (!scamInput.value.trim()) { scamInput.focus(); return; }
      state.scam.ai = null; state.scam.aiState = "idle"; state.scam.aiReq++;
      runScam(true);
    });
    $("#scamClear").addEventListener("click", function () {
      scamInput.value = "";
      guestCounted.scam = "";
      state.scam.result = null; state.scam.ai = null; state.scam.aiState = "idle"; state.scam.aiReq++;
      resetOcr("scam");
      renderScam(); scamInput.focus();
    });

    // Terms input
    var termsInput = $("#termsInput");
    termsInput.addEventListener("input", function () {
      clearTimeout(state.terms.timer);
      if (!isAuthed() && !isVipActive()) return;
      state.terms.timer = setTimeout(function () { runTerms(false); }, 180);
    });
    $("#termsCheck").addEventListener("click", function () {
      clearTimeout(state.terms.timer);
      if (!termsInput.value.trim()) { termsInput.focus(); return; }
      state.terms.ai = null; state.terms.aiState = "idle"; state.terms.aiReq++;
      runTerms(true);
    });
    $("#termsClear").addEventListener("click", function () {
      termsInput.value = "";
      guestCounted.terms = "";
      state.terms.result = null; state.terms.ai = null; state.terms.aiState = "idle"; state.terms.aiReq++;
      resetOcr("terms");
      renderTerms(); termsInput.focus();
    });

    // OCR upload buttons (scam / terms)
    [["scam"], ["terms"]].forEach(function (pair) {
      var kind = pair[0];
      var btn = $("#" + kind + "OcrBtn");
      var fileInput = $("#" + kind + "OcrFile");
      var rm = $("#" + kind + "OcrRemove");
      if (btn && fileInput) btn.addEventListener("click", function () { fileInput.click(); });
      if (fileInput) fileInput.addEventListener("change", function () {
        var f = fileInput.files && fileInput.files[0];
        fileInput.value = "";
        handleOcrFile(kind, f);
      });
      if (rm) rm.addEventListener("click", function () { resetOcr(kind); });
    });

    // Auth dialog
    var authDlg = $("#authDialog");
    var authClose = $("#authClose");
    if (authClose) authClose.addEventListener("click", closeAuthDialog);
    if (authDlg) authDlg.addEventListener("click", function (e) { if (e.target === authDlg) closeAuthDialog(); });
    $$(".auth-tab").forEach(function (b) {
      b.addEventListener("click", function () {
        state.auth.authTab = b.getAttribute("data-auth-tab") === "signup" ? "signup" : "login";
        var err = $("#authError"); if (err) { err.hidden = true; err.textContent = ""; }
        updateAuthDialogView();
      });
    });
    var authForm = $("#authForm");
    if (authForm) authForm.addEventListener("submit", function (e) { e.preventDefault(); submitAuth(); });
    var logoutBtn = $("#authLogoutBtn");
    if (logoutBtn) logoutBtn.addEventListener("click", doLogout);
    var notifyToggle = $("#notifyToggle");
    if (notifyToggle) notifyToggle.addEventListener("change", function () {
      state.notify.enabled = !!notifyToggle.checked;
      if (state.notify.enabled && !state.notify.email && state.auth.user) state.notify.email = state.auth.user.email;
      var em = $("#notifyEmail"); if (em && !em.value && state.notify.email) em.value = state.notify.email;
      persistPrefs();
      if (state.auth.user) scheduleSync();
    });
    var notifyEmail = $("#notifyEmail");
    if (notifyEmail) notifyEmail.addEventListener("input", function () {
      state.notify.email = String(notifyEmail.value || "").trim().toLowerCase();
      persistPrefs();
      if (state.auth.user) scheduleSync();
    });

    // File mode switch
    $$(".seg-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        var m = b.getAttribute("data-fmode");
        if (m === state.files.mode) return;
        state.files.mode = m;
        state.files.pdfResult = null; state.files.pdfError = null;
        renderFiles();
        if (m === "compress") {
          var need = state.files.items.filter(function (it) { return it.status !== "done"; });
          if (need.length) processItems(need);
        }
      });
    });

    // Dropzone
    var dz = $("#dropzone"), fi = $("#fileInput");
    dz.addEventListener("click", function () { fi.click(); });
    dz.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fi.click(); }
    });
    fi.addEventListener("change", function () {
      addFiles(fi.files);
      fi.value = "";
    });
    ["dragenter", "dragover"].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); dz.classList.add("is-drag"); });
    });
    ["dragleave", "dragend"].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove("is-drag"); });
    });
    dz.addEventListener("drop", function (e) {
      e.preventDefault(); e.stopPropagation(); dz.classList.remove("is-drag");
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });
    // Prevent the browser from opening dropped files outside the dropzone
    ["dragover", "drop"].forEach(function (ev) {
      window.addEventListener(ev, function (e) { if (!dz.contains(e.target)) e.preventDefault(); });
    });

    // Quality / max dimension
    var qr = $("#qualityRange");
    var qTimer = null;
    qr.addEventListener("input", function () {
      state.files.quality = Math.max(0.3, Math.min(0.95, Number(qr.value) / 100));
      $("#qualityOut").textContent = qr.value + "%";
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { if (state.files.mode === "compress") reprocessAll(); }, 260);
    });
    $("#maxDimSelect").addEventListener("change", function () {
      state.files.maxDim = Number($("#maxDimSelect").value) || 0;
      if (state.files.mode === "compress") reprocessAll();
    });

    // File list actions (delegated)
    $("#fileList").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-act]");
      if (!btn) return;
      var id = Number(btn.getAttribute("data-id"));
      var act = btn.getAttribute("data-act");
      var it = state.files.items.find(function (x) { return x.id === id; });
      if (!it) return;
      if (act === "rm") removeItem(id);
      else if (act === "up") moveItem(id, -1);
      else if (act === "down") moveItem(id, 1);
      else if (act === "dl" && it.out) F.downloadBlob(it.out.blob, fileNameBase(it.name) + "-safekit.jpg");
    });
  }

  /* ---------------------------------------------------------- boot */
  function boot() {
    // Restore preferences
    try {
      var savedTheme = localStorage.getItem("safekit_theme");
      if (savedTheme === "light" || savedTheme === "dark") state.theme = savedTheme;
      else state.theme = (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
      var savedLang = localStorage.getItem("safekit_lang");
      if (savedLang === "ko" || savedLang === "en" || savedLang === "ja") state.lang = savedLang;
      else {
        var nav = (navigator.language || "ko").toLowerCase();
        state.lang = nav.indexOf("ja") === 0 ? "ja" : (nav.indexOf("ko") === 0 ? "ko" : (nav.indexOf("en") === 0 ? "en" : "ko"));
      }
    } catch (e) { state.theme = "light"; state.lang = "ko"; }
    document.documentElement.setAttribute("data-theme", state.theme);

    // Restore syncable local prefs
    try {
      state.plusPreview = lsGet("safekit_plus_preview") === "1";
      var savedNotify = lsGet("safekit_notify");
      if (savedNotify) {
        var n = JSON.parse(savedNotify);
        if (n && typeof n === "object") {
          state.notify.enabled = !!n.enabled;
          state.notify.email = typeof n.email === "string" ? n.email : "";
        }
      }
      var savedHist = lsGet("safekit_history");
      if (savedHist) {
        var harr = JSON.parse(savedHist);
        if (Array.isArray(harr)) state.auth.history = harr.slice(0, 20);
      }
      var savedToken = lsGet("safekit_token");
      if (savedToken) state.auth.token = savedToken;
    } catch (e) {}

    var hash = (location.hash || "").replace("#", "");
    state.tab = ["scam", "terms", "files"].indexOf(hash) !== -1 ? hash : "scam";

    bindEvents();
    applyI18n();
    setTab(state.tab, true);
    renderScam();
    renderTerms();
    renderFiles();
    renderSponsor();
    renderAuthHeader();
    updateAuthDialogView();
    renderHistory();
    renderOcr("scam");
    renderOcr("terms");
    initPwa();
    consumeAuthHash();
    bootstrapAuth();
    initVip();

    // 같은 문서에서 #terms·#files 해시가 바뀌어도 탭이 따라 바뀌게
    window.addEventListener("hashchange", function () {
      var h = (location.hash || "").replace("#", "");
      if (["scam", "terms", "files"].indexOf(h) !== -1) setTab(h, true);
    });

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("/sw.js").catch(function () {});
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
