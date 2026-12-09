---
name: 모아록
description: 카드 거래마다 회의록·본문·영수증·사진 네 자리에 부표 표지를 찍어 빠진 증빙부터 보이게 하는 회의비 증빙 도구 — 영일만 해도
colors:
  navy: "#0e2a47"
  navy-2: "#1c3f64"
  navy-hover: "#163a5e"
  navy-line: "#26496f"
  navy-edge: "#3b5d82"
  rail-text: "#b9d0e3"
  rail-mark: "#7d9fbc"
  rail-foot: "#dce9f4"
  rail-ok: "#46b37b"
  rail-miss: "#e0559f"
  ink: "#10243a"
  ink-2: "#4a6178"
  ink-3: "#5d7287"
  line: "#c3d6e3"
  line-2: "#e0eaf1"
  line-hover: "#a9c1d3"
  tint: "#e3f1f8"
  tint-2: "#f1f7fb"
  mat: "#e8eff4"
  surface: "#ffffff"
  bar: "#7d9fbc"
  buoy-ok: "#1d7a4c"
  buoy-part: "#e9b919"
  buoy-miss: "#b4177a"
  buoy-na: "#9fb8ca"
  ok-ink: "#1d7a4c"
  miss-ink: "#b4177a"
  ok-tint: "#e3f2ea"
  miss-tint: "#fbe8f2"
  warn-ink: "#6b4e00"
  warn-bg: "#fbf1d3"
  warn-line: "#e6cf8e"
  danger: "#b42318"
  danger-hover: "#912018"
  danger-line: "#e7b9b4"
  danger-tint: "#fdf1f0"
  on-fill: "#ffffff"
  on-fill-line: "rgba(255,255,255,.45)"
  on-fill-hover: "rgba(255,255,255,.12)"
  selection: "#c9e0ee"
  scrollbar: "#b3c7d6"
  scrim: "rgba(14,42,71,.45)"
  print-ink: "#111111"
  print-soft: "#444444"
typography:
  headline:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: "2.25rem"
    letterSpacing: "-0.02em"
  headline-narrow:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: "2rem"
    letterSpacing: "-0.02em"
  title:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: "1.875rem"
    letterSpacing: "-0.02em"
  sheet:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.4
  sheet-narrow:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
  section:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
  title-sm:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
  body:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "\"tnum\" 1"
  label:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 700
    fontFeature: "\"tnum\" 1"
  caption:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
  input:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
  paper-title:
    fontFamily: "\"PUH Noto Sans KR\", \"Apple SD Gothic Neo\", \"Malgun Gothic\", system-ui, sans-serif"
    fontSize: "clamp(1.55rem, 2.2vw, 2.3rem)"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "0.12em"
rounded:
  fine: "2px"
  tag: "4px"
  base: "6px"
  sheet: "8px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-fill}"
    typography: "{typography.body}"
    rounded: "{rounded.base}"
    padding: "0 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.navy-2}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    padding: "0 14px"
    height: "36px"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-fill}"
    rounded: "{rounded.base}"
    height: "36px"
  button-small:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    padding: "0 10px"
    height: "30px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.base}"
    padding: "0 12px"
    height: "32px"
  chip-pressed:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-fill}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.input}"
    rounded: "{rounded.base}"
    padding: "9px 11px"
  nav-item:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.rail-text}"
    rounded: "{rounded.base}"
    padding: "0 10px"
    height: "38px"
  nav-item-selected:
    backgroundColor: "{colors.navy-2}"
    textColor: "{colors.on-fill}"
  shallow-band:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.ink}"
    padding: "12px 32px 13px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.base}"
    padding: "16px 18px"
  toast:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-fill}"
    rounded: "{rounded.base}"
    padding: "11px 16px"
  button-mini:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.caption}"
    rounded: "{rounded.tag}"
    padding: "0 12px"
    height: "24px"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.sheet}"
    rounded: "{rounded.sheet}"
    padding: "24px"
---

# Design System: 모아록

> **적용 범위.** 이 문서는 **모아록**(`/moarok`, `public/moarok/`)만 다스린다. 이 저장소에는 화면마다 시각 체계가 하나씩, 모두 셋 있다.
> 나머지 둘은 이 문서가 아니라 각자의 원본을 따른다.
> - **공개 홈페이지 리뉴얼** — `components/home/`, 글꼴은 `components/home/home-fonts.css`. 사용자 시안을 1:1로 옮긴 것이라 바꾸지 않는다.
> - **관리자·입주기업 포털 SaaS 테마** — `app/saas-theme.css`(셸 루트 `.saas-theme`), 규칙은 `CLAUDE.md` 3절.
>
> 홈페이지·관리자·포털 화면에 이 문서의 해도 세계(남색 레일, 얕은 물 띠, 부표 표지, 토큰 이름)를 가져가지 않는다. 같은 글꼴 파일을 쓰는 것 말고는 공유하는 것이 없다.

## Overview

**Creative North Star: "영일만 해도"**

모아록은 해도(海圖)처럼 읽힌다. 해도가 얕은 물에 부표를 띄워 위험한 곳부터 보여 주듯, 카드 거래 한 줄마다 회의록·본문·영수증·사진 네 자리에 모양이 다른 표지(초록 원 있음, 노랑 삼각 보완, 자홍 ✕ 없음, 옅은 줄표 대상 아님)를 찍어 빠진 증빙이 먼저 눈에 들어오게 한다. 색만으로 구분하지 않고 모양이 먼저 말한다. 회색 숫자 타일 네 개와 색 배지만 달린 목록이 이 세계가 거부하는 기본값이다.

화면은 업무 도구(Operate)다. 세계가 빌려주는 것은 글꼴·색·밀도와 대표 표현(부표 표지, 금액 막대, 얕은 물 띠) 하나뿐이고, 배치·탐색·조작은 익숙한 업무 도구 그대로다. 왼쪽 남색 레일(224px), 흰 작업면, 표와 오른쪽 상세(392px). 밀도는 높다 — PC에서 수백 건을 한 번에 훑고, 휴대폰에서는 표가 줄마다 두 단으로 접힌다. 해도는 평평한 인쇄물이라 그림자가 없고, 깊이는 선과 얕은 물 색면으로만 나눈다. 인쇄·PDF로 뽑은 회의록 양식이 그대로 증빙 서류가 되므로, 화면 안의 A4 미리보기도 같은 규칙으로 그린다.

움직임은 거의 없다. 있는 것은 상태가 바뀌는 순간 하나 — 표지가 ✕에서 ●로 바뀔 때, 알림이 뜰 때 — 이고, 그마저 페이드 없이 두 단계(각 90ms)로 끊는다. 화면 이동은 움직임이 아니라 도착이다: 표의 표지 칸으로 연 거래는 상세의 그 항목에 바로 놓인다.

**Key Characteristics:**
- 남색 레일 + 흰 작업면 + 얕은 물 색면(요약 띠·선택한 줄·안내에만)
- 상태는 모양 있는 SVG 표지 넷(원·삼각·✕·줄표)이 말하고, 상태색은 표지와 상태 글자에만 쓴다
- 금액·날짜·승인번호는 고정폭 숫자, 금액 아래 같은 축척의 막대
- 그림자 없음, 모서리 6px, 1px 선으로 나눈다
- 화면 글자는 모두 한국어, 글꼴은 "PUH Noto Sans KR" 하나

## Colors

남색 해도 위에 얕은 물 하늘색 한 겹, 그리고 표지에만 허락된 세 가지 상태색(초록·노랑·자홍)으로 된 팔레트다. 모든 값은 `public/moarok/style.css`의 `:root` 토큰에 있고, 화면 코드는 그 토큰만 부른다.

### Primary
- **영일만 남색** (navy): 레일 바탕, 주 버튼, 눌린 칩·세그먼트, 탭 밑줄, 포커스 링, 회의록 양식의 머리 선과 표 윗선, 잠금 화면 바탕. 이 세계의 유일한 강조색이다.
- **선택 남색** (navy-2): 레일의 선택된 메뉴, 주 버튼 호버, 링크·글자 버튼.
- **호버 남색 / 레일 선 / 레일 테두리** (navy-hover, navy-line, navy-edge): 레일과 남색 머리 안에서만 쓰는 호버 면, 구분선, 테두리.
- **레일 글자 / 레일 표지 / 레일 바닥 글자** (rail-text, rail-mark, rail-foot): 남색 위의 글자 위계. 레일의 저장 상태 점은 어두운 바탕용으로 밝힌 상태색(rail-ok, rail-miss)을 쓴다.

### Secondary
- **얕은 물** (tint): 요약 띠, 선택한 거래 줄, 안내 상자, 회의록 연결 정보, 녹취 상자. 해도의 얕은 물처럼 "여기를 보라"는 면이다.
- **더 얕은 물** (tint-2): 줄 호버, 묶음 선택 막대, 회의록 양식의 항목 이름 칸, 빈 패널, 끌어다 놓는 칸.
- **책상** (mat): A4 미리보기가 놓인 바탕.

### Tertiary — 부표 상태색
- **있음 초록** (buoy-ok / ok-ink): 초록 원 표지, "대조 완료" 같은 완료 상태 글자.
- **보완 노랑** (buoy-part): 노랑 삼각 표지. 흰 바탕 대비가 낮아 언제나 남먹(ink) 테두리를 두르고, 글자 색으로는 쓰지 않는다.
- **없음 자홍** (buoy-miss / miss-ink): 자홍 ✕ 표지, "보완 필요" 상태 글자, 잘못 읽은 입력칸 테두리.
- **대상 아님** (buoy-na): 옅은 줄표.
- **옅은 초록·옅은 자홍** (ok-tint, miss-tint): 불러오기 판정 꼬리표와 잘못된 입력칸 바탕에만.

### Neutral
- **남먹** (ink): 본문 글자, 알림 토스트 바탕.
- **보조 글자** (ink-2): 설명·힌트·표 머리·날짜.
- **옅은 글자** (ink-3): 자리표시, 대상 아님·삭제된 상태, 검색 아이콘.
- **선** (line) / **옅은 선** (line-2) / **호버 선** (line-hover): 테두리·구분선의 두 단계와 입력칸 호버.
- **흰 작업면** (surface), **채움 위 글자** (on-fill), 선택 영역(selection), 스크롤 막대(scrollbar), 대화상자 뒤 막(scrim).
- **경고 셋** (warn-ink, warn-bg, warn-line): "저장 전" 꼬리표, AI 초안 표시, 경고 안내. 부표 노랑과 다른 계열이다.
- **위험 넷** (danger, danger-hover, danger-line, danger-tint): 삭제·잠금 오류 같은 되돌릴 수 없는 행동에만. 증빙 "없음"의 자홍과 섞지 않는다.
- **인쇄 글자** (print-ink, print-soft): 인쇄 매체 전용.

### Named Rules
**The 표지 전용 상태색 Rule.** 초록·노랑·자홍은 부표 표지와 상태 글자(그리고 그 짝인 옅은 꼬리표)에만 쓴다. 버튼·배경·장식·차트에 상태색을 칠하지 않는다.

**The 토큰만 Rule.** 색은 `public/moarok/style.css` `:root`의 토큰으로만 쓴다. 새 색이 필요하면 `:root`에 토큰을 더하고 부른다. CSS·JS·인라인 `style`에 값을 바로 쓰지 않는다. 예외는 CSS 변수를 읽지 못하는 두 곳뿐이다: select 화살표 SVG(`--select-chevron`, ink-2와 같은 값)와 `<meta name="theme-color">`(navy와 같은 값).

**The 얕은 물 Rule.** 얕은 물 색면(tint)은 요약 띠·선택한 줄·안내에만 깐다. 카드마다, 구역마다 깔면 "여기를 보라"는 뜻이 사라진다.

## Typography

**Display Font:** 없음 — 따로 두지 않는다
**Body Font:** "PUH Noto Sans KR" (with "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif)
**Label/Mono Font:** 같은 패밀리, 고정폭 숫자(`font-variant-numeric: tabular-nums`, `:root`에 전역)

**Type tokens:** UI 글자 크기는 `:root`의 `--text-caption`(0.75rem)·`--text-label`(0.8125rem)·`--text-body`(0.875rem)·`--text-title-sm`(0.9375rem)·`--text-section`(1rem)·`--text-input`(1rem)·`--text-sheet`(1.25rem)로 쓴다. 토큰이 없는 값은 한 번만 쓰는 화면 제목 둘(h1 1.75rem, 상세 제목 1.375rem), 좁은 화면 전용 단계(아래), 그리고 회의록 양식이다. 양식은 일부러 자기 문서 축척을 값으로 두고 인쇄는 pt로 둔다.

**Character:** 본 사이트 홈과 같은 Noto Sans KR v40 가변 파일(400–800) 하나로 모든 위계를 굵기와 크기로만 나눈다. 글자 범위별로 쪼갠 자체 호스팅 파일(`public/moarok/fonts.css` → `/home/fonts/…`)이라 화면에 나온 글자 조각만 받는다. 숫자는 어디서나 고정폭이라 금액 열이 세로로 맞는다.

### Hierarchy
- **Headline** (700, 1.75rem / 2.25rem, -0.02em): 화면 제목 h1 하나("증빙 현황", "회의록 작성").
- **Title** (700, 1.375rem / 1.875rem, -0.02em): 오른쪽 상세의 가맹점 이름 하나.
- **Sheet** (700, 1.25rem / 1.4, `--text-sheet`): 따로 놓이는 판의 머리 — 회의록 패널 머리, 잠금 카드 제목과 브랜드, 대화상자 제목, 레일 브랜드 글자, 양식의 첨부 제목.
- **Section** (700, 1rem, `--text-section`): h2 구역 제목 — 미배정 영수증, 빈 상태와 빈 패널의 제목, 주제 카드, 녹취 상자 머리.
- **Title-sm** (700, 0.9375rem, `--text-title-sm`): 상세 안의 h3 블록 제목, 첨부 머리, 미리보기 머리. Section보다 한 단계 작다.
- **Body** (400, 0.875rem / 1.5, 설명 문단은 1.6과 `word-break: keep-all`, 최대 72ch): 본문, 표 글자, 안내.
- **Label** (700, 0.8125rem): 칩, 상태 글자, 입력칸 이름, 버튼 작은 판. 같은 크기 400은 힌트.
- **Caption** (700, 0.75rem, `--text-caption`): 표 머리, 달 구분, 작은 꼬리표("저장 전" 포함).
- **Input** (400, 1rem, `--text-input`): 입력칸 글자, 잠금 카드 비밀번호 칸 포함. 손가락 화면에서 확대가 일어나지 않게 16px 아래로 내리지 않는다.
- **좁은 화면 단계** (`headline-narrow`·`sheet-narrow`, 토큰 없이 값으로만, 미디어 쿼리 안): h1은 740px 이하 1.5rem / 2rem, 레일이 위 막대가 되는 1180px 이하 브랜드와 520px 이하 회의록 패널 머리는 1.0625rem.
- **Paper-title** (700, clamp(1.55rem, 2.2vw, 2.3rem), 1.35, 0.12em; 인쇄 22pt): 회의록 양식의 "회 의 록" 제목만 넓게 벌린다. 양식 본문은 0.92rem / 1.83, 인쇄 11pt.

### Named Rules
**The 한 글꼴 Rule.** 글꼴은 "PUH Noto Sans KR" 하나다. 제목용 다른 글꼴, 시스템 글꼴 제목, 다른 웹 글꼴을 더하지 않는다. 위계는 굵기(400·500·700)와 크기로만 만든다.

**The 글자 토큰 Rule.** UI의 글자 크기는 `--text-*` 토큰으로 쓴다. 새 크기가 필요하면 단계를 먼저 정하고, 회의록 양식(화면·인쇄 공통 문서 축척)과 좁은 화면 전용 단계만 값으로 둔다.

**The 고정폭 숫자 Rule.** 금액·날짜·승인번호·건수는 고정폭 숫자로 쓰고(전역 `tabular-nums`), 금액 열은 오른쪽 정렬한다.

## Layout

**셸.** 두 칸 격자: 왼쪽 남색 레일 224px(1360px 이하 200px, 화면 높이에 붙는 sticky) + 작업면. 작업면 좌우 여백은 32px, 1180px 이하 24px, 740px 이하 16px.

**증빙 현황.** 머리 줄(h1 + 기간 고르기, 오른쪽에 테두리 버튼과 남색 주 버튼) → 작업면 가장자리까지 닿는 얕은 물 띠(요약 문장과 범례 한 줄, 그 아래 띠 너비 전체의 수심도; 위아래 1px 선) → 본문 두 칸: 왼쪽 거르기 칩·검색과 거래 표, 오른쪽 392px 상세(1360px 이하 340px, 위에 붙는 sticky, 왼쪽 1px 선). 회의록을 옆에 열면 두 칸이 0.85 : 1.15로 바뀐다.

**거래 표.** 고정 표 배치: 선택 36px, 거래일 64px, 가맹점·회의 목적(가변), 금액 124px(오른쪽 정렬, 아래 3px 막대 — 가장 큰 금액이 80px), 표지 네 칸 각 46px, 상태 124px. 머리 줄 30px, 몸 줄 46px. 목록 칸이 640px보다 좁으면(컨테이너 쿼리) 줄마다 두 단으로 접는다: 위 단 이름과 금액, 아래 단 날짜·표지 넷·상태.

**리듬.** 간격은 6 / 8 / 16 / 24 / 32px 단계가 뼈대다(칩 사이 6, 버튼 사이 8, 입력 무리 16, 칸 사이 24, 가장자리 32). 상세 구역 사이 22px + 위 1px 옅은 선.

**반응.** 1360px: 레일·상세 좁힘. 1180px: 레일이 위 막대가 된다(브랜드·메뉴·저장 상태·잠그기 한 줄). 899px: 머리가 세로로 쌓이고 상세는 표 아래로(위 2px 남색 선), 회의록 패널은 화면 전체 시트가 된다. 740px: 위 막대가 두 줄(브랜드·상태 / 메뉴 셋 균등). 520px: 입력 무리가 한 칸으로. 손가락 화면(pointer: coarse)에서는 누를 곳 모두 44px 이상, 입력 글자 16px 이상.

**인쇄.** A4 세로, 여백 18mm. 셸·토스트·대화상자를 숨기고 회의록 양식만, 장마다 새 쪽.

## Elevation & Depth

그림자가 없다. 해도는 평평한 인쇄물이고, 이 세계의 깊이는 세 가지로만 만든다: 1px 선(line, line-2), 얕은 물 색면(tint, tint-2), 남색 면(레일·미리보기 머리·잠금 화면). 떠 있는 것(알림 토스트, 대화상자)도 그림자 대신 남먹 바탕이나 1px 테두리와 남색 반투명 막(scrim)으로 구분한다.

### Named Rules
**The 평평한 해도 Rule.** `box-shadow`·`drop-shadow`·글자 그림자를 쓰지 않는다. 겹친 것을 구분해야 하면 선 한 줄, 색면 한 단계, 또는 막(scrim)으로 한다.

## Shapes

모서리는 네 단계 토큰이고, 거의 모두 기본 6px(`--radius`)이다 — 버튼, 칩, 입력칸(불러오기 대화상자 입력칸 포함), 카드, 안내 상자, 레일 메뉴, 토스트. 화면 위에 따로 놓이는 판(대화상자, 잠금 카드)만 8px(`--radius-sheet`), 글자 옆 작은 꼬리표와 가장 작은 버튼(탭의 건수, "저장 전", 초안 표시, 판정 꼬리표, 사진 썸네일, 작은 버튼)은 4px(`--radius-tag`). 2px(`--radius-fine`)는 종이처럼 거의 각진 것 — 영수증 썸네일, 금액 막대, 줄 안 버튼의 포커스 윤곽 모서리. 이 넷 밖의 모서리 값을 쓰지 않는다(상태 점의 원 50%는 예외).

선은 1px 실선이 기본이고, 점선은 "아직 아닌 것"에만 쓴다(끌어다 놓는 칸, 저장 안 한 초안 기록, 빈 패널). 굵은 선은 두 곳뿐: 회의록 양식의 남색 2px 윗선과 35×4px 남색 머리 띠, 좁은 화면 상세의 2px 남색 윗선.

**부표 표지**는 이 세계의 고유한 모양이다: 지름 10px 초록 원, 남먹 1.2px 테두리를 두른 노랑 삼각, 굵기 2.5px 자홍 ✕, 옅은 줄표. 모두 `index.html` SVG 스프라이트의 `b-ok`·`b-part`·`b-miss`·`b-na` 심볼이다. 아이콘은 24(또는 20) 격자, 선 굵기 1.7, 둥근 끝의 선 그림 `i-*` 심볼이다.

### Named Rules
**The 스프라이트 Rule.** 아이콘과 상태 표지는 언제나 스프라이트의 SVG 심볼(`<use href="#i-…">`, `#b-…`)이다. ●▲✕ 같은 유니코드 글자, 이모지, 아이콘 글꼴로 그리지 않는다(화면 읽기용 숨은 글자와 주석은 예외).

## Components

### Buttons
도구답고 조용하다. 굵은 글자, 6px 모서리, 높이 36px.
- **Shape:** 6px 모서리, 높이 36px(작은 버튼 30px; 가장 작은 버튼은 24px에 4px 꼬리표 모서리와 Caption 글자; 손가락 화면 44px).
- **Primary:** 남색 바탕, 흰 글자, 좌우 14px. 화면마다 주 행동 하나("카드 사용내역서 불러오기", "회의록 저장").
- **Hover / Focus:** 주 버튼은 선택 남색으로, 테두리 버튼은 테두리만 ink-3으로. 포커스는 2px 남색 링, 2px 띄움(남색 위에서는 레일 글자색 링).
- **Outline / Small:** 흰 바탕 + 1px 선. **Danger:** 위험 빨강 바탕(되돌릴 수 없는 행동만), 작은 위험 버튼은 빨강 글자 + 옅은 빨강 테두리. **Text button:** 밑줄 친 선택 남색 글자.

### Chips
- **Style:** 흰 바탕, 1px 선, 6px 모서리, 높이 32px, 0.8125rem. 건수는 굵게, 상태에 따라 초록·자홍 글자.
- **State:** 눌림(`aria-pressed=true`)은 남색 바탕 + 흰 글자(건수도 흰색). 고대비 모드에서는 2px 윤곽선을 더한다.

### Cards / Containers
- **Corner Style:** 6px.
- **Background:** 흰 작업면, 녹취 상자만 얕은 물.
- **Shadow Strategy:** 없음(Elevation & Depth 참고).
- **Border:** 1px 선.
- **Internal Padding:** 16px 18px.

### Inputs / Fields
- **Style:** 흰 바탕, 1px 선, 6px 모서리, 9px 11px, 글자 1rem. 이름표는 0.8125rem 굵게 위에.
- **Focus:** 테두리와 2px 윤곽선이 모두 남색(띄움 0).
- **Error / Disabled:** 잘못 읽은 값은 자홍 테두리 + 옅은 자홍 바탕, 잠금 오류는 위험 빨강. 비활성은 투명도 0.55.

### Navigation
남색 레일 안의 메뉴 셋(증빙 현황·회의록 보관함·회의록 작성), 아이콘 + 글자, 높이 38px. 평소 레일 글자색, 호버는 호버 남색 면 + 흰 글자, 선택은 선택 남색 면 + 흰 굵은 글자. 레일 바닥에 이름, 저장 상태(8px 점: 저장됨 초록, 대기 노랑, 오프라인 노랑 테두리, 오류 자홍, 잠김 회색), 잠그기. 1180px 이하는 위 막대, 740px 이하는 메뉴 셋이 균등 세 칸.

### 얕은 물 띠 (Signature)
증빙 현황 머리 아래, 작업면 가장자리까지 닿는 얕은 물 띠. 첫 줄은 요약 문장(증빙 대상·대조 완료·대조 대기·보완 필요·분류 필요·합계, 가운뎃점으로 구분)과 그 오른쪽 범례(표지 + 이름 + 굵은 거래 수, 자리가 모자라면 다음 줄로), 둘째 줄은 띠 너비 전체를 쓰는 수심도다. 처음 온 사람도 범례로 표지를 읽는다.
- **완료 상태:** 고른 기간의 증빙 대상이 모두 대조되고 분류할 것이 없으면, 요약 문장이 한 줄로 바뀐다 — 14px 초록 원 표지(스프라이트 `b-ok`) + "2026년 12월 증빙 대상 N건을 모두 대조했습니다."(또는 "전체 기간 …")를 완료 글자 초록으로, 이어서 "· 합계 …원".
- **범례 숫자:** 거래 수다. 네 칸이 모두 있으면 있음, 보완할 칸이 있으면 보완, 없는 칸이 하나라도 있으면 없음 — 수심도 부표와 같은 기준이라 셋을 더하면 요약 문장의 증빙 대상 수가 된다(그래서 거래 수를 따로 적지 않는다). 대상 아님은 표지와 이름만.

### 수심도 (Signature)
요약 띠 둘째 줄(`sounding.js`). 고른 기간(전체 기간이면 첫 달 1일부터 마지막 달 말일까지)의 증빙 대상 거래를 거래일 자리에 부표 하나씩 찍는다. 거래를 자르거나 "외 N건"으로 줄이지 않는다 — 수백 건이어도 모두 그린다. 격자·배경 면·그림자 없이 바닥선과 부표 색만 쓴다.
- **가로:** 실제 날짜 비율. 하루 칸이 9px보다 좁으면 주(월요일 시작)로, 그래도 좁으면 달로 묶는다.
- **세로:** 같은 칸의 거래를 위로 쌓는다. 없음이 바닥, 그 위 보완, 맨 위 있음(같은 상태끼리는 날짜순)이라 날마다 빠진 것의 양을 견줄 수 있다. 그림 높이는 40px 고정 — 기간을 바꿔도 아래 표가 오르내리지 않고, 짚은 거래의 설명이 부표 위 빈자리에 들어간다.
- **부표 크기:** 가장 높이 쌓인 칸도 들어가는 가장 큰 크기(10 · 8 · 6 · 5 · 4 · 3px, 칸 사이 1px). 8px 이상은 스프라이트 부표(`b-ok` · `b-part` · `b-miss`), 더 작으면 네모 — 있음은 속 빈 초록 네모(1px), 보완은 잉크 0.8px 테두리의 노랑, 없음은 꽉 찬 자홍. 있음과 없음은 밝기가 거의 같아(1.18:1) 속 빈 네모로 갈라 둔다 — 색을 못 봐도 셋이 다르다. 3px로도 넘치면 높이를 96px까지 늘리고, 그래도 모자라면 줄을 조금씩 겹친다.
- **축:** 바닥 1px 선(`--ink-3`)과 3px 눈금, 캡션 크기 `--ink-2` 글자. 한 달이면 1 · 8 · 15 · 22 · 29일(1일은 "12월 1일" 굵게), 더 길면 달 첫날(굵게)과 자리가 되면 15일. 달 칸이 좁으면 첫 달만 "1월"이고 나머지는 숫자만, 해를 넘기면 "2027년 1월". 실제 글자 폭으로 재어 겹치는 글자는 빼고 눈금은 남긴다.
- **짚기와 열기:** 마우스는 가장 가까운 부표(세로 거리는 덜 따진다)를 짚는다 — 부표를 두른 2px 남색 테두리(2px 띄움)와 설명 상자(흰 면, `--ink-2` 1px 테두리, 4px 모서리, 그림자 없음: "12월 2일 한우마을 식당 · 248,000원 · 대조 대기"). 설명 상자는 부표 위 빈자리(띠의 줄 사이 8px까지)에 들어가면 위에, 아니면 요약 문장을 덮지 않게 날짜 축 바로 아래에 뜬다. 누르면 그 거래가 표와 상세에서 열리고, 칩·검색에 가려져 있으면 풀고 그 쪽으로 넘긴다. 열린 거래는 테두리가 아니라 날짜 축 밑에 붙은 남색 막대(3px, 부표 너비 + 4px)로 표시해, 짚은 테두리와 겹쳐 보이지 않는다. 손가락은 한 번 누르면 설명 끝에 " · 한 번 더 누르면 엽니다"가 붙고, 한 번 더 누르면 열고 설명을 걷는다. 키보드는 listbox(aria-activedescendant): 좌우 화살표는 이웃 날짜 칸의 같은 높이로(칸이 낮으면 맨 위), 위아래는 같은 칸 안에서 한 줄씩(여러 칸으로 놓인 날도 화면 그대로), Home · End, Enter · Space로 연다. 처음 들어오면 열린 거래, 없으면 첫 없음 거래에서 시작한다.
- **움직임:** 상태가 바뀐 거래의 부표만 표의 표지와 같은 `buoySnap`(0.18s `steps(2, jump-end)`)으로 자리 잡는다. 크기만 바뀐 부표는 그대로, 줄어든 움직임 설정이면 바로 바뀐다.

### 부표 표지와 점검표 (Signature)
거래 표의 표지 네 칸과 상세의 점검표가 같은 모양 문법을 쓴다. 표지 칸을 누르면 그 거래가 열리고 상세의 해당 항목으로 간다. 점검표는 18px 표지 · 항목 이름(52px) · 내용 · 썸네일/바로 가기 세 칸, 줄 사이 옅은 선. 표지가 바뀌면(표의 줄, 상세 점검표, 수심도 부표 모두 — 상태가 바뀐 표지만) 1.7배에서 제 크기로 두 단계(0.18s `steps(2, jump-end)`) 끊어 돌아온다. 줄어든 움직임 설정이면 바로 바뀐다.
- **도착:** 표의 표지 칸을 눌러 연 거래는 상세 칸의 그 항목에 스크롤 없이 바로 놓인다. 부드러운 스크롤은 이미 열린 거래 안의 '바로 가기'에만 쓰고, 줄어든 움직임 설정이면 모든 이동이 즉시다.

### 회의록 양식 (Signature)
흰 종이, 35×4px 남색 머리 띠, 넓게 벌린 제목, 남색 2px 윗선의 항목 표(이름 칸 84px 더 얕은 물), 본문 1.83 줄 간격, 첨부 목록. 화면에서는 책상(mat) 위 A4로, 인쇄에서는 테두리 없이 그대로 증빙 서류가 된다. AI 초안은 경고 색 "초안" 꼬리표를 단다.

### Toast / Dialog
알림 토스트는 화면 아래 가운데, 남먹 바탕 + 흰 글자 + 6px. 나타날 때 처음부터 불투명하고, 위치만 두 단계(각 90ms)로 8→4→0px 끊어 올라온다(`transition: transform .18s steps(2, jump-end)`, 투명도 단계 없음). 줄어든 움직임 설정이면 바로 놓인다. 대화상자는 최대 440px, 24px 안쪽 여백, 8px 모서리, 1px 선, 남색 반투명 막, 제목은 Sheet 단계.

## Do's and Don'ts

### Do:
- **Do** 이 문서는 `/moarok`(`public/moarok/`)에만 적용한다. 홈페이지는 `components/home/`, 관리자·포털은 `app/saas-theme.css`와 `CLAUDE.md` 3절을 따른다.
- **Do** 화면 글자는 모두 한국어로 쓴다.
- **Do** 색은 `public/moarok/style.css` `:root` 토큰으로만 쓴다(필요하면 토큰을 먼저 더한다).
- **Do** 증빙 상태는 부표 표지 넷(원·삼각·✕·줄표)과 그 이름으로 보이고, 목록·수심도·범례·점검표가 같은 문법을 쓴다.
- **Do** 금액·날짜·승인번호는 고정폭 숫자로, 금액 아래에는 같은 축척의 막대를 둔다.
- **Do** 상태 변화는 페이드 없이 두 단계(각 90ms)로 끊고, `prefers-reduced-motion`에서는 끈다.
- **Do** 글자 크기와 모서리는 `:root`의 `--text-*`·`--radius*` 토큰으로 쓴다(회의록 양식과 인쇄 pt는 예외).
- **Do** 손가락 화면에서 누를 곳은 44px 이상, 입력 글자는 16px 이상으로 둔다.
- **Do** 인쇄·PDF 양식은 필수 항목(일시·주제·작성자/참석자·주요내용·사진)을 빠뜨리지 않는다.

### Don't:
- **Don't** 이 세계(남색 레일·얕은 물 띠·부표 표지·토큰 이름)를 홈페이지나 관리자·포털 화면에 가져가지 않는다.
- **Don't** 그림자(`box-shadow`·`drop-shadow`·글자 그림자)를 쓰지 않는다.
- **Don't** "PUH Noto Sans KR" 말고 다른 글꼴을 더하지 않는다.
- **Don't** 새 UI 라이브러리·아이콘 패키지·아이콘 글꼴을 더하지 않는다.
- **Don't** 아이콘이나 상태 표지를 ●▲✕ 같은 유니코드 글자나 이모지로 그리지 않는다. 스프라이트 SVG 심볼만 쓴다.
- **Don't** 상태색(초록·노랑·자홍)을 버튼·배경·장식에 칠하지 않는다. 노랑을 글자색으로 쓰지 않는다.
- **Don't** 증빙 "없음"의 자홍과 삭제·오류의 위험 빨강을 바꿔 쓰지 않는다.
- **Don't** 회색 숫자 타일 네 개나 색 배지만 달린 목록으로 요약을 대신하지 않는다.
