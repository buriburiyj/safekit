/* SafeKit detection rules & sample data (shared by local engine + UI) */
(function () {
  var L = function (ko, en, ja) { return { ko: ko, en: en, ja: ja }; };

  /* ---------------------------------------------------------------- *
   *  URL intelligence
   * ---------------------------------------------------------------- */
  var SHORTENERS = [
    "bit.ly", "tinyurl.com", "goo.gl", "t.co", "is.gd", "buff.ly", "ow.ly", "cutt.ly",
    "rebrand.ly", "shorturl.at", "rb.gy", "s.id", "u.nu", "v.gd", "clck.ru", "qps.ru",
    "me2.do", "han.gl", "vo.la", "buly.kr", "lrl.kr", "asq.kr", "twitt.kr", "url.kr",
    "kko.to", "naver.me", "linktr.ee", "bit.do", "adf.ly", "t.ly", "shrtco.de", "bl.ink"
  ];

  var FREE_TLDS = ["tk", "ml", "ga", "cf", "gq"];
  var SUSPICIOUS_TLDS = [
    "xyz", "top", "click", "icu", "buzz", "club", "live", "work", "link", "loan", "win",
    "vip", "cc", "cyou", "rest", "sbs", "cam", "monster", "lol", "quest", "bar", "cfd",
    "pw", "shop", "store", "online", "site", "website", "best", "life", "today", "space",
    "fun", "kim"
  ];
  // Regular-looking TLDs that are fine on their own
  var TRUSTED_TLDS = ["com", "net", "org", "co.kr", "go.kr", "or.kr", "ac.kr", "re.kr", "kr", "go.jp", "co.jp", "or.jp", "ne.jp", "ac.jp", "gov", "edu", "io", "dev", "app", "me", "jp"];

  // Brand tokens: if the hostname carries one of these but is not one of the official
  // domains (or a subdomain of one), it is treated as a look-alike / impersonation.
  var BRANDS = [
    { name: "CJ대한통운", re: /cjlogis|cj-logis|cjdaehan|daehantongun/, ok: ["cjlogistics.co.kr", "cjlogistics.com"] },
    { name: "우체국", re: /koreapost|epost/, ok: ["koreapost.go.kr", "epost.go.kr"] },
    { name: "KB", re: /(^|[.-])kb([.-]|$)|kbstar|kbbank|kbcard|kookmin/, ok: ["kbstar.com", "kbbank.com", "kbcard.com", "kbfg.com", "kbinsure.co.kr"] },
    { name: "신한", re: /shinhan/, ok: ["shinhan.com", "shinhancard.com", "shinhanbank.net"] },
    { name: "우리", re: /woori/, ok: ["wooribank.com", "wooricard.com", "wooricapital.com", "wooriam.com", "woori.com"] },
    { name: "하나", re: /hanabank|hanacard|hana1q/, ok: ["hanabank.com", "hanacard.co.kr", "hanacard.com", "hana1q.com"] },
    { name: "농협", re: /nonghyup|nhcard|nhbank/, ok: ["nonghyup.com", "nhcard.co.kr", "nhbank.com", "nonghyupbank.co.kr"] },
    { name: "기업은행", re: /(^|[.-])ibk([.-]|$)/, ok: ["ibk.co.kr"] },
    { name: "토스", re: /(^|[.-])toss([.-]|$)|tossbank|tossface/, ok: ["toss.im", "tossbank.co.kr", "tosspayments.com"] },
    { name: "카카오", re: /kaka[o0]|kcakao/, ok: ["kakao.com", "kakaocorp.com", "kakao.co.kr", "kakaoenterprise.com", "kakaopay.com", "kakaobank.com"] },
    { name: "네이버", re: /naver/, ok: ["naver.com", "naver.me", "naver.net", "navercorp.com"] },
    { name: "쿠팡", re: /coupang/, ok: ["coupang.com", "coupangcorp.com"] },
    { name: "정부·공공기관", re: /(^|[.-])(nts|fss|nps|spo|hometax)([.-]|$)|police|prosecut|gove?rnment|minwon24|govkr|korea\.go|gokr/, ok: ["gov.kr", "korea.kr", "nts.go.kr", "fss.or.kr", "police.go.kr", "spo.go.kr", "hometax.go.kr", "nhis.or.kr", "nps.or.kr", "law.go.kr", "minwon24.go.kr", "molit.go.kr", "moef.go.kr", "mohw.go.kr", "mfds.go.kr"] },
    { name: "PayPal", re: /paypal/, ok: ["paypal.com", "paypal.me"] },
    { name: "Amazon", re: /amazon|amzn/, ok: ["amazon.com", "amazon.co.jp", "amazon.co.uk", "amazon.de", "aws.amazon.com"] },
    { name: "Apple", re: /apple|icloud/, ok: ["apple.com", "icloud.com", "apple.co"] },
    { name: "Netflix", re: /netflix/, ok: ["netflix.com"] },
    { name: "Google", re: /google|gmail|youtube/, ok: ["google.com", "google.co.kr", "google.co.jp", "gmail.com", "youtube.com", "youtu.be", "googleapis.com"] },
    { name: "Microsoft", re: /microsoft|outlook|office365|onedrive/, ok: ["microsoft.com", "microsoftonline.com", "live.com", "outlook.com", "office.com", "office365.com", "onedrive.com"] },
    { name: "Meta", re: /instagram|facebook|whatsapp/, ok: ["instagram.com", "facebook.com", "whatsapp.com", "meta.com"] },
    { name: "Telegram", re: /telegram/, ok: ["telegram.org", "t.me"] },
    { name: "GitHub", re: /github/, ok: ["github.com", "github.io", "githubusercontent.com"] },
    { name: "가상자산 거래소", re: /upbit|bithumb|binance|coinbase|bybit|okx/, ok: ["upbit.com", "bithumb.com", "binance.com", "coinbase.com", "bybit.com", "okx.com"] }
  ];

  // Homoglyph normalisation map for spotting paypa1 / kaka0 / g00gle style look-alikes
  var HOMOGLYPHS = [
    [/0/g, "o"], [/1/g, "l"], [/3/g, "e"], [/5/g, "s"], [/7/g, "t"], [/rn/g, "m"], [/vv/g, "w"], [/4/g, "a"]
  ];

  /* ---------------------------------------------------------------- *
   *  Scam phrase patterns (weighted, multi-language)
   * ---------------------------------------------------------------- */
  var SCAM_PATTERNS = [
    {
      id: "parcel", weight: 26, sev: "high",
      title: L("택배·소포 사칭 문구", "Fake delivery notice wording", "荷物・配達を装う文面"),
      desc: L("택배사가 주소 불일치·미수령·보관을 이유로 링크를 보내는 경우가 많아요. 운송장 번호로 공식 앱에서 직접 확인하세요.",
              "Scammers pose as couriers claiming an address problem or held parcel. Track it yourself in the courier's official app.",
              "住所不一致や保管を理由にリンクを送る手口です。送り状番号で公式アプリから確認しましょう。"),
      all: [
        /택배|소포|운송장|배송|parcel|package|delivery|courier|shipment|荷物|お荷物|配達|再配達/i,
        /미수령|주소.{0,8}(불일치|오류|확인|변경|잘못)|보관\s*(중|기간|중입니다)|반송|재발송|배송\s*(보류|실패|지연|중단)|주소\s*확인|address\s*(mismatch|issue|incorrect|problem|verification)|unclaimed|held at|on hold|returned to sender|redeliver|parcel.*(hold|return)|不在|住所.{0,8}(不一致|確認|不明)|保管中|返送|再配達/i
      ]
    },
    {
      id: "wedding", weight: 22, sev: "medium",
      title: L("모바일 청첩장·부고장 사칭", "Fake mobile invitation / obituary", "モバイル招待状・訃報の偽リンク"),
      desc: L("지인을 사칭한 청첩장·부고장 링크는 개인정보 탈취에 자주 악용돼요. 아는 사람이면 직접 전화로 확인하세요.",
              "Fake wedding or funeral links sent in a friend's name often steal personal data. Confirm by phone with someone you know.",
              "知人をかたる招待状・訃報リンクは個人情報の窃取に悪用されます。電話で本人に確認しましょう。"),
      all: [
        /청첩장|부고|부고장|장례|조의|결혼식|돌잔치|invitation|wedding|funeral|obituary|結婚式|招待状|訃報|葬儀|ご祝儀/i,
        /링크|초대|열람|확인|보내|클릭|모바일|link|view|click|open|invite|リンク|確認|招待|開く/i
      ]
    },
    {
      id: "agency", weight: 28, sev: "high",
      title: L("검찰·경찰·금감원 사칭", "Impersonating police / prosecutors / regulators", "検察・警察・金融当局をかたる文面"),
      desc: L("수사기관·정부기관은 문자 링크로 계좌 동결이나 출석을 요구하지 않아요. 해당 기관 대표번호로 직접 확인하세요.",
              "Police, prosecutors and regulators never ask for account freezes or appearance through a text link. Call the agency's official number.",
              "捜査機関や行政機関がSMSのリンクで口座凍結や出頭を求めることはありません。公式番号に電話して確認しましょう。"),
      all: [
        /검찰|경찰|지검|지청|금감원|금융감독원|국세청|법원|우체국|정부|행정안전부|금융결제원|건강보험공단|국민연금|세무서|prosecut|police|tax|government|court|post office|検察|警察|裁判所|国税|政府|税務署|保健所/i,
        /조사|출석|소환|계좌\s*(동결|압류|정지|이체)|동결|압수|수사|체납|납부|환급|지급|명령|통지|벌금|과태료|investigat|summons|freeze|seiz|warrant|fine|unpaid|outstanding|差押|口座.{0,8}(凍結|停止)|召喚|調査|納付|還付|命令|通知/i
      ]
    },
    {
      id: "card", weight: 24, sev: "high",
      title: L("카드 해외결제·승인 사칭", "Fake card / overseas charge alert", "カード海外決済・承認の偽通知"),
      desc: L("카드사는 결제 취소를 위해 문자 링크로 앱 설치나 개인정보 입력을 요구하지 않아요. 카드사 공식 앱·대표번호로 확인하세요.",
              "Card issuers don't ask you to install apps or enter details through a text link to cancel a charge. Check the official app or call the number on your card.",
              "カード会社が取り消しのためにSMSリンクからアプリ導入や個人情報入力を求めることはありません。公式アプリ・番号で確認しましょう。"),
      all: [
        /해외\s*결제|카드\s*(승인|결제|사용)|승인\s*내역|부정\s*결제|미결제|결제\s*내역|unrecognized\s+(charge|transaction)|card\s+(was\s+|has\s+been\s+)?(charged|used|approved)|suspicious\s+transaction|unauthorized\s+(charge|transaction)|海外決済|カード.{0,8}(承認|利用|決済)|身に覚えのない/i,
        /취소|확인|신청|문의|클릭|결제|승인|정지|cancel|verify|confirm|dispute|click|charge|停止|確認|取り消し|取消/i
      ]
    },
    {
      id: "subsidy", weight: 20, sev: "medium",
      title: L("정부지원금·환급금 사칭", "Fake subsidy / refund notice", "給付金・還付金を装う文面"),
      desc: L("지원금·환급금 안내는 공공기관 공식 홈페이지(gov.kr 등)에서만 확인하세요. 선착순·마감을 운운하는 링크는 위험해요.",
              "Check subsidies and refunds only on official government sites. Links that pressure you with 'first come' or 'expires soon' are risky.",
              "給付金・還付金は公的機関の公式サイトだけで確認しましょう。「先着・期限」を急かすリンクは危険です。"),
      all: [
        /지원금|지원\s*대상|민생|재난지원|보조금|환급금|환급|장려금|수당|포인트\s*소멸|지원\s*사업|subsidy|grant|stimulus|refund|benefit|allowance|給付金|補助金|支援金|還付/i,
        /신청|지급|확인|대상자|마감|선착순|클릭|링크|소멸|claim|apply|eligible|click|expire|申し込み|受取|対象|期限|クリック/i
      ]
    },
    {
      id: "investment", weight: 24, sev: "medium",
      title: L("리딩방·고수익 알바·투자 권유", "Trading group / easy-money / investment bait", "投資勧誘・高収入副業の勧誘"),
      desc: L("수익 보장, 리딩방, 클릭 알바는 대부분 보이스피싱·투자사기로 이어져요. '원금 보장·고수익'은 거의 100% 사기예요.",
              "Guaranteed returns, trading groups and click-for-pay jobs usually lead to investment or voice phishing scams.",
              "元本保証や高収益、投資グループ、簡単バイトは投資詐欺・特殊詐欺につながりがちです。"),
      all: [
        /리딩방|리딩\s*룸|주식\s*(리딩|추천|고수)|고수익|단기\s*(알바|아르바이트)|부업|재택\s*알바|클릭\s*알바|수익\s*보장|원금\s*보장|비트코인|가상화폐|코인\s*(투자|거래)|선물\s*거래|FX|투자\s*(권유|수익)|파트너\s*모집|investment|guaranteed\s+(return|profit)|work from home|part[- ]time.{0,20}(high|earn)|crypto|bitcoin|forex|trading\s+(group|signal)|高収入|投資|副業|仮想通貨|絶対儲かる/i,
        /알바|아르바이트|수익|보장|고수|리딩|투자|입금|가입|상담|앱|링크|클릭|earn|income|return|profit|join|sign up|deposit|consult|invest|link|click|儲|稼|投資|登録|相談/i
      ]
    },
    {
      id: "account", weight: 22, sev: "medium",
      title: L("계정 정지·본인인증 유도", "Account suspension / re-verify bait", "アカウント停止・本人確認の誘導"),
      desc: L("계정이 정지됐다며 로그인·비밀번호·본인인증을 요구하는 링크는 대표적인 피싱 수법이에요. 앱을 직접 열어 확인하세요.",
              "Messages claiming your account will be suspended unless you verify are a classic phishing lure. Open the app yourself instead.",
              "アカウント停止を理由にログインや本人確認へ誘導するのは典型的なフィッシングです。アプリを直接開いて確認しましょう。"),
      all: [
        /계정.{0,8}(정지|차단|잠김|해지|삭제|도용|확인)|비밀번호.{0,8}(변경|재설정|확인|만료)|본인\s*인증|접속\s*차단|이용\s*(제한|정지)|로그인.{0,6}(필요|확인|재시도)|account\s+(will be\s+|has been\s+)?(suspended|locked|closed|deactivated)|verify\s+your\s+account|unusual\s+(login|activity)|password\s+(expired|reset)|confirm\s+your\s+identity|アカウント.{0,8}(停止|ロック|削除)|本人確認|パスワード.{0,8}(変更|再設定|期限)/i,
        /링크|클릭|확인|로그인|인증|입력|변경|link|click|verify|login|log in|confirm|update|リンク|確認|ログイン|認証|入力/i
      ]
    },
    {
      id: "credentials", weight: 28, sev: "high",
      title: L("비밀번호·인증번호·계좌번호 요구", "Asking for password / OTP / account details", "暗証番号・認証番号・口座番号の要求"),
      desc: L("어떤 기관도 비밀번호·인증번호·보안카드 번호를 문자로 물어보지 않아요. 알려주는 순간 돈이 빠져나갈 수 있어요.",
              "No legitimate organisation asks for passwords, OTP codes or card security codes by text. Sharing them can drain your account.",
              "正当な機関がパスワードや認証番号、カード暗証番号をSMSで尋ねることはありません。"),
      all: [
        /계좌\s*번호|계좌번호|비밀번호|비밀\s*번호|OTP|인증\s*번호|인증번호|보안\s*카드|보안카드|주민\s*(등록)?번호|카드\s*번호|CVC|체크카드|신용카드\s*정보|password|passcode|\bPIN\b|verification\s+code|one[- ]time\s+code|card\s+number|account\s+number|口座番号|暗証番号|認証番号|カード番号/i,
        /알려|입력|전송|보내|확인|적어|reply|send|tell|enter|provide|share|type|教えて|入力|送信|伝えて/i
      ],
      none: /입력하지\s*마|알려주지\s*마|알려주면\s*안|절대.{0,6}알려|do not (share|give|tell)|never (share|give|tell)|don'?t (share|give|tell)|教えないで|入力しないで/i
    },
    {
      id: "remote_app", weight: 24, sev: "high",
      title: L("앱 설치·원격제어 요구", "Asking to install an app / remote access", "アプリ導入・遠隔操作の要求"),
      desc: L("출처를 알 수 없는 앱이나 원격제어 앱(팀뷰어·애니데스크 등)을 설치하면 휴대폰이 그대로 넘어가요. 절대 설치하지 마세요.",
              "Installing an unknown app or remote-control tool (TeamViewer, AnyDesk, etc.) hands your phone over to the scammer. Never install it.",
              "出所不明のアプリや遠隔操作アプリ（TeamViewer・AnyDeskなど）を入れさせると、端末を乗っ取られます。"),
      all: [
        /앱\s*(설치|다운로드)|원격\s*(지원|제어|접속)|팀뷰어|애니데스크|anydesk|teamviewer|quicksupport|\.apk|설치\s*후|install\s+(the\s+|this\s+)?app|remote\s+(support|access|control)|remote\s+desktop|アプリ.{0,8}(インストール|ダウンロード)|遠隔操作/i,
        /설치|다운로드|링크|클릭|확인|접속|install|download|link|click|confirm|access|インストール|ダウンロード|リンク|確認/i
      ]
    },
    {
      id: "prize", weight: 14, sev: "medium",
      title: L("경품·당첨·무료 증정 미끼", "Prize / giveaway bait", "懸賞・当選・無料プレゼントの餌"),
      desc: L("당첨 축하·무료 증정 문자는 개인정보나 결제 정보를 받아내는 미끼인 경우가 많아요. 신청한 적이 없다면 무시하세요.",
              "Congratulations-you-won texts are often bait for personal or payment details. Ignore them if you never entered.",
              "当選や無料プレゼントの通知は個人情報や決済情報を抜き取る餌のことが多いです。"),
      all: [
        /경품|당첨|기프티콘|무료\s*(증정|제공|체험)|당첨\s*축하|you('ve| have)?\s+won|winner|congratulations|claim\s+your\s+(prize|gift)|free\s+gift|giveaway|当選|プレゼント|無料.{0,8}(もらえる|配布)/i,
        /확인|클릭|입력|신청|받기|열기|claim|click|verify|open|confirm|receive|受取|クリック|入力|申請/i
      ]
    },
    {
      id: "urgency", weight: 8, sev: "low",
      title: L("시간 압박·긴급 표현", "Urgency pressure wording", "時間を迫る表現"),
      desc: L("'24시간 안에', '오늘까지' 같은 표현으로 생각할 틈을 주지 않으려는 수법이에요. 급하다고 느껴질수록 한 번 멈추세요.",
              "Phrases like 'within 24 hours' or 'today only' are used to stop you from thinking. The more urgent it feels, the more you should pause.",
              "「24時間以内」「本日中」など、考える暇を与えないための常套手段です。"),
      all: [
        /긴급|즉시|오늘\s*(안에|까지)|내일\s*까지|24시간\s*(?:이내|내|안)|기한\s*(만료|임박)|마감\s*임박|최후\s*통보|소멸|바로\s*(확인|클릭)|지금\s*(확인|클릭|취소|신청)|서둘러|immediate(ly)?|urgent|final\s+(notice|warning)|act\s+now|within\s+24\s*hours|expires?\s+(today|soon)|last\s+chance|今日中|今すぐ|緊急|期限が切れ|最終通知|本日中|24時間\s*(?:以内|内)/i
      ]
    },
    {
      id: "secrecy", weight: 16, sev: "medium",
      title: L("비밀 유지·통화 금지 요구", "Asks you to keep it secret", "秘密保持・通話禁止の要求"),
      desc: L("'가족에게도 말하지 마세요', '통화하지 마세요'는 가족·은행의 제지를 막으려는 전형적인 수법이에요.",
              "'Don't tell anyone, not even family' is a classic trick to stop relatives or bank staff from intervening.",
              "「家族にも言わないで」「電話しないで」は、周囲の制止を防ぐ典型的な手口です。"),
      all: [
        /아무에게도|비밀로|가족에게도\s*말하지|통화\s*금지|혼자\s*처리|don'?t\s+tell|keep\s+(this\s+)?secret|do\s+not\s+tell\s+anyone|誰にも言わず|内緒/i
      ]
    }
  ];

  /* ---------------------------------------------------------------- *
   *  Scam sample texts
   * ---------------------------------------------------------------- */
  var SCAM_SAMPLES = {
    ko: [
      { key: "scam.ex.parcel", text: "[CJ대한통운] 고객님, 주소 불일치로 택배가 보관 중입니다. 24시간 내 확인하지 않으면 반송됩니다. https://cjlogis.top/abc123" },
      { key: "scam.ex.card", text: "[KB국민카드] 해외결제 승인 $89.99가 확인되었습니다. 본인이 아니라면 지금 취소 신청하세요. http://203.0.113.5/kb/cancel" },
      { key: "scam.ex.safe", text: "[쿠팡] 주문하신 상품이 오늘 도착 예정입니다. 배송 조회는 쿠팡 앱에서 확인하세요. https://www.coupang.com/vp/products/123456" }
    ],
    en: [
      { key: "scam.ex.parcel", text: "[CJ Logistics] Your parcel is on hold due to an address mismatch. Confirm within 24 hours or it will be returned: https://cjlogis.top/abc123" },
      { key: "scam.ex.card", text: "[KB Card] Unrecognized card charge of $89.99 was approved overseas. If this wasn't you, cancel now: http://203.0.113.5/kb/cancel" },
      { key: "scam.ex.safe", text: "[Coupang] Your order will arrive today. Check delivery status in the Coupang app: https://www.coupang.com/vp/products/123456" }
    ],
    ja: [
      { key: "scam.ex.parcel", text: "[CJ物流] 住所不一致のためお荷物を保管中です。24時間以内に確認しないと返送されます。https://cjlogis.top/abc123" },
      { key: "scam.ex.card", text: "[KBカード] 海外決済 89.99ドルの承認を確認しました。身に覚えのない場合は今すぐ取り消し：http://203.0.113.5/kb/cancel" },
      { key: "scam.ex.safe", text: "[Coupang] ご注文の商品は本日到着予定です。配送状況はアプリでご確認ください。https://www.coupang.com/vp/products/123456" }
    ]
  };

  /* ---------------------------------------------------------------- *
   *  Contract / terms toxic-clause rules
   * ---------------------------------------------------------------- */
  var TERMS_RULES = [
    {
      id: "auto", group: "billing", sev: "medium",
      title: L("자동결제·자동갱신", "Auto-charge / auto-renewal", "自動決済・自動更新"),
      desc: L("쓰지 않아도 기간이 지나면 자동으로 돈이 빠져나갈 수 있어요. 해지 방법과 해지 마감일을 확인하세요.",
              "Money can keep leaving your account unless you cancel in time. Check how and by when to cancel.",
              "使わなくても期限が過ぎると自動で引き落とされます。解約方法と期限を確認しましょう。"),
      re: /자동\s*(결제|갱신|연장|충전|이체|재결제)|자동으로\s*(결제|갱신|연장|이체|청구)|정기\s*(결제|구독)|구독\s*(자동|갱신|연장)|매월\s*자동|매달\s*자동|매월\s*지정된\s*결제일|auto[- ]?renew\w*|automatically\s+(charge|renew|billed)|renews?\s+automatically|recurring\s+(billing|charge)|自動更新|自動継続|自動引き落とし|自動課金|毎月自動/i
    },
    {
      id: "penalty", group: "billing", sev: "medium",
      title: L("위약금·해지 수수료", "Penalty / termination fee", "違約金・解約手数料"),
      desc: L("중도 해지에 돈이 드는 조항이에요. 위약금 비율과 면제 조건을 확인하세요.",
              "Cancelling early costs money. Check the amount and any waiver conditions.",
              "途中解約に費用がかかる条項です。金額と免除条件を確認しましょう。"),
      re: /위약금|해지\s*(수수료|비용|위약금)|중도\s*해지|조기\s*해지|최소\s*이용\s*(기간|개월)|약정\s*기간|early\s+termination\s+(fee|penalty)|termination\s+fee|cancellation\s+fee|違約金|中途解約|解約手数料/i,
      escalate: {
        re: /(?:[2-9]\d|\d{3,})\s*%|전액|전부|일체|과도|잔여\s*(기간|이용료)|총\s*이용료의|一切|全額/i,
        title: L("과도한 위약금·해지 수수료", "Excessive penalty / termination fee", "過大な違約金・解約手数料"),
        desc: L("해지하면 이용료의 상당 부분을 위약금으로 내야 해요. 소비자에게 부당하게 무거운 위약금은 다툼의 대상이 될 수 있어요.",
                "Cancelling would cost a large share of the fee. Excessively heavy penalties can be challenged by consumers.",
                "解約すると料金の大部分を違約金として取られます。消費者に一方的に重い違約金は問題になり得ます。")
      }
    },
    {
      id: "norefund", group: "refund", sev: "high",
      title: L("환불·청약철회 불가", "No refund / no cooling-off", "返金・クーリングオフ不可"),
      desc: L("결제 후에는 돈을 돌려받기 어려워요. 법으로 정한 청약철회권과 비교해 보세요.",
              "Once paid, getting your money back is hard. Compare this with your legal right to cancel.",
              "支払い後はお金を取り戻しにくい条項です。法律上のクーリングオフと比べてみましょう。"),
      re: /환불\s*(?:이|은|을)?\s*(?:불가|되지\s*않|할\s*수\s*없|거부|없)|환불하지\s*않|청약\s*철회\s*(?:불가|되지|제한)|청약철회를?\s*할\s*수\s*없|교환\s*(?:·\s*환불\s*)?불가|결제\s*취소\s*불가|반품\s*불가|비환불|환급하지\s*않|환불받을\s*수\s*없|반환하지\s*않|no\s+refunds?|non[- ]?refundable|not\s+refundable|refunds?\s+(are|is)\s+not\s+(available|possible|allowed)|no\s+returns|cannot\s+be\s+refunded|返金不可|返金いたしません|返金(?:は|が|も)?できません|払い戻し不可|返品不可|返品.{0,6}できません/i
    },
    {
      id: "privacy_third", group: "privacy", sev: "high",
      title: L("개인정보 제3자 제공", "Personal data shared with third parties", "個人情報の第三者提供"),
      desc: L("내 정보가 제휴사·외부 업체에 넘어갈 수 있는 조항이에요. 어떤 정보를 누구에게 주는지 확인하세요.",
              "Your data may be handed to partners or outside companies. Check what is shared and with whom.",
              "自分の情報が提携先や外部業者に渡る条項です。何を誰に渡すか確認しましょう。"),
      re: /제3자.{0,12}(제공|공유|이전|위탁)|개인정보.{0,24}(제공|공유|이전|넘길|넘겨)|제휴사.{0,20}(제공|공유)|마케팅\s*업체.{0,12}제공|third[- ]part(?:y|ies).{0,25}(share|provide|transfer)|share.{0,30}(personal|your)\s+(data|information).{0,20}third|第三者.{0,12}(提供|共有)|個人情報.{0,24}提供|提携先.{0,15}提供/i
    },
    {
      id: "privacy_marketing", group: "privacy", sev: "medium",
      title: L("마케팅·광고성 정보 활용", "Marketing / promotional use", "マーケティング・広告配信への利用"),
      desc: L("내 정보가 광고·홍보 발송에 쓰일 수 있어요. 수신 거부·동의 철회 방법을 확인하세요.",
              "Your data may be used for ads and promotions. Check how to opt out or withdraw consent.",
              "情報が広告・宣伝の送付に使われることがあります。配信停止・同意撤回の方法を確認しましょう。"),
      re: /마케팅.{0,12}(활용|제공|동의|이용|발송)|광고성\s*정보|홍보.{0,12}(발송|제공|활용)|이벤트.{0,10}(안내|정보).{0,10}(발송|제공)|marketing\s+(purposes|messages|emails|partners)|promotional\s+(messages|emails|communications)|for\s+marketing|マーケティング|広告配信|プロモーション/i
    },
    {
      id: "liability", group: "liability", sev: "high",
      title: L("일방적 책임 면제", "One-sided liability waiver", "一方的な免責"),
      desc: L("상대방의 잘못에도 책임을 지지 않는다는 조항이에요. 과도하게 넓으면 무효가 될 수 있어요.",
              "This clause excuses the other side from responsibility. If it's overly broad it can be void.",
              "相手側の落ち度でも責任を負わないという条項です。広すぎる免責は無効になることがあります。"),
      re: /책임을\s*(?:지지\s*않|면제|부담하지\s*않)|책임이\s*면제|일체의?\s*책임|어떠한\s*책임도|손해.{0,12}책임.{0,8}(?:지지|없)|면책|보증하지\s*않|not\s+(?:be\s+)?liable|no\s+liability|not\s+responsible|disclaim(?:s|er)?\s+(?:all|any)?.*liability|免責|一切(?:の)?責任を負いません|責任を負いません|一切責任を負わない/i
    },
    {
      id: "jurisdiction", group: "dispute", sev: "high",
      title: L("관할 법원 지정", "Forced court jurisdiction", "管轄裁判所の指定"),
      desc: L("분쟁이 생기면 소비자에게 불리한 먼 법원에서 재판받게 될 수 있어요. 내 거주지 관할로 바꿀 수 있는지 확인하세요.",
              "Disputes could be heard in a court far from you. Ask whether your local court can be used instead.",
              "トラブルが起きたとき、消費者に不利な遠い裁判所になることがあります。居住地の管轄に変えられるか確認しましょう。"),
      re: /관할\s*법원|전속\s*관할|전속관할|회사\s*(?:의\s*)?소재지.{0,12}법원|법원을\s*관할|소재지를?\s*관할하는\s*법원|governing\s+law|exclusive\s+jurisdiction|jurisdiction\s+of\s+the\s+courts|courts?\s+(?:located\s+)?in\s+the\s+company|専属的合意管轄|管轄裁判所|専属管轄|会社所在地.{0,10}裁判所/i
    },
    {
      id: "damages", group: "liability", sev: "high",
      title: L("손해배상·위약벌 조항", "Broad damages / penalty clause", "損害賠償・違約罰の条項"),
      desc: L("손해배상 범위가 넓게 정해져 있어요. 배상 상한이나 위약금 액수가 정해져 있는지 확인하세요.",
              "The damages clause is broad. Check whether there is a cap or a fixed amount.",
              "損害賠償の範囲が広く設定されています。上限や金額の定めがあるか確認しましょう。"),
      re: /손해를\s*(?:배상|보전)|배상(?:할|하여야\s*할)\s*(?:책임|의무)|일체의?\s*손해.{0,10}(?:배상|부담)|손해\s*배상\s*(?:예정|액)|예정\s*배상|위약벌|indemnif\w*|liable\s+for\s+(?:any\s+|all\s+)?(?:damages|loss)|liquidated\s+damages|損害を賠償|損害賠償(?:額|予定)|一切の損害を賠償/i
    },
    {
      id: "confidentiality", group: "work", sev: "medium",
      title: L("비밀유지·경업금지", "Confidentiality / non-compete", "秘密保持・競業避止"),
      desc: L("퇴사·해지 뒤에도 오랫동안 제한을 받거나 큰 배상 위험이 생길 수 있어요. 기간과 범위를 확인하세요.",
              "Restrictions may continue long after you leave, with big penalty risks. Check the period and scope.",
              "退職・解約後も長期間の制限や高額賠償のリスクがあります。期間と範囲を確認しましょう。"),
      re: /비밀\s*유지|비밀을\s*(?:지켜야|누설하지|유지)|기밀\s*유지|기밀을\s*누설|영업비밀|경업\s*금지|겸업\s*금지|전직\s*금지|퇴사\s*후.{0,20}(?:제한|금지|누설|비밀)|confidential(?:ity)?|trade\s+secret|non[- ]?compete|non[- ]?disclosure|\bNDA\b|秘密保持|営業秘密|競業避止|守秘義務/i
    },
    {
      id: "suspend", group: "service", sev: "medium",
      title: L("일방적 정지·약관 변경", "Unilateral suspension / term changes", "一方的な停止・規約変更"),
      desc: L("상대방이 일방적으로 계정을 정지하거나 조건을 바꿀 수 있는 조항이에요. 통지 방법을 확인하세요.",
              "The other side can suspend your account or change terms unilaterally. Check how they must notify you.",
              "相手が一方的にアカウントを停止したり条件を変更できる条項です。通知方法を確認しましょう。"),
      re: /(?:사전\s*통지\s*없이|통지\s*없이|임의로).{0,15}(?:변경|정지|해지|삭제|제한)|이용을\s*(?:정지|제한|해지)|계정을?\s*(?:정지|삭제|해지|제한)|약관을?\s*(?:변경|개정)할\s*수|내용을?\s*변경할\s*수\s*있|without\s+(?:prior\s+)?notice.{0,25}(?:change|suspend|terminate)|(?:change|modify).{0,35}(?:at\s+any\s+time|without\s+(?:prior\s+)?notice)|suspend.{0,20}(?:any\s+time|without\s+notice)|terminate.{0,20}(?:any\s+time|without\s+notice)|予告なく.{0,20}(?:変更|停止|削除)|利用を停止|アカウント.{0,10}(?:停止|削除)/i
    },
    {
      id: "arbitration", group: "dispute", sev: "medium",
      title: L("강제 중재·비용 부담", "Forced arbitration / fee shifting", "強制仲裁・費用負担"),
      desc: L("소송 대신 중재로만 해결해야 하거나 상대방 비용까지 부담하게 될 수 있어요.",
              "You may be forced into arbitration or made to pay the other side's costs.",
              "訴訟ではなく仲裁のみで解決させられたり、相手の費用まで負担させられることがあります。"),
      re: /중재\s*(?:기관|조항|로\s*해결|에\s*따라)|소송\s*비용.{0,10}부담|변호사\s*비용.{0,10}부담|분쟁\s*비용.{0,10}부담|arbitration|attorney'?s?\s+fees|弁護士費用|仲裁/i
    },
    {
      id: "wage", group: "work", sev: "high",
      title: L("급여 공제·수당 미지급", "Wage deduction / unpaid allowances", "給与控除・手当未払い"),
      desc: L("급여를 깎거나 수당·보험을 빼는 조항이에요. 최저임금·근로기준법상 권리인지 확인하세요.",
              "This clause cuts pay or drops allowances/insurance. Check it against minimum-wage and labour-law rights.",
              "給与を減らしたり手当・保険を抜く条項です。最低賃金や労働法上の権利か確認しましょう。"),
      re: /급여(?:에서|를)?\s*(?:공제|차감|삭감)|임금(?:에서|을)?\s*(?:공제|차감)|수당.{0,10}(?:미지급|지급하지\s*않|지급하지\s*않는다|없|지급할\s*수\s*없)|연장\s*근로.{0,12}(?:수당|임금).{0,8}(?:없|미지급|지급하지)|연장근로수당.{0,10}(?:없|미지급|지급하지)|주휴\s*수당.{0,10}(?:없|미지급)|4대\s*보험.{0,8}(?:미가입|가입하지\s*않|면제)|최저\s*임금.{0,15}(?:미만|감액|90|80|이하|지급할\s*수)|수습\s*기간.{0,25}(?:최저임금|감액|90|80)|벌금|지각.{0,10}(?:공제|벌금)|무급\s*(?:휴가|교육)|deduct(?:ion|ed)?\s+from\s+(?:your\s+)?(?:wage|salary|pay)|unpaid\s+overtime|no\s+overtime\s+pay|fine\s+of|minimum\s+wage.{0,20}(?:90|80|less|below|reduc)|probation.{0,30}minimum\s+wage|給与から控除|給料から控除|残業代を支払わない|最低賃金.{0,15}(?:90|80|下回|減額)|試用期間.{0,20}最低賃金|罰金/i
    }
  ];

  /* ---------------------------------------------------------------- *
   *  Contract / terms sample texts
   * ---------------------------------------------------------------- */
  var TERMS_SAMPLES = {
    ko: [
      {
        key: "terms.ex.work",
        text: [
          "제1조 (근로계약 기간) 본 계약의 기간은 2026년 1월 1일부터 6월 30일까지로 한다.",
          "제2조 (수습 기간) 수습 기간 3개월 동안에는 최저임금의 90%를 지급할 수 있다.",
          "제3조 (급여 공제) 지각·결근 시에는 1회당 10,000원의 벌금을 급여에서 공제한다.",
          "제4조 (연장근로) 사용자가 요청하는 연장근로에 대해서는 연장근로수당을 지급하지 않는다.",
          "제5조 (4대보험) 근로자는 희망하는 경우에 한하여 4대보험에 가입할 수 있다.",
          "제6조 (손해배상) 근로자의 귀책사유로 회사에 손해가 발생한 경우 근로자는 일체의 손해를 배상한다.",
          "제7조 (비밀유지) 근로자는 재직 중은 물론 퇴사 후 3년간 회사의 영업비밀을 누설하여서는 아니 된다."
        ].join("\n")
      },
      {
        key: "terms.ex.sub",
        text: [
          "제1조 (목적) 본 약관은 회사가 제공하는 유료 구독 서비스의 이용 조건을 정한다.",
          "제2조 (자동결제) 이용료는 매월 지정된 결제일에 자동으로 결제되며, 이용자가 해지하지 않는 한 매월 자동 갱신된다.",
          "제3조 (환불) 이용자는 결제 후 어떠한 경우에도 환불받을 수 없으며, 중도 해지 시 잔여 기간의 이용료는 반환하지 않는다.",
          "제4조 (위약금) 약정 기간 내 중도 해지하는 경우 총 이용료의 50%를 위약금으로 부과한다.",
          "제5조 (개인정보) 회사는 이용자의 개인정보를 제휴사 및 마케팅 업체에 제공할 수 있으며, 이용자는 이에 동의한 것으로 본다.",
          "제6조 (책임의 한계) 회사는 서비스 이용으로 발생한 일체의 손해에 대해 책임을 지지 않는다.",
          "제7조 (관할) 본 약관과 관련된 분쟁은 회사 소재지를 관할하는 법원을 전속관할 법원으로 한다.",
          "제8조 (약관 변경) 회사는 사전 통지 없이 약관 내용을 변경할 수 있으며, 변경 후 계속 이용하면 동의한 것으로 본다."
        ].join("\n")
      },
      {
        key: "terms.ex.trade",
        text: [
          "[중고 거래 안내]",
          "· 상품은 선입금 후 발송되며, 입금 후에는 단순 변심에 의한 환불이 불가합니다.",
          "· 거래가 성사된 후 발생하는 모든 문제에 대해 판매자는 책임을 지지 않습니다.",
          "· 계좌이체만 가능하며, 거래 중개 수수료는 구매자 부담입니다.",
          "· 미성년자와의 거래는 보호자 동의가 필요합니다.",
          "· 상품 상태는 사진과 다를 수 있으며, 자세한 내용은 판매자에게 문의해 주세요."
        ].join("\n")
      }
    ],
    en: [
      {
        key: "terms.ex.work",
        text: [
          "1. Term: This agreement runs from January 1 to June 30, 2026.",
          "2. Probation: During the 3-month probation period, the wage may be paid at 90% of the minimum wage.",
          "3. Deductions: A fine of $10 will be deducted from your wage for each late arrival.",
          "4. Overtime: No overtime pay is provided for extra hours requested by the employer.",
          "5. Damages: The employee shall indemnify the company for any and all damages.",
          "6. Confidentiality: The employee shall keep all trade secrets confidential during employment and for 3 years after leaving."
        ].join("\n")
      },
      {
        key: "terms.ex.sub",
        text: [
          "1. Auto-renewal: The subscription renews automatically each month and your card is charged on the same date unless you cancel.",
          "2. Refunds: Fees paid are non-refundable under any circumstances, and no partial refund is given for early cancellation.",
          "3. Penalty: If you cancel during the 12-month term, an early termination fee equal to 50% of the total fee applies.",
          "4. Privacy: We may share your personal information with third-party partners for marketing purposes without further consent.",
          "5. Liability: The company is not liable for any loss arising from the use of the service.",
          "6. Jurisdiction: Any dispute shall be subject to the exclusive jurisdiction of the courts located in the company's headquarters.",
          "7. Changes: We may change these terms at any time without prior notice."
        ].join("\n")
      },
      {
        key: "terms.ex.trade",
        text: [
          "[Second-hand sale notice]",
          "- Payment is by bank transfer before shipping. Refunds are not available after payment for a change of mind.",
          "- The seller is not responsible for any problems that occur after the sale is completed.",
          "- Shipping fee is paid by the buyer. Meet-ups are available on weekends only.",
          "- Items are sold as-is; please check the photos carefully before buying."
        ].join("\n")
      }
    ],
    ja: [
      {
        key: "terms.ex.work",
        text: [
          "第1条（契約期間）本契約の期間は2026年1月1日から6月30日までとする。",
          "第2条（試用期間）試用期間3か月間は、最低賃金の90%を支給することがある。",
          "第3条（控除）遅刻・欠勤1回につき1,000円の罰金を給与から控除する。",
          "第4条（残業）使用者が求める時間外労働については、残業代を支払わない。",
          "第5条（損害賠償）従業員の故意・過失により会社に損害が生じた場合、従業員は一切の損害を賠償する。",
          "第6条（秘密保持）従業員は在職中のみならず退職後3年間、会社の営業秘密を漏らしてはならない。"
        ].join("\n")
      },
      {
        key: "terms.ex.sub",
        text: [
          "第1条（自動更新）本サービスは、解約しない限り毎月自動的に更新され、指定日にお客様のカードに自動課金されます。",
          "第2条（返金）お支払い済みの料金は、いかなる理由でも返金いたしません。中途解約による残りの料金の払い戻しも不可とします。",
          "第3条（違約金）12か月の契約期間中に中途解約する場合、総料金の50%を違約金として請求します。",
          "第4条（個人情報）当社はお客様の個人情報を第三者およびマーケティング会社に提供することがあります。",
          "第5条（免責）当社は、本サービスの利用により生じた一切の損害について責任を負いません。",
          "第6条（管轄）本規約に関する紛争は、当社所在地を管轄する裁判所を専属的合意管轄とします。",
          "第7条（変更）当社は予告なく本規約を変更することがあります。"
        ].join("\n")
      },
      {
        key: "terms.ex.trade",
        text: [
          "【中古取引のご案内】",
          "・お支払いは事前振込のみです。入金後の返金はできません。",
          "・取引完了後に発生したトラブルについて、出品者は一切責任を負いません。",
          "・送料は購入者の負担です。土日のみ手渡し可能です。",
          "・商品の状態は写真と異なる場合があります。よく確認のうえご購入ください。"
        ].join("\n")
      }
    ]
  };

  /* ---------------------------------------------------------------- *
   *  Sponsors (native slot, managed in one array)
   * ---------------------------------------------------------------- */
  var SPONSORS = [
    {
      id: "free-ai",
      url: "https://yjun-free-ai.pages.dev/",
      title: L("free-ai — 무료 AI API 레이더", "free-ai — Free AI API radar", "free-ai — 無料AI APIレーダー"),
      desc: L("매일 실측으로 확인한 무료 AI API와 모델 한도를 한 화면에서 비교해요.", "Compare free AI APIs and model limits, checked daily.", "毎日実測で確認した無料AI APIとモデル上限を比較。"),
      cta: L("둘러보기", "Open", "見る")
    }
  ];

  window.SAFEKIT_RULES = {
    SHORTENERS: SHORTENERS,
    FREE_TLDS: FREE_TLDS,
    SUSPICIOUS_TLDS: SUSPICIOUS_TLDS,
    TRUSTED_TLDS: TRUSTED_TLDS,
    BRANDS: BRANDS,
    HOMOGLYPHS: HOMOGLYPHS,
    SCAM_PATTERNS: SCAM_PATTERNS,
    SCAM_SAMPLES: SCAM_SAMPLES,
    TERMS_RULES: TERMS_RULES,
    TERMS_SAMPLES: TERMS_SAMPLES,
    SPONSORS: SPONSORS
  };
})();
