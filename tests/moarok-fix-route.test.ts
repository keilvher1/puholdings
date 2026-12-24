import bcrypt from "bcryptjs"
import { beforeEach, describe, expect, it, vi } from "vitest"

// 모아록 회의록 수정 요청(/api/moarok/fix) — 세션 확인, 보낸 칸 검사, 칸별 합치기 쿼리에 넘기는 값.
// DB는 쿼리 문장으로 응답을 고르는 가짜 tagged template.

const PASSWORD_HASH = bcrypt.hashSync("test-pass-4821", 4)
let lastPatch = ""
let lastMember = ""
let itemExists = true

function fakeSql(strings: TemplateStringsArray, ...values: unknown[]) {
  const q = strings.join("?")
  if (q.includes("FROM moarok_settings")) return Promise.resolve([{ value: PASSWORD_HASH }])
  if (q.includes("FROM moarok_login_failures")) return Promise.resolve([{ mine: 0, everyone: 0 }])
  if (q.includes("INSERT INTO moarok_write_usage")) return Promise.resolve([{ records: 1, files: 0, bytes: 0 }])
  if (q.includes("INSERT INTO moarok_fix_edits")) {
    lastPatch = String(values[1])
    lastMember = String(values[2])
    return Promise.resolve(itemExists ? [{ id: values[0], data: JSON.parse(lastPatch), seq: 7, member: lastMember, at: "2026-12-24T01:00:00Z" }] : [])
  }
  if (q.includes("FROM moarok_fix_edits")) return Promise.resolve([{ id: "W52", data: { topic: "새 주제" }, seq: 5, member: "홍길동", updated_at: "x" }])
  if (q.includes("FROM moarok_fix_items")) return Promise.resolve([{ id: "W52", data: { kind: "card", level: "fix" } }])
  return Promise.resolve([])
}
vi.mock("@/lib/db", () => ({ getDb: () => fakeSql }))

import { POST as authPost } from "@/app/api/moarok/auth/route"
import { GET, POST, readPatch } from "@/app/api/moarok/fix/route"

const SITE = { origin: "http://localhost", "x-forwarded-host": "localhost" }
async function cookie() {
  const res = await authPost(new Request("http://localhost/api/moarok/auth", { method: "POST", headers: { ...SITE, "content-type": "application/json" }, body: JSON.stringify({ password: "test-pass-4821" }) }))
  return (res.headers.get("set-cookie") ?? "").split(";")[0]
}
const save = async (body: unknown, headers: Record<string, string> = SITE) =>
  POST(new Request("http://localhost/api/moarok/fix", { method: "POST", headers: { ...headers, cookie: await cookie(), "content-type": "application/json" }, body: JSON.stringify(body) }))

describe("readPatch — 보낸 칸 검사", () => {
  it("아는 칸만 받고, null은 원래대로, 처리 표시는 정렬·중복 제거", () => {
    expect(readPatch({ topic: "주제", people: null, done: [2, 0, 2], date: "2026-07-22", time: "18:30" }))
      .toEqual({ topic: "주제", people: null, done: [0, 2], date: "2026-07-22", time: "18:30" })
    expect(readPatch({ date: "" })).toEqual({ date: "" })
  })
  it("회의 사진은 moarok/files의 그림 경로만, 중복은 하나로, 빈 목록·null도 받는다", () => {
    const a = `moarok/files/${"a".repeat(64)}.jpg`, b = `moarok/files/${"b".repeat(64)}.png`
    expect(readPatch({ photos: [a, b, a] })).toEqual({ photos: [a, b] })
    expect(readPatch({ photos: [] })).toEqual({ photos: [] })
    expect(readPatch({ photos: null })).toEqual({ photos: null })
    expect(readPatch({ photos: ["submissions/x.jpg"] })).toContain("회의 사진")
    expect(readPatch({ photos: [`moarok/files/${"a".repeat(64)}.pdf`] })).toContain("회의 사진")
    expect(readPatch({ photos: Array.from({ length: 13 }, (_, i) => `moarok/files/${String(i).padStart(64, "0")}.jpg`) })).toContain("12장")
  })
  it("모르는 칸·틀린 날짜·너무 긴 글·빈 내용은 문구로 돌려준다", () => {
    expect(readPatch({ amount: "1" })).toBe("저장할 칸이 올바르지 않습니다.")
    expect(readPatch({ date: "7/22" })).toContain("회의 날짜")
    expect(readPatch({ time: "6:30 PM" })).toContain("회의 시각")
    expect(readPatch({ topic: "가".repeat(301) })).toContain("너무 깁니다")
    expect(readPatch({ done: [-1] })).toContain("처리한 항목")
    expect(readPatch({})).toBe("저장할 내용이 없습니다.")
    expect(readPatch(null)).toBe("저장할 내용이 없습니다.")
  })
})

describe("/api/moarok/fix", () => {
  beforeEach(() => {
    itemExists = true
    lastPatch = ""
  })

  it("세션 없으면 GET·POST 모두 401", async () => {
    expect((await GET(new Request("http://localhost/api/moarok/fix"))).status).toBe(401)
    const res = await POST(new Request("http://localhost/api/moarok/fix", { method: "POST", headers: SITE, body: "{}" }))
    expect(res.status).toBe(401)
  })

  it("처음 GET은 항목과 고친 값을 함께, since가 있으면 고친 값만", async () => {
    const c = await cookie()
    const first = await (await GET(new Request("http://localhost/api/moarok/fix", { headers: { cookie: c } }))).json()
    expect(first.items).toEqual([{ id: "W52", kind: "card", level: "fix" }])
    expect(first.edits[0]).toMatchObject({ id: "W52", seq: 5, member: "홍길동" })
    expect(first.cursor).toBe(5)
    const next = await (await GET(new Request("http://localhost/api/moarok/fix?since=5", { headers: { cookie: c } }))).json()
    expect(next.items).toBeUndefined()
  })

  it("POST는 검사한 칸만 쿼리에 넘기고 이름을 남긴다", async () => {
    const res = await save({ id: "W52", member: " 홍길동 ", patch: { topic: "고친 주제", note: null } })
    expect(res.status).toBe(200)
    expect(JSON.parse(lastPatch)).toEqual({ topic: "고친 주제", note: null })
    expect(lastMember).toBe("홍길동")
    expect((await res.json()).edit).toMatchObject({ id: "W52", seq: 7 })
  })

  it("이름 없음·틀린 칸은 400, 없는 건은 404, 다른 사이트는 403", async () => {
    expect((await save({ id: "W52", member: "", patch: { topic: "x" } })).status).toBe(400)
    expect((await save({ id: "W52", member: "홍길동", patch: { amount: 1 } })).status).toBe(400)
    itemExists = false
    expect((await save({ id: "W99", member: "홍길동", patch: { topic: "x" } })).status).toBe(404)
    expect((await save({ id: "W52", member: "홍길동", patch: { topic: "x" } }, { origin: "https://evil.example", "x-forwarded-host": "localhost" })).status).toBe(403)
  })
})
