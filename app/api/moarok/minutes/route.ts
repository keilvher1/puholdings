import Anthropic from "@anthropic-ai/sdk"
import { NextResponse } from "next/server"
import { getDb } from "@/lib/db"
import { clientKey, fail, fromThisSite, hasMoarokSession, recordAiTokens, reserveAi } from "@/lib/moarok"

// 모아록 회의록 자동 정리 — 녹취록·회의 메모를 Claude가 읽고 주제·일시·참석자·논의·결정·후속 업무로 나눈다.
// 결과는 초안(제안)이다. 화면이 회의록 칸을 채우고, 사람이 확인한 뒤 저장한다. 이 라우트는 아무것도 저장하지 않는다.
// 문자 인식과 같은 하루 상한(moarok_ocr_usage)을 함께 쓴다.

export const runtime = "nodejs"
export const maxDuration = 300

const MODEL = process.env.MOAROK_MINUTES_MODEL?.trim() || "claude-opus-5-5"
const MAX_CHARS = 120_000

const text = { type: "string" } as const
const line = (fields: string[]) => ({
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: fields,
    properties: Object.fromEntries(fields.map((f) => [f, text])),
  },
})
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["topic", "date", "time", "authorOrg", "people", "discussion", "decisions", "actions"],
  properties: {
    topic: text,
    date: text,
    time: text,
    authorOrg: text,
    people: line(["name", "org", "role"]),
    discussion: line(["speaker", "text"]),
    decisions: line(["speaker", "text"]),
    actions: line(["owner", "task", "due"]),
  },
}

function system(today: string) {
  return [
    "회의 녹취록이나 회의 메모를 읽고 한국어 회의록 초안을 만든다. 오늘은 " + today + "이다.",
    "- topic: 회의 주제를 한 줄로(25자 안팎).",
    "- date: 회의 날짜 YYYY-MM-DD. '오늘·내일·다음 주 화요일' 같은 표현은 오늘을 기준으로 바꾼다. 알 수 없으면 빈 문자열.",
    "- time: 회의 시작 시각 HH:MM(24시간). 알 수 없으면 빈 문자열.",
    "- authorOrg: 회의록 작성자의 소속이 드러나면 그 소속, 아니면 빈 문자열.",
    "- people: 참석자(발언자 포함)의 이름·소속·직책. 드러나지 않은 값은 빈 문자열.",
    "- discussion: 실제로 논의한 핵심을 3~8개. speaker는 말한 사람(여럿이거나 모르면 빈 문자열), text는 간결한 평서문 한 문장.",
    "- decisions: 정해진 사항만. 결정이 없으면 빈 배열.",
    "- actions: 후속 업무. owner는 맡은 사람, task는 할 일, due는 기한(YYYY-MM-DD로 바꿀 수 있으면 바꾸고, 아니면 원문 표현, 없으면 빈 문자열).",
    "- 녹취에 없는 사실·숫자·이름은 지어내지 않는다. 인사·잡담·말버릇은 뺀다.",
  ].join("\n")
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const rows = (v: unknown, fields: string[]) =>
  (Array.isArray(v) ? v : [])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => Object.fromEntries(fields.map((f) => [f, str(r[f])])))
    .filter((r) => fields.some((f) => r[f]))

export async function POST(request: Request) {
  if (!fromThisSite(request)) return fail(403, "모아록 화면에서만 사용할 수 있습니다.")
  if (!(await hasMoarokSession(request))) return fail(401, "비밀번호를 입력해 주세요.", { locked: true, fallback: false })
  if (!process.env.ANTHROPIC_API_KEY) return fail(503, "AI 정리가 아직 설정되지 않았습니다.", { fallback: true })

  let transcript = ""
  try {
    const body = await request.json()
    transcript = typeof body?.transcript === "string" ? body.transcript.trim() : ""
  } catch {
    return fail(400, "정리할 녹취를 읽을 수 없습니다.")
  }
  if (transcript.length < 20) return fail(400, "정리할 녹취나 메모가 너무 짧습니다.")
  if (transcript.length > MAX_CHARS) return fail(413, "녹취가 너무 깁니다. 12만 자 이하로 나눠 정리해 주세요.", { fallback: true })

  const sql = getDb()
  const client = clientKey(request)
  if (sql) {
    try {
      const limited = await reserveAi(sql, client)
      if (limited) return fail(429, limited, { fallback: true })
    } catch (e) {
      console.error("[moarok/minutes] usage check failed", e)
      return fail(503, "AI 사용량을 확인하지 못했습니다.", { fallback: true })
    }
  }

  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date())
  const anthropic = new Anthropic()
  let response: Anthropic.Beta.BetaMessage
  try {
    response = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // 안전 분류기가 거절하면 같은 요청을 다른 모델로 이어서 처리한다(거절 범주별 기본 경로).
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // 누가 무엇을 맡았는지 가려내는 정리라 낮은 effort보다 한 단계 높게 둔다.
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: system(today),
      messages: [{ role: "user", content: [{ type: "text", text: "<녹취>\n" + transcript + "\n</녹취>\n\n이 회의를 정리해 주세요." }] }],
    })
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return fail(429, "AI 요청이 많습니다. 잠시 후 다시 시도해 주세요.", { fallback: true })
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      console.error("[moarok/minutes] credential rejected", e.status)
      return fail(503, "AI 정리 설정을 확인해야 합니다.", { fallback: true })
    }
    if (e instanceof Anthropic.APIError) {
      console.error("[moarok/minutes] api error", e.status, e.message)
      return fail(502, "AI 서버가 응답하지 않습니다.", { fallback: true })
    }
    console.error("[moarok/minutes] unexpected", e)
    return fail(502, "AI 정리 중 문제가 생겼습니다.", { fallback: true })
  }

  if (sql) await recordAiTokens(sql, client, response.usage).catch((e) => console.error("[moarok/minutes] usage record failed", e))
  if (response.stop_reason === "refusal") return fail(422, "이 녹취는 AI가 정리할 수 없습니다.", { fallback: true })
  if (response.stop_reason === "max_tokens") return fail(422, "녹취가 길어 끝까지 정리하지 못했습니다. 나눠서 정리해 주세요.", { fallback: true })
  const body = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")?.text
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(body ?? "")
  } catch {
    console.error("[moarok/minutes] unparsable output")
    return fail(502, "AI 정리 결과를 읽지 못했습니다.", { fallback: true })
  }
  return NextResponse.json({
    topic: str(parsed.topic),
    date: str(parsed.date),
    time: str(parsed.time),
    authorOrg: str(parsed.authorOrg),
    people: rows(parsed.people, ["name", "org", "role"]).filter((p) => p.name),
    discussion: rows(parsed.discussion, ["speaker", "text"]).filter((r) => r.text),
    decisions: rows(parsed.decisions, ["speaker", "text"]).filter((r) => r.text),
    actions: rows(parsed.actions, ["owner", "task", "due"]).filter((r) => r.task),
  })
}
