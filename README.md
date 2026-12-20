# SafeKit 🛡️

스미싱·사기 문자/링크 판별, 약관·계약서 독소조항 체크, 서버 업로드 0% 이미지 압축·EXIF 제거·PDF 합치기를 한 곳에 모은 무료 생활 안전 웹앱입니다.

- **라이브**: https://yjun-safekit.pages.dev/
- **저장소**: https://github.com/buriburiyj/safekit
- **스택**: 순수 HTML/CSS/JS (프레임워크·외부 CDN 0개) + Cloudflare Pages Functions(`_worker.js`, 선택적 AI 프록시 1개)
- **언어**: 한국어 · English · 日本語
- **테마**: 라이트/다크 (설정 저장, 모바일 `100dvh`·`390×844` / 데스크톱 `1280×900` 대응)

## 3가지 핵심 기능

| 탭 | 기능 | 처리 위치 |
|---|---|---|
| 🛡️ 사기 판별 | URL 규칙(단축 URL, IP 직접 연결, 비정상 TLD, `@` 우회, 유니코드/숫자 바꿔치기, 브랜드·기관 사칭 도메인) + 한/영/일 스캠 문구 가중치 점수(0~100), 위험 사유, 카톡 공유용 문구 복사, 예시 3종 | 100% 브라우저 (0.01초) |
| 📄 약관 체크 | 자동결제·자동갱신, 과도한 위약금, 환불 불가, 개인정보 제3자 제공/마케팅, 책임 면제, 관할 법원, 손해배상, 비밀유지, 일방적 정지, 급여 공제 등 탐지 + 빨강/노랑 하이라이트 카드 + 핵심 3줄 요약 + 샘플 3종 | 100% 브라우저 |
| 🔒 로컬 파일 도구 | 이미지 다중 압축(품질/최대 해상도 슬라이더), Canvas 재인코딩으로 EXIF·GPS 완전 제거, 전후 용량·절감률, 개별/ZIP 다운로드, 이미지→PDF(순수 JS PDF 조립, A4 자동 배치, 순서 변경) | 100% 브라우저 (서버 업로드 0바이트) |

선택 기능: 각 탭의 **무료 AI 심층 분석** 버튼은 `POST /api/analyze` → `_worker.js` → 키 없는 무료 게이트웨이 순서로 문맥 분석을 제공합니다: ① Kilo AI Gateway `upstage/solar-mini-4-5-free` ② Kilo `kilo-auto/free` ③ OVHcloud AI Endpoints(익명) `gpt-oss-120b` ④ Pollinations `openai-fast`. 실패해도 로컬 분석 결과만으로 앱이 100% 동작합니다(무료 upstream 사정으로 언제든 바뀔 수 있음).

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
    app.js                 UI 상태·이벤트·AI 호출·스폰서 슬롯
  _worker.js               /api/analyze (무료 AI 게이트웨이 폴백 프록시) + /api/health
  _routes.json             /api/* 만 워커로 라우팅
  _headers                 CSP·보안·캐시 헤더
  manifest.webmanifest     PWA
  sw.js                    오프라인 앱 셸 ( /api/* 는 캐시 안 함 )
  icons/                   icon.svg, 192/512, maskable 512
  og-image.png             1200×630
  robots.txt, sitemap.xml  SEO
scripts/
  make_assets.py           아이콘·OG 이미지 생성
  make_test_images.py      EXIF/GPS 포함 테스트 이미지 생성
  verify.py                Playwright 전수 검증 (데스크톱+모바일)
shots/                     실배포 검증 스크린샷 (데스크톱 3 + 모바일 3 + AI 1) 과 results.json
```

## 수익화 · 확장 포인트

- **스폰서 슬롯**: `public/assets/rules.js` 의 `SPONSORS` 배열 하나로 관리(현재 운영자 추천 1건). 각 항목은 `{ id, url, title{ko,en,ja}, desc{...}, cta{...} }`.
- **SafeKit PLUS 미리보기**: 헤더 `PLUS` 버튼 → 광고 제거 · 무제한 AI 심층 분석 · 일괄 처리 혜택 소개 다이얼로그(정식 출시 예정).
- 자매 프로젝트(`free-ai`, `free-stack`) 파일은 건드리지 않은 독립 제품이라 허브에서 링크만 추가하면 됩니다.

## 로컬 실행 · 배포

```bash
# 로컬 정적 서버
cd public && python3 -m http.server 8788

# 배포 (Cloudflare Pages)
export CLOUDFLARE_API_TOKEN=...            # vault CLOUDFLARE_API_TOKEN
npx wrangler pages deploy public --project-name yjun-safekit --branch main

# 검증 (Playwright)
python3 scripts/make_test_images.py
LD_LIBRARY_PATH=/workspace/deps/root/usr/lib/x86_64-linux-gnu:/workspace/.libs/pw/usr/lib/x86_64-linux-gnu \
  python3 scripts/verify.py --base https://yjun-safekit.pages.dev/ --ai
```

## 알아둘 점

- 스미싱 판별·약관 체크는 참고용 휴리스틱이며 법률·수사기관의 공식 판단이 아닙니다.
- AI 심층 분석을 누를 때만 입력한 글(최대 4,000자)이 무료 AI 게이트웨이로 전송됩니다. 파일 도구는 어떤 경우에도 서버로 전송하지 않습니다.
- 소스 라이선스: MIT
