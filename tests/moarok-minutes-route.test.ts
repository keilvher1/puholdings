import { beforeEach, describe, expect, it, vi } from "vitest"

// 모아록 회의록 자동 정리(app/api/moarok/minutes) — Claude 호출은 가짜로 바꿔 요청 모양과 결과 정리만 본다.

let fakeText = "{}"
let fakeStop = "end_turn"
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
          return { stop_reason: fakeStop, content: [{ type: "text", text: fakeText }], usage: { input_tokens: 900, output_tokens: 300 } }
        },
      },
    }
  }
  return { default: FakeAnthropic }
})
vi.mock("@/lib/db", () => ({ getDb: () => null }))
let sessionOk = true
vi.mock("@/lib/moarok", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/moarok")>()),
  hasMoarokSession: async () => sessionOk,
}))

import { POST } from "@/app/api/moarok/minutes/route"

const TRANSCRIPT = [
  "일시: 2026년 12월 3일 오후 2시 30분",
  "김민서: 지난 워크숍에서는 조별 실습 시간이 짧다는 의견이 많았습니다.",
  "박서연: 이번에는 조별 실습을 40분으로 늘리기로 했습니다.",
  "이지훈: 제가 금요일까지 실습 자료 초안을 공유하겠습니다.",
].join("\n")
const post = (transcript: string) =>
  POST(new Request("http://localhost/api/moarok/minutes", {
    method: "POST",
    headers: { origin: "http://localhost", "x-forwarded-host": "localhost", "content-type": "application/json" },
    body: JSON.stringify({ transcript }),
  }))

describe("POST /api/moarok/minutes", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key")
    sessionOk = true
    fakeStop = "end_turn"
    create.mockClear()
  })

  it("세션이 없으면 401, 너무 짧은 녹취는 400 — 둘 다 Claude를 부르지 않는다", async () => {
    sessionOk = false
    expect((await post(TRANSCRIPT)).status).toBe(401)
    sessionOk = true
    expect((await post("짧음")).status).toBe(400)
    expect(create).not.toHaveBeenCalled()
  })

  it("Opus 5.5·구조화 출력으로 요청하고, 빈 줄은 빼고 정리해 돌려준다", async () => {
    fakeText = JSON.stringify({
      topic: " 겨울 워크숍 운영 준비 ",
      date: "2026-12-03",
      time: "14:30",
      authorOrg: "",
      people: [{ name: "김민서", org: "운영기획팀", role: "" }, { name: "", org: "", role: "" }],
      discussion: [{ speaker: "김민서", text: "조별 실습 시간이 짧다는 의견이 많았다." }],
      decisions: [{ speaker: "박서연", text: "조별 실습을 40분으로 늘린다." }],
      actions: [{ owner: "이지훈", task: "실습 자료 초안 공유", due: "2026-12-05" }, { owner: "", task: "", due: "" }],
    })
    const res = await post(TRANSCRIPT)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.topic).toBe("겨울 워크숍 운영 준비")
    expect(body.people).toEqual([{ name: "김민서", org: "운영기획팀", role: "" }])
    expect(body.actions).toEqual([{ owner: "이지훈", task: "실습 자료 초안 공유", due: "2026-12-05" }])
    const params = create.mock.calls[0][0]
    expect(params.model).toBe("claude-opus-5-5")
    expect(params.fallbacks).toBe("default")
    expect(params.output_config).toMatchObject({ effort: "medium", format: { type: "json_schema" } })
    expect(params.messages[0].content[0].text).toContain("박서연: 이번에는 조별 실습을 40분으로")
  })

  it("길이 한도에 걸리면 422 + fallback(화면은 규칙 기반 초안으로 이어 간다)", async () => {
    fakeStop = "max_tokens"
    const res = await post(TRANSCRIPT)
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ fallback: true })
  })
})
