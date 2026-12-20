# SafeKit 🛡️

스미싱·사기 문자/링크 판별(사진·캡처 OCR 포함), 약관·계약서 독소조항 체크, 서버 업로드 0% 이미지 압축·EXIF 제거·PDF 합치기, PWA 설치 안내, 이메일·Google 로그인 설정 동기화를 한 곳에 모은 무료 생활 안전 웹앱입니다.

- **라이브**: https://yjun-safekit.pages.dev/
- **저장소**: https://github.com/buriburiyj/safekit
- **스택**: 순수 HTML/CSS/JS (프레임워크·외부 CDN 0개) + Cloudflare Pages Functions(`_worker.js`, 선택적 AI 프록시 1개)
- **언어**: 한국어 · English · 日本語
- **테마**: 라이트/다크 (설정 저장, 모바일 `100dvh`·`390×844` / 데스크톱 `1280×900` 대응)

## 3가지 핵심 기능

| 탭 | 기능 | 처리 위치 |
|---|---|---|
| 🛡️ 사기 판별 | URL 규칙(단축 URL, IP 직접 연결, 비정상 TLD, `@` 우회, 유니코드/숫자 바꿔치기, 브랜드·기관 사칭 도메인) + 한/영/일 스캠 문구 가중치 점수(0~100), 위험 사유, 카톡 공유용 문구 복사, 예시 3종, **📷 사진·캡처 올리기**(OCR → 자동 입력 → 즉시 판별) | 규칙 100% 브라우저 (0.01초), OCR만 선택적 `/api/ocr` |
| 📄 약관 체크 | 자동결제·자동갱신, 과도한 위약금, 환불 불가, 개인정보 제3자 제공/마케팅, 책임 면제, 관할 법원, 손해배상, 비밀유지, 일방적 정지, 급여 공제 등 탐지 + 빨강/노랑 하이라이트 카드 + 핵심 3줄 요약 + 샘플 3종, **📷 사진·캡처 올리기**(계약서 사진 → 자동 입력 → 즉시 분석) | 규칙 100% 브라우저, OCR만 선택적 `/api/ocr` |
| 🔒 로컬 파일 도구 | 이미지 다중 압축(품질/최대 해상도 슬라이더), Canvas 재인코딩으로 EXIF·GPS 완전 제거, 전후 용량·절감률, 개별/ZIP 다운로드, 이미지→PDF(순수 JS PDF 조립, A4 자동 배치, 순서 변경) | 100% 브라우저 (서버 업로드 0바이트) |

추가 기능:

- **📷 사진·캡처 OCR**: `<input type="file" accept="image/*">`(아이폰 Safari에서 사진 보관함·카메라 촬영 선택지) → 브라우저 `<canvas>`로 최대 폭 1280px·JPEG 품질 0.82 리사이즈 + 썸네일 미리보기 → `POST /api/ocr` → 추출 텍스트를 입력칸에 채우고 로컬 규칙 엔진을 즉시 실행. 무료 비전 모델 한도에 걸리면 인라인 안내("무료 AI 인식 한도에 걸렸어요…")를 표시하고 텍스트 붙여넣기로 바로 전환 가능.
- **📲 PWA 설치 안내**: Chromium 계열은 `beforeinstallprompt`를 잡아 하단 `📲 앱으로 설치` 배너(클릭 시 즉시 설치 프롬프트), iOS는 `iPhone: 공유(↑) → 홈 화면에 추가` 1줄 배너. 이미 standalone이거나 닫기(`localStorage: safekit_pwa_dismissed`)를 누르면 다시 뜨지 않음. KO/EN/JA.
- **🔐 로그인·클라우드 동기화(선택)**: 헤더 `로그인` → 이메일+비밀번호(PBKDF2-SHA256 10만 회) 회원가입/로그인, **Google로 계속하기**(OAuth 2.0), 로그인 후 헤더에 아바타·이메일·`로그아웃`. 언어·테마·PLUS 미리보기 상태와 최근 판독 기록(최대 20건, 텍스트 요약 메타만 — 사진 원본·전문 저장 안 함), 이메일 알림 설정을 Cloudflare KV에 동기화. 로그아웃 시 세션 토큰(pv) 폐기.

선택 기능: 각 탭의 **무료 AI 심층 분석** 버튼은 `POST /api/analyze` → `_worker.js` → 키 없는 무료 게이트웨이 순서로 문맥 분석을 제공합니다: ① Kilo AI Gateway `upstage/solar-mini-4-5-free` ② Kilo `kilo-auto/free` ③ OVHcloud AI Endpoints(익명) `gpt-oss-120b` ④ Pollinations `openai-fast`. 실패해도 로컬 분석 결과만으로 앱이 100% 동작합니다(무료 upstream 사정으로 언제든 바뀔 수 있음).

**OCR 제공자 순서** (`POST /api/ocr`, 2026-12-20 실측): ① OVHcloud AI Endpoints `qwen3-vl-30b-a3b`(키 없음) ② Kilo Gateway `nvidia/nemotron-3.5-super-vl:free` ③ OVH `Qwen2.5-VL-72B-Instruct` ④ Kilo `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` ⑤ Gemini `gemini-2.5-flash`(Pages 시크릿 `GEMINI_API_KEY`가 있을 때만). 429/402면 `upstream_limited`(HTTP 429)로 돌려주고 클라이언트가 인라인 안내를 띄웁니다. Pollinations 익명 티어는 2026-12-20 기준 텍스트 전용(`vision:false`)이라 OCR에서 제외했습니다.

## 로그인 API · 바인딩

| Method | Path | 설명 |
|---|---|---|
| POST | `/api/auth/signup` | `{email, password}` → PBKDF2-SHA256(10만 회, 16B 랜덤 솔트) 해시를 KV `user:<email>`에 저장, HMAC-SHA256 세션(30일) 발급 |
| POST | `/api/auth/login` | `{email, password}` 검증 후 세션 토큰 발급 |
| POST | `/api/auth/logout` | Bearer 토큰의 `pv` 증가 → 모든 기존 세션 무효화 |
| GET | `/api/auth/me` | Bearer → `{user, state, history}` |
| POST | `/api/user/sync` | Bearer → `{state:{lang,theme,plusPreview,notify}, history[]}` 화이트리스트 정리 후 저장(히스토리 최대 20건, 140자 스니펫 메타만) |
| GET | `/api/auth/google/start` | Google OAuth 시작(`?origin=&path=` 허용 Origin만), KV `oauth_state:<state>` 10분 TTL |
| GET | `/api/auth/google/callback` | code 교환 → tokeninfo `aud`·`email_verified` 확인 → `user:<email>` 생성/연결 → `#auth=<토큰>`으로 복귀 |
| GET | `/api/health` | 텍스트/OCR 제공자 목록, `auth_configured`, `google_configured` |

- KV 바인딩 `SAFEKIT_KV` (`wrangler.toml`, id `838a752e032f489ca1a8a943528fd2a0`)
- Pages 시크릿: `AUTH_SECRET`(세션 HMAC, 필수), `GOOGLE_CLIENT_SECRET`(vault `GOOGLE_CLIENT_SECRET` — `free-ai auth` 웹 클라이언트 공용), `GEMINI_API_KEY`(선택: OCR 최종 폴백)
- 변수: `GOOGLE_CLIENT_ID` = `1078489061668-aibi937hhordii6jb5ph1dgb9i00nk4o.apps.googleusercontent.com` (Google Cloud `orbital-ego-517909-f6`의 `free-ai auth` 웹 클라이언트, 승인된 리디렉션 URI에 `https://yjun-safekit.pages.dev/api/auth/google/callback`·JS 원본에 `https://yjun-safekit.pages.dev` 추가 완료 2026-12-20)
- 회원 비밀번호·세션·동기화 데이터는 모두 KV에만 저장되며 로컬 파일 도구는 여전히 0바이트 업로드입니다.

## 구조

```
public/
  index.html               화면 (탭 3개, i18n 속성, SEO/OG/JSON-LD)
  assets/
    styles.css             라이트/다크 디자인 시스템, 반응형
    i18n.js                KO/EN/JA 문구
    rules.js               탐지 규칙·샘플·SPONSORS 배열
    analyze.js             스미싱 점수 엔진 + 약관 조항 탐지/요약
    files.js               이미지 압축·EXIF 제거·ZIP(store)·순수 JS PDF 작성
    app.js                 UI 상태·이벤트·AI 호출·OCR 리사이즈/업로드·로그인/동기화·PWA 설치 배너·스폰서 슬롯·이메일 구독·스폰서 문의
  _worker.js               /api/analyze·/api/ocr·/api/auth/*·/api/user/sync·/api/subscribe·/api/sponsor-inquiry·/api/health (KV SAFEKIT_KV)
  _routes.json             /api/* 만 워커로 라우팅
  _headers                 CSP·보안·캐시 헤더
  manifest.webmanifest     PWA
  sw.js                    오프라인 앱 셸 ( /api/* 는 캐시 안 함 )
  icons/                   icon.svg, 192/512, maskable 512
  og-image.png             1200×630
  robots.txt, sitemap.xml  SEO
scripts/
  make_assets.py           아이콘·OG 이미지 생성
  make_test_images.py      EXIF/GPS 테스트 이미지 + OCR 테스트 PNG(smishing-ko.png·contract-ko.png) 생성
  verify.py                Playwright 전수 검증 (데스크톱+모바일, OCR·PWA·로그인 포함 90항목)
shots/                     실배포 검증 스크린샷 17장(기본·OCR·PWA·로그인·모바일) 과 results.json
```

## 수익화 · 확장 포인트

- **스폰서 슬롯**: `public/assets/rules.js` 의 `SPONSORS` 배열 하나로 관리(현재 운영자 추천 1건). 각 항목은 `{ id, url, title{ko,en,ja}, desc{...}, cta{...} }`.
- **이메일 유입**: 사기 판별·약관 체크 탭 하단 구독 박스 → `POST /api/subscribe` (`sub:<email>` 중복 방지 저장, `total_subscribers` 반환).
- **스폰서·광고 문의**: 스폰서 슬롯 아래·PLUS 다이얼로그의 `스폰서·광고 문의` 버튼 → 모달(회사명·이메일·희망 영역·메시지) → `POST /api/sponsor-inquiry` (`sponsor:<id>` 저장) + `yjunclaude@gmail.com` mailto 폴백.
- **SafeKit PLUS 미리보기**: 헤더 `PLUS` 버튼 → 광고 제거 · 무제한 AI 심층 분석 · 일괄 처리 혜택 소개 다이얼로그(정식 출시 예정).
- 자매 프로젝트(`free-ai`, `free-stack`) 파일은 건드리지 않은 독립 제품이라 허브에서 링크만 추가하면 됩니다.

## 로컬 실행 · 배포

```bash
# 로컬 정적 서버
cd public && python3 -m http.server 8788

# 배포 (Cloudflare Pages) — KV·vars는 wrangler.toml, 시크릿은 최초 1회 설정
export CLOUDFLARE_API_TOKEN=...            # vault CLOUDFLARE_API_TOKEN
printf '%s' "$GOOGLE_CLIENT_SECRET" | wrangler pages secret put GOOGLE_CLIENT_SECRET --project-name yjun-safekit
python3 -c "import secrets;print(secrets.token_hex(32))" | wrangler pages secret put AUTH_SECRET --project-name yjun-safekit
npx wrangler pages deploy public --project-name yjun-safekit --branch main

# 검증 (Playwright)
python3 scripts/make_test_images.py
LD_LIBRARY_PATH=/workspace/deps/root/usr/lib/x86_64-linux-gnu:/workspace/.libs/pw/usr/lib/x86_64-linux-gnu \
  python3 scripts/verify.py --base https://yjun-safekit.pages.dev/ --ai
```

## 알아둘 점

- 스미싱 판별·약관 체크는 참고용 휴리스틱이며 법률·수사기관의 공식 판단이 아닙니다.
- AI 심층 분석을 누를 때만 입력한 글(최대 4,000자)이 무료 AI 게이트웨이로 전송됩니다. 사진 OCR을 누를 때만 리사이즈된 사진(최대 폭 1280px JPEG)이 무료 비전 AI로 전송되며, 서버·KV에 사진 원본은 저장하지 않습니다. 로컬 파일 도구는 어떤 경우에도 서버로 전송하지 않습니다.
- 로그인은 선택이며, 로그인 시에만 이메일·PBKDF2 해시·동기화 설정·최근 판독 요약 메타(최대 20건)가 KV에 저장됩니다. 판독 이력 기록은 로그아웃 상태에서도 이 기기의 localStorage에만 남습니다.
- 소스 라이선스: MIT
