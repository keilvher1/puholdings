import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// 모아록 AI 문자 인식 라우트(app/api/moarok/ocr) — Claude 호출은 가짜로 바꿔 네트워크·비용 없이
// 입력 검사, 요청 모양, 응답 정리, 오류 응답 코드를 확인한다. DB(사용량 상한)는 없음으로 둔다.

type FakeResponse = { stop_reason: string; content: { type: string; text?: string }[]; usage: { input_tokens: number; output_tokens: number } }
let fakeResponse: FakeResponse
let fakeError: Error | null = null
const create = vi.fn()

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status?: number
  }
  class FakeAnthropic {
    static APIError = APIError
    static AuthenticationError = class extends APIError {}
    static PermissionDeniedError = class extends APIError {}
    static RateLimitError = class extends APIError {}
    static BadRequestError = class extends APIError {}
    beta = {
      messages: {
        create: async (params: unknown) => {
          create(params)
          if (fakeError) throw fakeError
          return fakeResponse
        },
      },
    }
  }
  return { default: FakeAnthropic }
})
vi.mock("@/lib/db", () => ({ getDb: () => null }))
// 접속 비밀번호 세션은 따로 시험한다(moarok-auth). 여기서는 있음/없음만 바꾼다.
let sessionOk = true
vi.mock("@/lib/moarok", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/moarok")>()),
  hasMoarokSession: async () => sessionOk,
}))

import Anthropic from "@anthropic-ai/sdk"
import { POST } from "@/app/api/moarok/ocr/route"

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1])
const PDF = new TextEncoder().encode("%PDF-1.4\n%fake\n")

function post(fields: Record<string, string | File | File[]>, headers: Record<string, string> = {}) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) form.append(key, v)
  }
  return POST(
    new Request("http://localhost/api/moarok/ocr", {
      method: "POST",
      body: form,
      headers: { origin: "http://localhost", "x-forwarded-host": "localhost", ...headers },
    }),
  )
}
const file = (bytes: Uint8Array, name: string) => new File([bytes], name)
const answer = (value: unknown, stop_reason = "end_turn"): FakeResponse => ({
  stop_reason,
  content: [{ type: "text", text: JSON.stringify(value) }],
  usage: { input_tokens: 2000, output_tokens: 50 },
})

describe("POST /api/moarok/ocr", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key")
    sessionOk = true
    create.mockClear()
    fakeError = null
    fakeResponse = answer({ date: "", merchant: "", amount: "", approval: "" })
  })
  afterEach(() => vi.unstubAllEnvs())

  it("다른 사이트(또는 Origin 없음)에서 온 요청은 403", async () => {
    const res = await post({ mode: "receipt", file: file(JPEG, "a.jpg") }, { origin: "https://evil.example" })
    expect(res.status).toBe(403)
    expect(create).not.toHaveBeenCalled()
  })

  it("접속 비밀번호 세션이 없으면 401 + locked (Claude를 부르지 않는다)", async () => {
    sessionOk = false
    const res = await post({ mode: "receipt", file: file(JPEG, "a.jpg") })
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ locked: true })
    expect(create).not.toHaveBeenCalled()
  })

  it("키가 없으면 503 + needs_setup (화면은 기기 안 인식으로 넘어간다)", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "")
    const res = await post({ mode: "receipt", file: file(JPEG, "a.jpg") })
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ needs_setup: true })
  })

  it("문서 종류가 틀리면 400, PDF·이미지가 아니면 415, PDF와 이미지를 섞으면 400", async () => {
    expect((await post({ mode: "invoice", file: file(JPEG, "a.jpg") })).status).toBe(400)
    expect((await post({ mode: "receipt", file: file(new TextEncoder().encode("hello"), "a.txt") })).status).toBe(415)
    expect((await post({ mode: "statement", file: [file(PDF, "a.pdf"), file(JPEG, "b.jpg")] })).status).toBe(400)
    expect(create).not.toHaveBeenCalled()
  })

  it("영수증: 파일 첫 바이트로 형식을 정해 보내고, 읽은 값을 정리해 돌려준다", async () => {
    fakeResponse = answer({ date: "2026-11-27", merchant: " 포항 해물칼국수 ", amount: "64000", approval: "60798395" })
    const res = await post({ mode: "receipt", file: file(JPEG, "photo.png") })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      values: { date: "2026-11-27", merchant: "포항 해물칼국수", amount: "64000", approval: "60798395" },
    })
    const params = create.mock.calls[0][0]
    expect(params.model).toBe("claude-opus-5-5")
    expect(params.fallbacks).toBe("default")
    expect(params.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } })
    const [image] = params.messages[0].content
    expect(image).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg" } })
  })

  it("카드 사용내역: PDF는 문서로 보내고, 빈 줄을 빼고, 명세서 기간을 돌려준다", async () => {
    fakeResponse = answer({
      period: "2026-11",
      transactions: [
        { date: "2026-11-03", merchant: "한동대학교소비자생활협동조합", amount: "48000", approval: "10293847", industry: "일반음식점" },
        { date: "", merchant: "", amount: "", approval: "", industry: "" },
        { date: "2026-11-21", merchant: "쿠팡(주) 취소", amount: "-15900", approval: "40596173", industry: "" },
      ],
    })
    const res = await post({ mode: "statement", file: file(PDF, "statement.pdf"), hint: "2026년 11월\n이용분" })
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.period).toBe("2026-11")
    expect(body.rows).toHaveLength(2)
    expect(body.rows[1]).toEqual({ date: "2026-11-21", merchant: "쿠팡(주) 취소", amount: "-15900", approval: "40596173", industry: "" })
    const content = create.mock.calls[0][0].messages[0].content
    expect(content[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } })
    expect(content.at(-1).text).toContain("앞 쪽에서 확인한 명세서 기간: 2026년 11월 이용분")
  })

  it("쪽이 많은 PDF는 Claude에 보내기 전에 413으로 거절한다(통째로 보내면 수십만 토큰)", async () => {
    const long = new TextEncoder().encode("%PDF-1.7\n2 0 obj\n<</Type/Pages/Count 509/Kids[4 0 R]>>\nendobj\n")
    const res = await post({ mode: "statement", file: file(long, "slips.pdf") })
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ fallback: false })
    expect(create).not.toHaveBeenCalled()
    const short = new TextEncoder().encode("%PDF-1.7\n2 0 obj\n<</Count 3/Kids[4 0 R 5 0 R 6 0 R]/Type/Pages>>\nendobj\n")
    expect((await post({ mode: "statement", file: file(short, "statement.pdf") })).status).toBe(200)
  })

  it("거절·길이 초과는 422, 요청 한도 초과는 429 — 모두 화면이 기기 안 인식으로 이어 가도록 fallback 표시", async () => {
    fakeResponse = answer({}, "refusal")
    let res = await post({ mode: "receipt", file: file(JPEG, "a.jpg") })
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ fallback: true })

    fakeResponse = answer({}, "max_tokens")
    res = await post({ mode: "statement", file: file(JPEG, "a.jpg") })
    expect(res.status).toBe(422)

    // 실행 때는 위의 가짜 클래스(메시지 하나만 받음)이고, 실제 SDK 타입은 인자가 더 많아 형만 맞춘다.
    const RateLimited = Anthropic.RateLimitError as unknown as new (message: string) => Error
    fakeError = new RateLimited("slow down")
    res = await post({ mode: "receipt", file: file(JPEG, "a.jpg") })
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ fallback: true })
  })
})
