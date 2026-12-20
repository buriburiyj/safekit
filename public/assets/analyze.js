/* SafeKit local analysis engine — runs 100% in the browser, no network */
(function () {
  var R = window.SAFEKIT_RULES;
  var L = function (ko, en, ja) { return { ko: ko, en: en, ja: ja }; };

  function isOfficial(host, okList) {
    for (var i = 0; i < okList.length; i++) {
      var ok = okList[i];
      if (host === ok || (host.length > ok.length && host.slice(-ok.length - 1) === "." + ok)) return true;
    }
    return false;
  }

  function normalizeHost(host) {
    var h = host;
    for (var i = 0; i < R.HOMOGLYPHS.length; i++) h = h.replace(R.HOMOGLYPHS[i][0], R.HOMOGLYPHS[i][1]);
    return h;
  }

  /* ------------------------------------------------------------ URLs */
  function extractUrls(text) {
    var out = [], seen = {};
    function add(raw) {
      raw = raw.replace(/[.,;:!?)\]}'"»]+$/g, "");
      if (!raw) return;
      var href = /^https?:\/\//i.test(raw) ? raw : "http://" + raw;
      var u;
      try { u = new URL(href); } catch (e) { return; }
      if (!u.hostname || u.hostname.indexOf(".") === -1) return;
      var key = u.href;
      if (seen[key]) return;
      seen[key] = 1;
      out.push({
        raw: raw,
        href: href,
        host: u.hostname.toLowerCase().replace(/\.$/, ""),
        protocol: u.protocol,
        port: u.port,
        pathname: u.pathname || "",
        hasUserinfo: !!u.username || /^[a-z]+:\/\/[^/?#]*@/i.test(href)
      });
    }
    var re = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi, m;
    while ((m = re.exec(text))) add(m[0]);
    var bare = /(?:^|[\s(\[<"'「『（])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|kr|jp|io|dev|app|me|ly|gl|to|do|cc|xyz|top|click|icu|link|shop|store|site|online|info|biz|vip|club|live|work|buzz|pw|tk|ml|ga|cf|gq)(?:\/[^\s<>"'`]*)?)/gi;
    while ((m = bare.exec(text))) add(m[1]);
    return out;
  }

  function analyzeUrl(u) {
    var f = [];
    var host = u.host;
    var tld = host.split(".").pop();
    function push(id, weight, sev, title, desc, evidence) {
      f.push({ id: id, source: "url", weight: weight, sev: sev, title: title, desc: desc, evidence: evidence || host });
    }
    // 1. Shortened URL
    for (var i = 0; i < R.SHORTENERS.length; i++) {
      if (isOfficial(host, [R.SHORTENERS[i]])) {
        push("shortener", 22, "medium",
          L("단축 URL", "Shortened URL", "短縮URL"),
          L("단축 링크는 실제로 어디로 연결되는지 숨겨요. 누르기 전에 원래 주소를 알 수 없어요.",
            "A shortened link hides its real destination. You can't see where it leads before tapping.",
            "短縮リンクは本当の接続先を隠します。押す前に元のURLを確認できません。"),
          host + " 단축 주소");
        break;
      }
    }
    // 2. Raw IP host
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[?[0-9a-f:]+\]$/.test(host) && host.indexOf(":") !== -1) {
      push("ip", 34, "high",
        L("IP 주소로 직접 연결", "Direct IP address link", "IPアドレスへの直接接続"),
        L("정상 서비스는 도메인 이름을 써요. 숫자 IP 주소로 연결되는 링크는 서버를 숨기려는 경우가 많아요.",
          "Legitimate services use domain names. Links to a raw IP address often try to hide who runs the server.",
          "一般的なサービスはドメイン名を使います。数字のIPアドレス直行リンクはサーバーを隠す手口です。"));
    }
    // 3. Insecure HTTP
    if (u.protocol === "http:") {
      push("http", 8, "low",
        L("보안 연결(HTTPS) 아님", "Not HTTPS", "HTTPSではない"),
        L("입력한 정보가 암호화되지 않고 오갈 수 있는 주소예요.", "Anything typed on this page could travel unencrypted.", "入力情報が暗号化されずに送られる可能性があります。"));
    }
    // 4. Suspicious TLD
    if (R.FREE_TLDS.indexOf(tld) !== -1) {
      push("tld_free", 24, "medium",
        L("무료로 뿌리는 도메인(.tk/.ml 등)", "Free giveaway TLD", "無料配布ドメイン"),
        L("누구나 무료로 만들 수 있는 최상위 도메인이에요. 사기 사이트에 자주 쓰여요.",
          "Anyone can register this TLD for free. It is common in scam sites.", "誰でも無料で取得できるドメインで、詐欺サイトに多用されます。"),
        "." + tld);
    } else if (R.SUSPICIOUS_TLDS.indexOf(tld) !== -1) {
      push("tld", 18, "medium",
        L("비정상 최상위 도메인(." + tld + ")", "Unusual top-level domain (." + tld + ")", "不審なトップレベルドメイン（." + tld + "）"),
        L("사기·스팸 사이트에 자주 쓰이는 도메인이에요. 공식 서비스라면 공식 앱·검색으로 다시 확인하세요.",
          "This domain is often used by scam and spam sites. If it should be an official service, check through its official app or search.",
          "詐欺・スパムサイトに多用されるドメインです。公式サービスなら公式アプリや検索で再確認しましょう。"),
        "." + tld);
    }
    // 5. @ userinfo trick
    if (u.hasUserinfo) {
      push("at", 32, "high",
        L("@ 우회 링크", "@ user-info link trick", "@を使った偽装リンク"),
        L("주소 앞부분은 진짜 사이트처럼 보이지만, 실제로는 @ 뒤의 다른 주소로 연결돼요.",
          "The part before @ looks like a real site, but you are actually sent to the address after @.",
          "@より前は本物そっくりでも、実際の接続先は@の後ろの別サイトです。"));
    }
    // 6. Punycode
    if (host.indexOf("xn--") !== -1) {
      push("punycode", 26, "high",
        L("유니코드 위장 도메인", "Punycode look-alike domain", "Unicode偽装ドメイン"),
        L("비슷하게 생긴 다른 문자로 유명 사이트를 흉내 낼 수 있는 도메인이에요.",
          "This domain can imitate a well-known site using look-alike characters.", "そっくりの文字で有名サイトを装えるドメインです。"));
    }
    // 7. Homoglyph typosquat (kaka0.com, paypa1.com ...)
    var norm = normalizeHost(host);
    if (norm !== host) {
      for (var b = 0; b < R.BRANDS.length; b++) {
        var br = R.BRANDS[b];
        if (isOfficial(norm, br.ok) && !isOfficial(host, br.ok) && !isOfficial(norm, [host])) {
          push("typosquat", 36, "high",
            L("숫자·글자 바꿔치기 위장 도메인", "Look-alike domain (letters swapped for digits)", "文字を入れ替えた偽装ドメイン"),
            L("0을 O로, 1을 l로 바꿔 " + br.name + " 공식 주소처럼 보이게 만들었어요.",
              "It swaps letters for digits to look like the official " + br.name + " address.",
              "数字と文字を入れ替えて" + br.name + "の公式アドレスに見せかけています。"),
            norm + " ← " + host);
          return f;
        }
      }
    }
    // 8. Brand token on a non-official domain
    for (var k = 0; k < R.BRANDS.length; k++) {
      var brand = R.BRANDS[k];
      if (brand.re.test(host) && !isOfficial(host, brand.ok)) {
        push("brand", 34, "high",
          L("유명 브랜드·기관 사칭 의심", "Possible brand / agency impersonation", "有名ブランド・公的機関のなりすまし疑い"),
          L("‘" + brand.name + "’ 이름이 들어갔지만 공식 도메인이 아니에요. 택배·은행·기관을 사칭한 링크일 수 있어요.",
            "It contains the name “" + brand.name + "” but is not an official domain. It may be impersonating a courier, bank or agency.",
            "「" + brand.name + "」の名前を含みますが公式ドメインではありません。なりすましの可能性があります。"),
          host);
        break;
      }
    }
    // 9. Excessive subdomains
    var labels = host.split(".").length;
    if (labels >= 5 || host.length >= 42) {
      push("longhost", 6, "low",
        L("지나치게 긴 서브도메인", "Unusually long subdomain chain", "異常に長いサブドメイン"),
        L("주소 앞부분을 길게 늘어놓아 진짜 도메인을 눈으로 찾기 어렵게 만들었어요.",
          "The long subdomain chain makes it hard to spot the real domain.", "サブドメインを長く連ねて本当のドメインを見えにくくしています。"));
    }
    // 10. Random-looking long path
    if (u.pathname.length >= 28 && /\/[a-z0-9_-]{22,}/i.test(u.pathname)) {
      push("path", 6, "low",
        L("무작위로 긴 주소 경로", "Long random-looking path", "ランダムな長いパス"),
        L("짧게 줄인 개인 추적용 링크일 수 있어요. 출처를 모르면 누르지 마세요.",
          "This may be a personalized tracking link. Don't open it if you don't know the source.", "個人追跡用のリンクの可能性があります。"));
    }
    // 11. Odd port
    if (u.port && u.port !== "80" && u.port !== "443") {
      push("port", 8, "low",
        L("비표준 포트 사용", "Non-standard port", "標準外ポート"),
        L("일반 서비스가 쓰지 않는 번호의 포트로 연결돼요.", "It connects through a port that normal services don't use.", "一般サービスが使わないポート番号に接続します。"));
    }
    return f;
  }

  /* ------------------------------------------------------------ Scam text */
  function analyzeScam(text) {
    text = String(text || "").trim();
    if (!text) return null;
    var findings = [], seenIds = {};
    var urls = extractUrls(text);
    var urlFindingsCount = 0;
    urls.forEach(function (u) {
      var fs = analyzeUrl(u);
      urlFindingsCount += fs.length;
      fs.forEach(function (f) {
        var key = f.id + "|" + f.evidence;
        if (seenIds[key]) return;
        seenIds[key] = 1;
        f.url = u.href;
        findings.push(f);
      });
    });

    var textCount = 0;
    R.SCAM_PATTERNS.forEach(function (p) {
      if (p.none && p.none.test(text)) return;
      var ok = true;
      for (var i = 0; i < p.all.length; i++) { if (!p.all[i].test(text)) { ok = false; break; } }
      if (!ok) return;
      var m = p.all[0].exec(text);
      var ev = m ? text.slice(Math.max(0, m.index - 6), Math.min(text.length, m.index + m[0].length + 8)).replace(/\s+/g, " ").trim() : "";
      findings.push({ id: p.id, source: "text", weight: p.weight, sev: p.sev, title: p.title, desc: p.desc, evidence: ev });
      textCount++;
    });

    // Combination bonus: URL + multiple text red flags
    if (urlFindingsCount > 0 && textCount >= 2) {
      findings.push({
        id: "combo", source: "combo", weight: 6, sev: "low",
        title: L("위험한 조합 (링크 + 사칭 문구)", "Risky combination (link + bait wording)", "危険な組み合わせ（リンク＋誘導文）"),
        desc: L("사칭 문구와 링크가 함께 있으면 스미싱 가능성이 크게 올라가요.",
                "Bait wording together with a link sharply raises the chance this is smishing.",
                "誘導文とリンクがセットになっていると詐欺の可能性が大きく上がります。"),
        evidence: ""
      });
    }

    var score = 0;
    findings.forEach(function (f) { score += f.weight; });
    score = Math.min(100, score);
    var level = score >= 45 ? "danger" : (score >= 15 ? "caution" : "safe");
    var sevRank = { high: 0, medium: 1, low: 2 };
    findings.sort(function (a, b) { return (sevRank[a.sev] - sevRank[b.sev]) || (b.weight - a.weight); });
    var counts = { high: 0, medium: 0, low: 0 };
    findings.forEach(function (f) { counts[f.sev]++; });
    return { score: score, level: level, findings: findings, urls: urls.map(function (u) { return u.href; }), counts: counts };
  }

  /* ------------------------------------------------------------ Terms */
  function splitSentences(text) {
    var lines = String(text || "").replace(/\r/g, "").split(/\n+/);
    var out = [];
    lines.forEach(function (line) {
      var parts = line.split(/(?<=[.!?。！？])\s+/);
      parts.forEach(function (p) {
        var s = p.replace(/^[\s·•\-–—*]+/, "").trim();
        if (s.length >= 4) out.push(s);
      });
    });
    return out;
  }

  function analyzeTerms(text) {
    text = String(text || "").trim();
    if (!text) return null;
    var sents = splitSentences(text);
    var raw = [];
    sents.forEach(function (s, idx) {
      R.TERMS_RULES.forEach(function (rule) {
        var m = rule.re.exec(s);
        if (!m) return;
        var sev = rule.sev, title = rule.title, desc = rule.desc, ev = m[0];
        if (rule.escalate && rule.escalate.re.test(s)) {
          sev = "high"; title = rule.escalate.title; desc = rule.escalate.desc;
          var em = rule.escalate.re.exec(s);
          if (em) ev = m[0];
        }
        raw.push({
          ruleId: rule.id, group: rule.group || rule.id, sev: sev, title: title, desc: desc,
          sentence: s, start: m.index, end: m.index + m[0].length, index: idx, order: raw.length, evidence: ev
        });
      });
    });

    // Dedupe: within the same group + sentence, keep only the most severe
    var sevRank = { high: 0, medium: 1, low: 2 };
    var best = {};
    raw.forEach(function (f) {
      var key = f.group + "|" + f.index;
      if (!best[key] || sevRank[f.sev] < sevRank[best[key].sev] || (sevRank[f.sev] === sevRank[best[key].sev] && f.order < best[key].order)) best[key] = f;
    });
    var findings = Object.keys(best).map(function (k) { return best[k]; });
    findings.sort(function (a, b) { return (sevRank[a.sev] - sevRank[b.sev]) || (a.index - b.index) || (a.order - b.order); });

    // Build display snippets with a highlight window
    findings.forEach(function (f) {
      var s = f.sentence, MAX = 190;
      var ds = 0, de = s.length;
      if (s.length > MAX) {
        var mid = Math.floor((f.start + f.end) / 2);
        ds = Math.max(0, mid - Math.floor(MAX / 2));
        de = Math.min(s.length, ds + MAX);
        if (de - ds < MAX) ds = Math.max(0, de - MAX);
      }
      f.display = (ds > 0 ? "…" : "") + s.slice(ds, de) + (de < s.length ? "…" : "");
      f.markStart = Math.max(0, f.start - ds) + (ds > 0 ? 1 : 0);
      f.markEnd = Math.min(de - ds, f.end - ds) + (ds > 0 ? 1 : 0);
      f.short = s.slice(Math.max(0, f.start - 10), Math.min(s.length, f.end + 16));
    });

    var counts = { high: 0, medium: 0, low: 0 };
    findings.forEach(function (f) { counts[f.sev]++; });
    return { findings: findings, counts: counts, sentences: sents.length };
  }

  function uniqueCats(list, lang, max) {
    var seen = {}, names = [];
    list.forEach(function (f) {
      var t = f.title[lang] || f.title.ko;
      if (!seen[t]) { seen[t] = 1; names.push(t); }
    });
    return names.slice(0, max || 3).join(", ");
  }

  function buildTermSummary(result, lang, t) {
    var fs = result.findings;
    if (!fs.length) {
      return [t("terms.summary_l1_none"), t("terms.summary_l2_none"), t("terms.summary_l3_none")];
    }
    var high = fs.filter(function (f) { return f.sev === "high"; });
    var med = fs.filter(function (f) { return f.sev === "medium"; });
    var l1;
    if (high.length) l1 = t("terms.summary_l1_high").replace("{h}", high.length).replace("{cats}", uniqueCats(high, lang, 3));
    else l1 = t("terms.summary_l1_med").replace("{m}", med.length).replace("{cats}", uniqueCats(med, lang, 3));
    var top = fs[0];
    var snip = top.short.length > 52 ? top.short.slice(0, 52).trim() + "…" : top.short.trim();
    var l2 = t("terms.summary_l2_top").replace("{snip}", snip);
    return [l1, l2, t("terms.summary_l3_fix")];
  }

  window.SAFEKIT_ANALYZE = {
    extractUrls: extractUrls,
    analyzeScam: analyzeScam,
    analyzeTerms: analyzeTerms,
    buildTermSummary: buildTermSummary,
    splitSentences: splitSentences
  };
})();
