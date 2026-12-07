-- 2026-moarok-shared.sql
-- 모아록(/moarok) 공유 공간: 회의록·카드 거래·영수증·내역서 원본·회의 사진을 서버에 두고 비밀번호를 아는 모두가 같은 자료를 본다.
-- 화면은 브라우저 IndexedDB를 그대로 쓰고 바뀐 기록만 이 테이블과 주고받는다(seq 순서로 증분 동기화).
-- 파일(이미지·PDF·엑셀)은 Vercel Blob(private) moarok/files/{sha256}.{확장자} 에 두고 data 안에는 경로만 남긴다.
-- 접속 비밀번호 해시는 moarok_settings에만 둔다(공개 저장소라 이 파일이나 코드에 넣지 않는다).

CREATE SEQUENCE IF NOT EXISTS moarok_records_seq;

CREATE TABLE IF NOT EXISTS moarok_records (
  store VARCHAR(20) NOT NULL,
  id TEXT NOT NULL,
  data JSONB,
  deleted BOOLEAN NOT NULL DEFAULT false,
  seq BIGINT NOT NULL,
  client VARCHAR(64),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (store, id),
  CONSTRAINT moarok_records_store_check CHECK (store IN ('documents', 'charges', 'approvalFiles', 'statements', 'meetingPhotos'))
);
CREATE INDEX IF NOT EXISTS moarok_records_seq_idx ON moarok_records (seq);

-- 덮어쓰기·삭제 전 상태를 되살릴 수 있게 쓰기마다 남긴다.
CREATE TABLE IF NOT EXISTS moarok_record_history (
  hid BIGSERIAL PRIMARY KEY,
  store VARCHAR(20) NOT NULL,
  id TEXT NOT NULL,
  data JSONB,
  deleted BOOLEAN NOT NULL,
  seq BIGINT NOT NULL,
  client VARCHAR(64),
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moarok_record_history_key_idx ON moarok_record_history (store, id, hid);

CREATE TABLE IF NOT EXISTS moarok_settings (
  key VARCHAR(40) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 비밀번호 틀린 시도(접속지별·전체 시간당 한도). 접속 IP는 해시로만.
CREATE TABLE IF NOT EXISTS moarok_login_failures (
  id BIGSERIAL PRIMARY KEY,
  client VARCHAR(64) NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moarok_login_failures_at_idx ON moarok_login_failures (at);

-- 하루 쓰기 양(기록·파일 수·바이트) — 실수나 남용으로 저장소가 넘치지 않게.
CREATE TABLE IF NOT EXISTS moarok_write_usage (
  day DATE NOT NULL,
  client VARCHAR(64) NOT NULL,
  records INTEGER NOT NULL DEFAULT 0,
  files INTEGER NOT NULL DEFAULT 0,
  bytes BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, client)
);
