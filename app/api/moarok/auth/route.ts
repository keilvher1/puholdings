import { NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import {
  MOAROK_COOKIE,
  checkPassword,
  clientKey,
  fail,
  fromThisSite,
  hasMoarokSession,
  loginBlocked,
  recordLoginFailure,
  sessionCookie,
} from "@/lib/moarok"

// 모아록 접속 비밀번호. 맞으면 30일짜리 HttpOnly 쿠키(moarok_token)를 준다.
// 공유 자료(/api/moarok/sync·files), 파일 내려받기(/api/file?pathname=moarok/…), AI 호출이 모두 이 쿠키를 확인한다.

export const runtime = "nodejs"

export async function GET(request: Request) {
  return NextResponse.json({ ok: await hasMoarokSession(request) }, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request) {
  if (!fromThisSite(request)) return fail(403, "모아록 화면에서만 들어올 수 있습니다.")
  const sql = getDb()
  if (!sql) return fail(503, "지금은 들어갈 수 없습니다. 잠시 후 다시 시도해 주세요.")
  let password = ""
  try {
    const body = await request.json()
    password = typeof body?.password === "string" ? body.password.trim() : ""
  } catch {
    return fail(400, "비밀번호를 입력해 주세요.")
  }
  if (!password || password.length > 100) return fail(400, "비밀번호를 입력해 주세요.")

  const client = clientKey(request)
  try {
    const blocked = await loginBlocked(sql, client)
    if (blocked) return fail(429, blocked)
    const result = await checkPassword(sql, password)
    if (result === "unset") return fail(503, "접속 비밀번호가 아직 설정되지 않았습니다.")
    if (result === "bad") {
      await recordLoginFailure(sql, client)
      return fail(401, "비밀번호가 맞지 않습니다.")
    }
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
    response.cookies.set(await sessionCookie(sql))
    return response
  } catch (e) {
    console.error("[moarok/auth] login failed", e)
    return fail(503, "지금은 들어갈 수 없습니다. 잠시 후 다시 시도해 주세요.")
  }
}

// 잠그기: 이 브라우저의 세션만 지운다.
export async function DELETE(request: Request) {
  if (!fromThisSite(request)) return fail(403, "모아록 화면에서만 잠글 수 있습니다.")
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  response.cookies.set({ name: MOAROK_COOKIE, value: "", path: "/", maxAge: 0 })
  return response
}
