-- 2026-moarok-ocr-usage.sql
-- 모아록(/moarok) AI 문자 인식 사용량. 로그인 없는 공개 페이지라 하루 요청 수·토큰에 상한을 둔다.
-- client는 접속 IP를 그대로 저장하지 않고 SHA-256 앞 32자만 남긴다.

CREATE TABLE IF NOT EXISTS moarok_ocr_usage (
  day DATE NOT NULL,
  client VARCHAR(64) NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  input_tokens BIGINT NOT NULL DEFAULT 0,
  output_tokens BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, client)
);
