import { NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { clientKey, fail, fromThisSite, hasMoarokSession, reserveWrites } from "@/lib/moarok"

// 모아록 공유 공간 동기화. 화면(public/moarok/shared-sync.js)은 브라우저 IndexedDB를 그대로 쓰고
// 바뀐 기록만 여기와 주고받는다. GET ?since=seq 로 그 뒤 바뀐 기록을, POST로 자기 변경을 올린다.
// 같은 기록은 나중에 올린 쪽이 이긴다. 모든 쓰기는 moarok_record_history에 남아 되살릴 수 있다.

export const runtime = "nodejs"

const STORES = new Set(["documents", "charges", "approvalFiles", "statements", "meetingPhotos"])
const MAX_CHANGES = 200
const MAX_RECORD_BYTES = 400_000
const PAGE = 500

type Change = { store: string; id: string; data: Record<string, unknown> | null; deleted: boolean }

export async function GET(request: Request) {
  if (!(await hasMoarokSession(request))) return fail(401, "비밀번호를 입력해 주세요.", { locked: true })
  const sql = getDb()
  if (!sql) return fail(503, "공유 자료를 불러올 수 없습니다.")
  const url = new URL(request.url)
  const since = Math.max(0, Number(url.searchParams.get("since")) || 0)
  const limit = Math.min(PAGE, Math.max(1, Number(url.searchParams.get("limit")) || PAGE))
  const rows = await sql`
    SELECT store, id, data, deleted, seq
    FROM moarok_records
    WHERE seq > ${since}
    ORDER BY seq
    LIMIT ${limit + 1}`
  const more = rows.length > limit
  const changes = rows.slice(0, limit).map((r) => ({ store: r.store, id: r.id, data: r.data, deleted: r.deleted, seq: Number(r.seq) }))
  const cursor = changes.length ? changes[changes.length - 1].seq : since
  return NextResponse.json({ changes, cursor, more }, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request) {
  if (!fromThisSite(request)) return fail(403, "모아록 화면에서만 저장할 수 있습니다.")
  if (!(await hasMoarokSession(request))) return fail(401, "비밀번호를 입력해 주세요.", { locked: true })
  const sql = getDb()
  if (!sql) return fail(503, "공유 자료를 저장할 수 없습니다.")

  let body: { changes?: unknown }
  try {
    body = await request.json()
  } catch {
    return fail(400, "저장할 내용을 읽을 수 없습니다.")
  }
  if (!Array.isArray(body.changes) || !body.changes.length) return fail(400, "저장할 내용이 없습니다.")
  if (body.changes.length > MAX_CHANGES) return fail(400, `한 번에 ${MAX_CHANGES}건까지 저장할 수 있습니다.`)

  // 같은 기록이 한 묶음에 두 번 오면 마지막 것만(한 INSERT가 같은 줄을 두 번 고칠 수 없다).
  const latest = new Map<string, Change>()
  for (const raw of body.changes as Record<string, unknown>[]) {
    const store = typeof raw?.store === "string" ? raw.store : ""
    const id = typeof raw?.id === "string" ? raw.id : ""
    const deleted = raw?.deleted === true
    const data = deleted ? null : raw?.data
    if (!STORES.has(store) || !id || id.length > 300) return fail(400, "저장할 기록의 종류나 이름이 올바르지 않습니다.")
    if (!deleted && (!data || typeof data !== "object" || Array.isArray(data))) return fail(400, "저장할 기록이 비어 있습니다.")
    if (!deleted && JSON.stringify(data).length > MAX_RECORD_BYTES) return fail(413, "기록 하나가 너무 큽니다.")
    latest.set(`${store}\u0000${id}`, { store, id, data: data as Record<string, unknown> | null, deleted })
  }
  const changes = [...latest.values()]

  const client = clientKey(request)
  const limited = await reserveWrites(sql, client, { records: changes.length })
  if (limited) return fail(429, limited)

  const rows = await sql`
    WITH input AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb)
        AS x(store text, id text, data jsonb, deleted boolean)
    ), saved AS (
      INSERT INTO moarok_records (store, id, data, deleted, seq, client, updated_at)
      SELECT store, id, data, deleted, nextval('moarok_records_seq'), ${client}, now() FROM input
      ON CONFLICT (store, id) DO UPDATE SET
        data = CASE WHEN EXCLUDED.deleted THEN moarok_records.data ELSE EXCLUDED.data END,
        deleted = EXCLUDED.deleted, seq = EXCLUDED.seq, client = EXCLUDED.client, updated_at = now()
      RETURNING store, id, data, deleted, seq
    )
    INSERT INTO moarok_record_history (store, id, data, deleted, seq, client)
    SELECT store, id, data, deleted, seq, ${client} FROM saved
    RETURNING store, id, seq`
  return NextResponse.json(
    { saved: rows.map((r) => ({ store: r.store, id: r.id, seq: Number(r.seq) })) },
    { headers: { "Cache-Control": "no-store" } },
  )
}
