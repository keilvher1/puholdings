import bcrypt from "bcryptjs"
import { SignJWT, jwtVerify } from "jose"
import { NextResponse } from "next/server"
import { createHash } from "node:crypto"
import { getDb } from "@/lib/db"
import { resolveJwtSecret } from "@/lib/jwt-secret"

// 모아록(/moarok) 서버 공용: 접속 비밀번호 세션, 같은 사이트 확인, 사용량 상한.
// 비밀번호 해시는 moarok_settings(password_hash)에만 있다 — 공개 저장소라 코드·마이그레이션에 넣지 않는다.

export type Sql = NonNullable<ReturnType<typeof getDb>>
export const MOAROK_COOKIE = "moarok_token"
const SESSION_DAYS = 30

export function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } })
}

// 같은 사이트의 모아록 화면에서 보낸 요청만 받는다(브라우저는 POST에 Origin을 붙인다).
export function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin")
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  if (!origin || !host) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export function clientKey(request: Request): string {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  return createHash("sha256").update(ip).digest("hex").slice(0, 32)
}

function cookieFrom(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=")
    if (key === name) return decodeURIComponent(rest.join("="))
  }
  return null
}

// 비밀번호를 바꾸면 예전 세션이 모두 끊기도록 토큰에 해시 지문(pv)을 넣는다.
const fingerprint = (hash: string) => createHash("sha256").update(hash).digest("hex").slice(0, 16)
let cached: { hash: string | null; at: number } | null = null

async function passwordHash(sql: Sql): Promise<string | null> {
  if (cached && Date.now() - cached.at < 60_000) return cached.hash
  const [row] = await sql`SELECT value FROM moarok_settings WHERE key = 'password_hash'`
  cached = { hash: (row?.value as string | undefined) ?? null, at: Date.now() }
  return cached.hash
}

export async function hasMoarokSession(request: Request): Promise<boolean> {
  const token = cookieFrom(request, MOAROK_COOKIE)
  const sql = getDb()
  if (!token || !sql) return false
  try {
    const { payload } = await jwtVerify(token, resolveJwtSecret())
    if (payload.role !== "moarok") return false
    const hash = await passwordHash(sql)
    return !!hash && payload.pv === fingerprint(hash)
  } catch {
    return false
  }
}

export async function checkPassword(sql: Sql, password: string): Promise<"ok" | "bad" | "unset"> {
  const hash = await passwordHash(sql)
  if (!hash) return "unset"
  return (await bcrypt.compare(password, hash)) ? "ok" : "bad"
}

export async function sessionCookie(sql: Sql) {
  const hash = await passwordHash(sql)
  const token = await new SignJWT({ role: "moarok", pv: fingerprint(hash ?? "") })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(resolveJwtSecret())
  return {
    name: MOAROK_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  }
}

// 함께 쓰는 비밀번호 하나로 여는 공간이라 추측 시도를 막는다 — 접속지별 15분에 8번, 전체 1시간에 300번 틀리면 잠시 막는다.
// 비밀번호는 scripts/moarok-set-password.mjs로 8자 이상(숫자만은 불가)으로 정한다.
export async function loginBlocked(sql: Sql, client: string): Promise<string | null> {
  const [row] = await sql`
    SELECT COUNT(*) FILTER (WHERE client = ${client} AND at > now() - interval '15 minutes') AS mine,
           COUNT(*) AS everyone
    FROM moarok_login_failures
    WHERE at > now() - interval '1 hour'`
  if (Number(row.mine) >= 8) return "비밀번호를 여러 번 틀렸습니다. 15분 뒤에 다시 시도해 주세요."
  if (Number(row.everyone) >= 300) return "비밀번호 시도가 많아 잠시 막아 두었습니다. 1시간 뒤에 다시 시도해 주세요."
  return null
}

export async function recordLoginFailure(sql: Sql, client: string) {
  await sql`INSERT INTO moarok_login_failures (client) VALUES (${client})`
  await sql`DELETE FROM moarok_login_failures WHERE at < now() - interval '7 days'`
}

// ---- AI(Claude) 하루 상한: 문자 인식과 회의록 정리가 함께 쓴다(moarok_ocr_usage) ----
const positiveInt = (value: string | undefined, fallback: number) => {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : fallback
}
const CLIENT_DAILY_REQUESTS = positiveInt(process.env.MOAROK_OCR_CLIENT_DAILY, 200)
const DAILY_REQUESTS = positiveInt(process.env.MOAROK_OCR_DAILY, 1000)
const DAILY_INPUT_TOKENS = positiveInt(process.env.MOAROK_OCR_DAILY_TOKENS, 5_000_000)

// 요청 1건을 먼저 세고(동시 요청이 상한을 함께 넘지 않도록) 오늘 합계를 확인한다.
export async function reserveAi(sql: Sql, client: string): Promise<string | null> {
  const [mine] = await sql`
    INSERT INTO moarok_ocr_usage (day, client, requests)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, ${client}, 1)
    ON CONFLICT (day, client)
    DO UPDATE SET requests = moarok_ocr_usage.requests + 1, updated_at = now()
    RETURNING requests`
  const [all] = await sql`
    SELECT COALESCE(SUM(requests), 0) AS requests, COALESCE(SUM(input_tokens), 0) AS input_tokens
    FROM moarok_ocr_usage
    WHERE day = (now() AT TIME ZONE 'Asia/Seoul')::date`
  if (Number(mine.requests) > CLIENT_DAILY_REQUESTS) return "오늘 이 접속 위치에서 쓸 수 있는 AI 횟수를 모두 썼습니다."
  if (Number(all.requests) > DAILY_REQUESTS || Number(all.input_tokens) > DAILY_INPUT_TOKENS) {
    return "오늘 AI 사용량이 많아 잠시 멈췄습니다."
  }
  return null
}

export async function recordAiTokens(sql: Sql, client: string, usage: { input_tokens: number; output_tokens: number }) {
  await sql`
    UPDATE moarok_ocr_usage
    SET input_tokens = input_tokens + ${usage.input_tokens},
        output_tokens = output_tokens + ${usage.output_tokens},
        updated_at = now()
    WHERE day = (now() AT TIME ZONE 'Asia/Seoul')::date AND client = ${client}`
}

// ---- 공유 공간 쓰기 하루 상한(기록·파일·바이트) ----
const DAILY_RECORDS = positiveInt(process.env.MOAROK_DAILY_RECORDS, 20_000)
const DAILY_FILES = positiveInt(process.env.MOAROK_DAILY_FILES, 5_000)
const DAILY_BYTES = positiveInt(process.env.MOAROK_DAILY_BYTES, 2_000_000_000)

export async function reserveWrites(sql: Sql, client: string, add: { records?: number; files?: number; bytes?: number }) {
  const [row] = await sql`
    INSERT INTO moarok_write_usage (day, client, records, files, bytes)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, ${client}, ${add.records ?? 0}, ${add.files ?? 0}, ${add.bytes ?? 0})
    ON CONFLICT (day, client) DO UPDATE SET
      records = moarok_write_usage.records + EXCLUDED.records,
      files = moarok_write_usage.files + EXCLUDED.files,
      bytes = moarok_write_usage.bytes + EXCLUDED.bytes,
      updated_at = now()
    RETURNING records, files, bytes`
  if (Number(row.records) > DAILY_RECORDS || Number(row.files) > DAILY_FILES || Number(row.bytes) > DAILY_BYTES) {
    return "오늘 이 접속 위치에서 올릴 수 있는 양을 넘었습니다. 내일 다시 시도해 주세요."
  }
  return null
}
