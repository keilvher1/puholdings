# CLAUDE.md

포항연합기술지주 홈페이지 (Next.js App Router + Neon Postgres + Vercel Blob + 자체 JWT 인증).
입주기업 대상 SaaS 기능을 단계적으로 추가하는 중이다.

## 개발 컨벤션

### 1. DB 접근
- DB 접근은 `lib/db.ts`의 `getDb()`가 반환하는 neon tagged template(raw SQL)만 사용한다.
- ORM(Prisma, Drizzle 등)을 도입하지 않는다.

### 2. 마이그레이션
- `scripts/migrations/`에 `YYYY-설명.sql` 형태로 추가하고, `scripts/run-migration.mjs`로 실행한다.
- `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`로 멱등하게 작성한다.

### 3. UI
- `components/ui`의 shadcn/ui 컴포넌트를 사용한다.
- 새 UI 라이브러리를 추가하지 않는다.
- 관리자·입주기업 포털은 리뉴얼 홈 디자인을 옮긴 **SaaS 테마**(`app/saas-theme.css`, 셸 루트 `.saas-theme`)를 쓴다.
  토큰 이름(`warm-ivory`·`warm-beige`·`warm-tan`·`gold`·`dark`)은 예전 그대로지만 이 테마에서는 바탕 회색·옅은 면·선·파랑(어두운 바탕은 하늘색)·남색이다.
  색을 하드코딩하지 말고 토큰을 쓴다. 공용 부품 모양을 테마 안에서만 바꿀 때는 클래스 대신 `data-slot`으로 고른다(공개 사이트 하위 화면은 이전 팔레트 그대로).
- 화면 머리는 `PageHeader`에 `eyebrow`를 넘긴다 — 관리자 `adminEyebrow("<메뉴 key>")`, 포털 `portalEyebrow("<메뉴 key>")`(lib/help/shell.ts).

### 4. 파일 저장
- Vercel Blob(`access: private`) + `/api/file` 프록시 패턴을 따른다.
- 첨부 메타데이터는 JSONB 배열 구조를 쓴다:
  `[{ name, pathname, size, type, preview_pathname?, preview_status? }]`
- 여러 파일을 한 번에 내려줄 때는 `fflate`의 `zip()`을 쓴다(한글 파일명용 UTF-8 플래그가 붙는다).
  다른 압축 라이브러리를 추가하지 않는다. 예: `/api/admin/billing/bills/download`.

### 5. 인증
- 관리자: `admin_token` 쿠키 + `getSession()`.
- 입주기업 포털: `portal_token` 쿠키 + `getPortalSession()`.
- 모든 `/api/admin/*`은 `getSession()`, `/api/portal/*`은 `getPortalSession()`을 반드시 검증한다.
- portal API는 요청 파라미터가 아닌 **세션의 `tenant_id`로만** 데이터를 스코프한다.

### 6. 메일 발송
- `lib/mail.ts`의 `sendMail()` / `sendBatch()` 단일 진입점만 사용한다.
- 직접 Resend API를 호출하는 코드를 흩뿌리지 않는다.
- 실패해도 throw하지 않고 `{ success: false }`를 반환하며, 모든 시도는 `email_logs`에 기록된다.
- 필요 env: `RESEND_API_KEY`, `MAIL_FROM`, (문의 알림용) `ADMIN_NOTIFY_EMAIL`. 미설정 시 발송은 스킵되고 failed 로그만 남는다.

### 7. 데이터 표기
- 금액은 원 단위 정수 `NUMERIC(12,0)`.
- 월 표기는 `'YYYY-MM'` `CHAR(7)`로 통일한다.

### 8. 언어
- 관리자 화면 텍스트는 모두 한국어.

### 9. AI 사진 판독 (OpenAI)
- 계량기·한전 고지서 사진 판독은 `lib/meter-scan.ts`의 `scanMeterImages()` 단일 진입점만 사용한다.
- OpenAI Responses API + strict JSON Schema를 쓴다. 프로젝트가 zod v3이라 SDK의 zod 헬퍼(`zodTextFormat`)는 쓰지 않는다.
- 모델 기본값 `gpt-5.6-sol`, `OPENAI_MODEL`로 덮어쓸 수 있다(terra·luna로 낮추면 비용이 준다).
- `OPENAI_API_KEY` 미설정 시 판독 API는 503 + `needs_setup: true`를 반환하고, 화면은 직접 입력으로 계속 동작해야 한다.
- 판독 결과는 **제안**이다. 어떤 경로로도 사용자 확인 없이 DB에 저장하지 않는다.

### 10. 사내 메신저 (잔디 벤치마킹, 자체 구현)
- 공용 타입·상수는 `lib/messenger-types.ts`, 서버 로직은 `lib/messenger.ts`, 세션 → 구성원 변환은 `lib/messenger-auth.ts`의 `getMessengerMember()` 하나만 쓴다.
  관리자 세션 = 정회원(member), 포털 세션 = 게스트(guest). 외부 메신저 API를 연동하지 않는다.
- **데이터 범위는 방 참여(`messenger_room_members`)로만 정한다.** 모든 `/api/messenger/*`는 맨 앞에서 `getMessengerMember()`(없으면 401),
  방·메시지·첨부를 건드리는 요청은 참여 여부를 확인하고 아니면 404. 요청 파라미터(room_id 등)만 믿고 조회하지 않는다.
  첨부(`messenger/{room_id}/…`)도 `/api/file`에서 같은 규칙으로 막는다. 게스트는 공개 토픽 둘러보기·토픽 생성·초대·웹훅 관리 불가.
- 모든 쓰기는 `messenger_events`에 이벤트를 남긴다(클라이언트는 `/api/messenger/sync` 폴링으로만 갱신).
- **업무 알림은 `postSystemMessage()` 단일 진입점**으로 "시스템 알림" 토픽(system_slug 'alerts')에 남긴다.
  라우트에서는 `lib/messenger-notify.ts`의 `notify*()` 한 줄만 부른다(`after()`로 응답 후 실행, 실패해도 본 작업은 성공).
  현재 연결: 공개 문의 접수, 데스크톱 앱 증빙 도착(3분 안 연속 도착은 대기 건수 요약), 관리비 청구서 발행.
- 웹훅 수신(`/api/messenger/hooks/{token}`)만 세션 없이 토큰으로 인증한다(상수 시간 비교, 분당 60건, 본문 5000자).

### 11. 모아록 (`/moarok`, 회의록·회의비 증빙 정적 앱)
- `public/moarok/`의 정적 HTML·JS(빌드 없음)를 `next.config.mjs` rewrites로 `/moarok`에 연다. 자원 경로는 `/moarok/…` 절대 경로.
- **팀 비밀번호로 여는 공유 공간**이다. `/api/moarok/auth`가 비밀번호를 확인해 30일짜리 HttpOnly 쿠키(`moarok_token`, role moarok)를 준다.
  비밀번호는 `moarok_settings.password_hash`(bcrypt)에만 둔다 — 공개 저장소라 코드·마이그레이션에 넣지 않고, 바꿀 때는 사용자가 직접
  `node --env-file=.env.local scripts/moarok-set-password.mjs`(8자 이상)로 해시를 넣는다(기존 세션은 모두 끊긴다). 에이전트는 비밀번호·해시를 다루지 않는다.
  접속지별 15분 8회·전체 1시간 300회 실패면 잠시 막는다. 모든 `/api/moarok/*`과 `/api/file?pathname=moarok/…`은 `hasMoarokSession()`을 확인한다.
- 들어올 때 이름을 한 번 묻고(브라우저 `moarok.member`) 수정·대조 기록에 남긴다. `잠그기`(`#lockNow`)는 쿠키를 지우고, 고르면 이 기기 자료도 지운다.
  지운 회의록은 휴지통(되살리기·영구 삭제), 거래는 '목록에서 빼기' 뒤 '삭제한 거래' 칩에서 되살린다.
- 첫 화면은 PC 증빙 현황, 휴대폰 회의록 작성(해시 `#evidence`·`#library`·`#editor`는 그대로). 증빙 현황은 요약 띠(`#evidenceBand`: 요약 문장·범례(거래 수)·수심도 `sounding.js` — 거래마다 부표 하나를 거래일 자리에 자르지 않고 찍고, 누르면 그 거래가 열린다),
  상태 칩(`#chargeChips`, aria-pressed), 거래 표(표지 칸을 누르면 그 거래가 열리고 상세의 그 항목으로 이동), 오른쪽 상세(자체 스크롤)로 된다.
- 화면은 브라우저 IndexedDB를 그대로 쓰고 `shared-sync.js`가 바뀐 기록만 `/api/moarok/sync`(moarok_records, 이력 moarok_record_history)와 주고받는다(나중에 올린 쪽이 이김).
  파일은 `/api/moarok/files`로 Vercel Blob `moarok/files/{sha256}.{ext}`(private)에 올리고 기록에는 `{$file:{pathname,size,type}}`만 남긴다.
  IndexedDB에 쓰는 새 경로는 `evidence-store`의 `transaction()`을 쓰거나 `MoarokSync.touched()`를 불러야 공유된다. 파일은 `MoarokFiles.url()/blob()`로 연다.
- 보관함·증빙 현황에서 회의록은 화면을 옮기지 않고 목록 옆 패널(`#docPane`, 휴대폰은 시트)에서 연다. 편집기 `#editor`와 저장 버튼은 하나뿐이라
  `openPane()`/`closePane()`이 패널 안팎으로 옮긴다 — 새 화면 진입 경로도 `setView()`·`openPane()`을 거친다.
- 시각 세계는 '영일만 해도'(남색 레일·얕은 물 띠·부표 표지)이고 규칙은 루트 `DESIGN.md`(모아록 전용)에 있다. 색은 `public/moarok/style.css`의 `:root` 토큰
  (`--navy`·`--ink`·`--ink-2`·`--line`·`--tint`·`--buoy-ok/part/miss/na`·`--ok-ink`·`--miss-ink`·`--warn-ink`·`--on-fill` 등)만 쓰고 `:root` 밖에 색 값을 적지 않는다.
  그림자를 쓰지 않고(평면 해도), 상태 표지·아이콘은 스프라이트 SVG(`#b-ok`·`#i-chev` 등)만 쓴다(유니코드 기호 금지). 글꼴은 `fonts.css`의 PUH Noto Sans KR.
- 화면에 보이는 오류 문구는 한국어만 — 우리 쪽 문구(한글)는 그대로, 브라우저·네트워크의 영어 문구는 우리 말로 바꾼다(`said()`·`why()` 패턴).
  저장 안 한 내용이 있을 때 화면을 바꾸는 경로는 `settleUnsaved()`(취소 · 변경 사항 지우기 · 저장하고 계속)를 거친다.
- **AI 문자 인식은 `app/api/moarok/ocr` 하나로만** Claude(`@anthropic-ai/sdk`, 기본 `claude-opus-5-5`, `MOAROK_OCR_MODEL`로 변경)를 부른다.
  카드 사용내역서(`mode=statement`)·카드 영수증(`mode=receipt`)을 JSON 스키마 구조화 출력으로 읽고, 결과는 **제안**이다(사람이 원본과 대조한 뒤 등록).
  모아록 세션과 같은 사이트 Origin을 확인하고, 하루 상한(접속지별 요청·전체 요청·입력 토큰, `moarok_ocr_usage`)을 둔다. 요청 본문은 4MB 이하(화면이 JPEG로 줄여 보냄).
- `ANTHROPIC_API_KEY`가 없거나 한도·오류면 503/429/422 + `fallback: true` — 화면은 기기 안 tesseract 인식으로 이어 간다(정확도 낮음 안내).
- 회의록 자동 정리는 `app/api/moarok/minutes`(Claude, effort medium, 구조화 출력: 주제·일시·참석자·논의·결정·후속 업무)로만 한다.
  화면은 결과를 기존 초안 형식([논의]·[결정]·[후속 업무])으로 채우고, AI를 못 쓰면 규칙 기반 `Minutes.summarize()`로 이어 간다. 문자 인식과 하루 상한을 함께 쓴다.
- 하나카드 승인전표 PDF(글자 층 있음)는 AI·문자 인식 없이 `EvidenceFiles.openSlips()`로 PDF 글자를 바로 읽는다(509쪽 2초).
  카드 사용내역서 불러오기에 넣으면 전표마다 거래 한 줄 + 전표 이미지를 영수증으로 저장·연결, 취소된 승인은 거래에서 빼고 영수증만(취소일·음수 금액).
- 회의록 수정 요청 `/moarok/fix`(`public/moarok/fix.html`·`fix.js`, `app/api/moarok/fix`)는 같은 모아록 비밀번호로 연다. 검토에서 나온 고칠 건을 팀이 함께 고친다.
  항목은 담당자가 `scripts/moarok-fix-seed.mjs items.json`으로 넣고(회의록 내용·검토 내용 JSON은 공개 저장소에 두지 않는다, 그림은 `moarok/files/{sha256}.jpg`),
  화면은 고친 칸만 올려 `moarok_fix_edits`에 칸별로 합치고(이력 `moarok_fix_history`) 10초마다 받아 온다. `moarok_records`는 건드리지 않는다 — 반영은 담당자가 따로.
- 긴 PDF 보호: 서버는 21쪽 이상 PDF를 Claude에 보내기 전에 413으로 거절, 화면은 20쪽 넘는 PDF를 통째로 보내지 않고 41쪽 이상 스캔 PDF는 받지 않는다.
  기기 안 인식은 20쪽 이하에서만 — 509쪽 PDF를 통째로 보내 한 번에 입력 90만 토큰이 든 일이 있었다(2026-12-07).
