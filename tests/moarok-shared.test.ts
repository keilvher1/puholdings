import bcrypt from "bcryptjs"
import { createHash } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

// 모아록 공유 공간 — 접속 비밀번호(auth), 기록 동기화(sync), 파일 올리기(files).
// DB는 쿼리 문장으로 응답을 고르는 가짜 tagged template, Vercel Blob put은 가짜로 바꾼다.

const PASSWORD_HASH = bcrypt.hashSync("test-pass-4821", 4)
let failures = 0
let savedJson = ""
let recordRows: Record<string, unknown>[] = []
const { put } = vi.hoisted(() => ({ put: vi.fn(async () => ({})) }))

function fakeSql(strings: TemplateStringsArray, ...values: unknown[]) {
  const q = strings.join("?")
  if (q.includes("FROM moarok_settings")) return Promise.resolve([{ value: PASSWORD_HASH }])
  if (q.includes("FROM moarok_login_failures")) return Promise.resolve([{ mine: failures, everyone: failures }])
  if (q.includes("INSERT INTO moarok_login_failures")) {
    failures++
    return Promise.resolve([])
  }
  if (q.includes("DELETE FROM moarok_login_failures")) return Promise.resolve([])
  if (q.includes("INSERT INTO moarok_write_usage")) return Promise.resolve([{ records: 1, files: 1, bytes: 1 }])
  if (q.includes("jsonb_to_recordset")) {
    savedJson = String(values[0])
    const input = JSON.parse(savedJson) as { store: string; id: string }[]
    return Promise.resolve(input.map((c, i) => ({ store: c.store, id: c.id, seq: 100 + i })))
  }
  if (q.includes("FROM moarok_records")) return Promise.resolve(recordRows)
  return Promise.resolve([])
}
vi.mock("@/lib/db", () => ({ getDb: () => fakeSql }))
vi.mock("@vercel/blob", () => ({ put }))

import { GET as authGet, POST as authPost } from "@/app/api/moarok/auth/route"
import { POST as filesPost } from "@/app/api/moarok/files/route"
import { GET as syncGet, POST as syncPost } from "@/app/api/moarok/sync/route"
import { hasMoarokSession } from "@/lib/moarok"

const SITE = { origin: "http://localhost", "x-forwarded-host": "localhost" }
const login = (password: string, headers: Record<string, string> = SITE) =>
  authPost(new Request("http://localhost/api/moarok/auth", { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ password }) }))

async function sessionCookie() {
  failures = 0
  const res = await login("test-pass-4821")
  const cookie = res.headers.get("set-cookie") ?? ""
  return cookie.split(";")[0]
}

describe("POST /api/moarok/auth — 접속 비밀번호", () => {
  beforeEach(() => {
    failures = 0
  })

  it("틀리면 401이고 실패를 남긴다, 맞으면 HttpOnly 세션 쿠키", async () => {
    const bad = await login("0000")
    expect(bad.status).toBe(401)
    expect(failures).toBe(1)
    const ok = await login("test-pass-4821")
    expect(ok.status).toBe(200)
    const cookie = ok.headers.get("set-cookie") ?? ""
    expect(cookie).toMatch(/^moarok_token=/)
    expect(cookie.toLowerCase()).toContain("httponly")
  })

  it("세션 쿠키가 있으면 GET이 ok, 위조·다른 토큰이면 아니다", async () => {
    const cookie = await sessionCookie()
    const res = await authGet(new Request("http://localhost/api/moarok/auth", { headers: { cookie } }))
    expect(await res.json()).toEqual({ ok: true })
    expect(await hasMoarokSession(new Request("http://localhost", { headers: { cookie: cookie + "x" } }))).toBe(false)
    expect(await hasMoarokSession(new Request("http://localhost"))).toBe(false)
  })

  it("한 접속지에서 8번 틀리면 15분 동안 막는다(429), 다른 사이트에서 오면 403", async () => {
    failures = 8
    expect((await login("test-pass-4821")).status).toBe(429)
    expect((await login("test-pass-4821", { origin: "https://evil.example", "x-forwarded-host": "localhost" })).status).toBe(403)
  })
})

describe("/api/moarok/sync — 공유 기록", () => {
  it("세션이 없으면 GET·POST 모두 401 + locked", async () => {
    const get = await syncGet(new Request("http://localhost/api/moarok/sync?since=0"))
    expect(get.status).toBe(401)
    expect(await get.json()).toMatchObject({ locked: true })
    const post = await syncPost(new Request("http://localhost/api/moarok/sync", { method: "POST", headers: SITE, body: "{}" }))
    expect(post.status).toBe(401)
  })

  it("올린 변경은 한 묶음 SQL로 저장하고(같은 기록은 마지막 것만) 새 seq를 돌려준다", async () => {
    const cookie = await sessionCookie()
    const changes = [
      { store: "charges", id: "c1", data: { id: "c1", amount: 1 } },
      { store: "charges", id: "c1", data: { id: "c1", amount: 2 } },
      { store: "documents", id: "d1", deleted: true },
    ]
    const res = await syncPost(new Request("http://localhost/api/moarok/sync", { method: "POST", headers: { ...SITE, cookie }, body: JSON.stringify({ changes }) }))
    expect(res.status).toBe(200)
    const sent = JSON.parse(savedJson)
    expect(sent).toHaveLength(2)
    expect(sent[0]).toMatchObject({ store: "charges", id: "c1", data: { amount: 2 }, deleted: false })
    expect(sent[1]).toMatchObject({ store: "documents", id: "d1", data: null, deleted: true })
    expect((await res.json()).saved.map((s: { seq: number }) => s.seq)).toEqual([100, 101])
  })

  it("모르는 저장소·빈 기록은 400", async () => {
    const cookie = await sessionCookie()
    const post = (changes: unknown) =>
      syncPost(new Request("http://localhost/api/moarok/sync", { method: "POST", headers: { ...SITE, cookie }, body: JSON.stringify({ changes }) }))
    expect((await post([{ store: "users", id: "x", data: {} }])).status).toBe(400)
    expect((await post([{ store: "charges", id: "x" }])).status).toBe(400)
  })

  it("GET은 since 뒤 기록을 seq 순서로, 한 쪽보다 많으면 more", async () => {
    const cookie = await sessionCookie()
    recordRows = [
      { store: "charges", id: "c1", data: { id: "c1" }, deleted: false, seq: "7" },
      { store: "charges", id: "c2", data: { id: "c2" }, deleted: false, seq: "8" },
    ]
    const res = await syncGet(new Request("http://localhost/api/moarok/sync?since=6&limit=1", { headers: { cookie } }))
    const body = await res.json()
    expect(body).toMatchObject({ cursor: 7, more: true })
    expect(body.changes).toEqual([{ store: "charges", id: "c1", data: { id: "c1" }, deleted: false, seq: 7 }])
  })
})

describe("POST /api/moarok/files — 공유 파일", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1])
  const upload = (bytes: Uint8Array, name: string, extra: Record<string, string> = {}, headers: Record<string, string> = {}) => {
    const form = new FormData()
    form.append("file", new File([bytes], name))
    for (const [k, v] of Object.entries(extra)) form.append(k, v)
    return filesPost(new Request("http://localhost/api/moarok/files", { method: "POST", headers: { ...SITE, ...headers }, body: form }))
  }

  it("세션이 없으면 401", async () => {
    expect((await upload(JPEG, "a.jpg")).status).toBe(401)
  })

  it("내용 해시 이름으로 비공개 저장, 해시가 다르면 400, 실행 파일은 415", async () => {
    const cookie = await sessionCookie()
    const hash = createHash("sha256").update(JPEG).digest("hex")
    const res = await upload(JPEG, "photo.png", { hash }, { cookie })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ pathname: `moarok/files/${hash}.jpg`, size: JPEG.length, type: "image/jpeg" })
    expect(put).toHaveBeenCalledWith(`moarok/files/${hash}.jpg`, expect.anything(), expect.objectContaining({ access: "private", addRandomSuffix: false }))
    expect((await upload(JPEG, "a.jpg", { hash: "0".repeat(64) }, { cookie })).status).toBe(400)
    expect((await upload(new TextEncoder().encode("MZ\x90\x00binary"), "setup.exe", {}, { cookie })).status).toBe(415)
  })
})
