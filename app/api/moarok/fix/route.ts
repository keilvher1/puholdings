import { NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { clientKey, fail, fromThisSite, hasMoarokSession, reserveWrites } from "@/lib/moarok"

// 모아록 회의록 수정 요청(/moarok/fix, public/moarok/fix.js). 모아록 비밀번호 세션으로 연다.
// GET: 처음(since=0)에는 항목 전부와 고친 값 전부, 그 뒤로는 ?since=seq 이후 바뀐 고친 값만.
// POST { id, patch, member }: 한 항목의 고친 칸(글 칸·처리 표시·회의 사진 목록)만 보낸다. 칸별로 합치고(null은 원래대로) 쓰기마다 이력을 남긴다.
// 모아록 기록(moarok_records)은 건드리지 않는다.

export const runtime = "nodejs"

const TEXT_LIMITS: Record<string, number> = { topic: 300, people: 2000, body: 10000, note: 500, memo: 2000 }
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}$/
const MAX_ISSUES = 50
// 회의 사진: 모아록 파일 저장소(moarok/files/{sha256}.확장자)에 있는 그림만, 한 건에 12장까지.
const PHOTO = /^moarok\/files\/[0-9a-f]{64}\.(jpg|png|webp|gif)$/
const MAX_PHOTOS = 12

type Patch = Record<string, string | number[] | string[] | null>

// 보낸 칸을 확인해 저장할 모양으로 돌려준다. 틀리면 화면에 보일 문구.
export function readPatch(raw: unknown): Patch | string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "저장할 내용이 없습니다."
  const out: Patch = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const known = key === "done" || key === "photos" || key === "date" || key === "time" || key in TEXT_LIMITS
    if (!known) return "저장할 칸이 올바르지 않습니다."
    if (value === null) {
      out[key] = null
    } else if (key === "done") {
      if (!Array.isArray(value) || value.length > MAX_ISSUES || !value.every((n) => Number.isInteger(n) && n >= 0 && n < MAX_ISSUES)) {
        return "처리한 항목 표시가 올바르지 않습니다."
      }
      out.done = [...new Set(value as number[])].sort((a, b) => a - b)
    } else if (key === "photos") {
      if (!Array.isArray(value) || value.length > MAX_PHOTOS || !value.every((p) => typeof p === "string" && PHOTO.test(p))) {
        return `회의 사진 목록이 올바르지 않습니다(${MAX_PHOTOS}장까지).`
      }
      out.photos = [...new Set(value as string[])]
    } else if (key === "date" || key === "time") {
      if (typeof value !== "string" || (value && !(key === "date" ? DATE : TIME).test(value))) {
        return key === "date" ? "회의 날짜를 2026-07-22처럼 적어 주세요." : "회의 시각을 18:30처럼 적어 주세요."
      }
      out[key] = value
    } else {
      if (typeof value !== "string") return "저장할 칸이 올바르지 않습니다."
      if (value.length > TEXT_LIMITS[key]) return `글이 너무 깁니다(${TEXT_LIMITS[key].toLocaleString("ko-KR")}자까지).`
      out[key] = value
    }
  }
  return Object.keys(out).length ? out : "저장할 내용이 없습니다."
}

const edit = (r: Record<string, unknown>) => ({
  id: r.id as string,
  data: r.data,
  seq: Number(r.seq),
  member: (r.member as string | null) ?? "",
  at: r.at ?? r.updated_at,
})

export async function GET(request: Request) {
  if (!(await hasMoarokSession(request))) return fail(401, "비밀번호를 입력해 주세요.", { locked: true })
  const sql = getDb()
  if (!sql) return fail(503, "수정 요청을 불러올 수 없습니다.")
  const since = Math.max(0, Number(new URL(request.url).searchParams.get("since")) || 0)
  try {
    const rows = await sql`SELECT id, data, seq, member, updated_at FROM moarok_fix_edits WHERE seq > ${since} ORDER BY seq`
    const edits = rows.map(edit)
    const cursor = edits.length ? edits[edits.length - 1].seq : since
    const items = since === 0
      ? (await sql`SELECT id, data FROM moarok_fix_items ORDER BY sort`).map((r) => ({ ...r.data, id: r.id }))
      : undefined
    return NextResponse.json({ items, edits, cursor }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[moarok/fix] load failed", e)
    return fail(503, "수정 요청을 불러올 수 없습니다.")
  }
}

export async function POST(request: Request) {
  if (!fromThisSite(request)) return fail(403, "모아록 화면에서만 저장할 수 있습니다.")
  if (!(await hasMoarokSession(request))) return fail(401, "비밀번호를 입력해 주세요.", { locked: true })
  const sql = getDb()
  if (!sql) return fail(503, "고친 내용을 저장할 수 없습니다.")

  let body: { id?: unknown; patch?: unknown; member?: unknown }
  try {
    body = await request.json()
  } catch {
    return fail(400, "저장할 내용을 읽을 수 없습니다.")
  }
  const id = typeof body?.id === "string" ? body.id : ""
  const member = typeof body?.member === "string" ? body.member.trim() : ""
  if (!id || id.length > 40) return fail(400, "어느 건인지 알 수 없습니다.")
  if (!member || member.length > 40) return fail(400, "이름을 먼저 적어 주세요. 누가 고쳤는지 함께 남습니다.")
  const patch = readPatch(body.patch)
  if (typeof patch === "string") return fail(400, patch)

  const client = clientKey(request)
  const limited = await reserveWrites(sql, client, { records: 1 })
  if (limited) return fail(429, limited)

  const json = JSON.stringify(patch)
  try {
    const [row] = await sql`
      WITH item AS (
        SELECT id FROM moarok_fix_items WHERE id = ${id} AND data->>'kind' = 'card'
      ), saved AS (
        INSERT INTO moarok_fix_edits (id, data, seq, member, updated_at)
        SELECT id, jsonb_strip_nulls(${json}::jsonb), nextval('moarok_fix_seq'), ${member}, now() FROM item
        ON CONFLICT (id) DO UPDATE SET
          data = jsonb_strip_nulls(moarok_fix_edits.data || ${json}::jsonb),
          seq = EXCLUDED.seq, member = EXCLUDED.member, updated_at = now()
        RETURNING id, data, seq, member
      )
      INSERT INTO moarok_fix_history (id, patch, data, seq, member, client)
      SELECT id, ${json}::jsonb, data, seq, member, ${client} FROM saved
      RETURNING id, data, seq, member, at`
    if (!row) return fail(404, "이 건을 찾을 수 없습니다. 화면을 새로 고쳐 주세요.")
    return NextResponse.json({ edit: edit(row) }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[moarok/fix] save failed", e)
    return fail(503, "고친 내용을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.")
  }
}
