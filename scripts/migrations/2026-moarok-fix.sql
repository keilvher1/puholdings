-- 2026-moarok-fix.sql
-- 모아록 회의록 수정 요청(/moarok/fix): 검토에서 고칠 내용이 나온 회의록을 팀이 함께 고치는 공간.
-- 항목(원래 회의록·고칠 내용·사진 경로)은 담당자가 스크립트로 넣고, 화면은 고친 값만 저장한다.
-- 모아록 기록(moarok_records)은 건드리지 않는다. 고친 값은 담당자가 확인한 뒤 따로 반영한다.
-- 사진·전표 그림은 Vercel Blob(private) moarok/fix/{sha256}.jpg 에 두고 /api/file(모아록 세션)으로 연다.
-- 회의록 내용·검토 내용은 공개 저장소에 넣지 않는다(이 파일은 틀만).

CREATE SEQUENCE IF NOT EXISTS moarok_fix_seq;

-- 항목: data = { kind: 'card' | 'missing', ... } — 화면이 그대로 그린다.
CREATE TABLE IF NOT EXISTS moarok_fix_items (
  id VARCHAR(40) PRIMARY KEY,
  sort INTEGER NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 항목별 고친 값(칸별로 합친다 — 두 사람이 다른 칸을 고치면 둘 다 남는다).
CREATE TABLE IF NOT EXISTS moarok_fix_edits (
  id VARCHAR(40) PRIMARY KEY REFERENCES moarok_fix_items(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  seq BIGINT NOT NULL,
  member VARCHAR(40),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moarok_fix_edits_seq_idx ON moarok_fix_edits (seq);

-- 쓰기마다 보낸 칸과 합친 결과를 남긴다(덮어쓴 내용을 되살릴 수 있게).
CREATE TABLE IF NOT EXISTS moarok_fix_history (
  hid BIGSERIAL PRIMARY KEY,
  id VARCHAR(40) NOT NULL,
  patch JSONB NOT NULL,
  data JSONB NOT NULL,
  seq BIGINT NOT NULL,
  member VARCHAR(40),
  client VARCHAR(64),
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moarok_fix_history_id_idx ON moarok_fix_history (id, hid);
