import Anthropic from "@anthropic-ai/sdk"
import { NextResponse } from "next/server"
import { createHash } from "node:crypto"
import { getDb } from "@/lib/db"

// 모아록(public/moarok) AI 문자 인식 — 카드 사용내역서와 카드 영수증을 Claude로 읽는다.
// 모아록은 로그인 없는 공개 페이지라서
// - 같은 사이트(모아록 화면)에서 보낸 요청만 받고
// - 하루 요청 수·입력 토큰에 상한을 둔다(moarok_ocr_usage, 접속 IP는 해시로만 저장).
// 결과는 제안이다. 모아록 화면에서 사람이 원본과 대조한 뒤 등록하고, 이 라우트는 아무것도 저장하지 않는다.
// 실패하면 화면은 기기 안 문자 인식(tesseract)으로 이어서 읽는다.

export const runtime = "nodejs"
export const maxDuration = 300

const MODEL = process.env.MOAROK_OCR_MODEL?.trim() || "claude-opus-5-5"
// Vercel 함수 요청 본문 한도(4.5MB) 안쪽. 화면은 사진을 JPEG로 줄여 이 안에 맞춰 보낸다.
const MAX_BODY_BYTES = 4 * 1024 * 1024
const MAX_IMAGES = 6
// PDF는 이 쪽 수까지만 통째로 보낸다. 509쪽 승인전표 PDF를 통째로 보내자 요청 한 번에 입력 90만 토큰이 들고
// 답이 길이 한도에서 잘렸다(2026-12-07). 긴 문서는 화면이 쪽별 이미지로 나눠 보낸다.
const MAX_PDF_PAGES = 20
const CLIENT_DAILY_REQUESTS = positiveInt(process.env.MOAROK_OCR_CLIENT_DAILY, 200)
const DAILY_REQUESTS = positiveInt(process.env.MOAROK_OCR_DAILY, 1000)
const DAILY_INPUT_TOKENS = positiveInt(process.env.MOAROK_OCR_DAILY_TOKENS, 5_000_000)

type Mode = "statement" | "receipt"
type MediaType = "application/pdf" | "image/jpeg" | "image/png" | "image/webp" | "image/gif"
type Sql = NonNullable<ReturnType<typeof getDb>>

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : fallback
}

const text = { type: "string" } as const
const SCHEMAS: Record<Mode, Record<string, unknown>> = {
  statement: {
    type: "object",
    additionalProperties: false,
    required: ["period", "transactions"],
    properties: {
      period: text,
      transactions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["date", "merchant", "amount", "approval", "industry"],
          properties: { date: text, merchant: text, amount: text, approval: text, industry: text },
        },
      },
    },
  },
  receipt: {
    type: "object",
    additionalProperties: false,
    required: ["date", "merchant", "amount", "approval"],
    properties: { date: text, merchant: text, amount: text, approval: text },
  },
}

const SYSTEM: Record<Mode, string> = {
  statement: [
    "한국 카드사의 이용대금명세서·카드 사용내역서(스캔, 사진, 인쇄한 엑셀 포함)를 읽어 거래 행을 옮겨 적는다.",
    "- transactions: 표의 거래 한 줄마다 하나. 합계·소계·이월·할부 안내·포인트처럼 거래가 아닌 줄은 넣지 않는다.",
    "- date: YYYY-MM-DD. 줄에 연도가 없으면 명세서의 이용 기간이나 청구월에서 정한다.",
    "- merchant: 가맹점명을 문서에 적힌 그대로(지점명·괄호 포함).",
    "- amount: 원화 이용(승인)금액을 쉼표와 원 기호 없는 정수로. 취소·환불은 음수. 해외 이용은 원화 환산 금액.",
    "- approval: 승인번호 숫자만. industry: 업종 칸의 값. 없으면 둘 다 빈 문자열.",
    "- period: 명세서의 이용 기간이나 청구월(예: 2026-11). 없으면 빈 문자열.",
    "- 흐려서 확실하지 않은 값은 추측해서 채우지 말고 보이는 만큼만 적는다. 사람이 원본과 대조해 고친다.",
  ].join("\n"),
  receipt: [
    "카드 매출전표·영수증·승인 내역 화면을 읽어 한 건의 거래로 정리한다.",
    "- merchant: 가맹점명(상호). date: 거래일 YYYY-MM-DD.",
    "- amount: 승인금액(합계금액)을 쉼표와 원 기호 없는 정수로. 취소 전표면 음수.",
    "- approval: 승인번호 숫자만.",
    "- 보이지 않거나 확실하지 않은 값은 빈 문자열로 둔다. 여러 장이면 같은 거래의 앞뒷면으로 본다.",
  ].join("\n"),
}

function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status })
}

// 화면이 보낸 형식을 믿지 않고 파일 첫 바이트로 종류를 정한다.
function mediaTypeOf(bytes: Uint8Array): MediaType | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (ascii(0, 5) === "%PDF-") return "application/pdf"
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg"
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "image/png"
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp"
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif"
  return null
}

// 같은 사이트의 모아록 화면에서 보낸 요청만 받는다(브라우저는 POST에 Origin을 붙인다).
// 페이지 트리의 /Count 중 가장 큰 값. 객체 스트림으로 압축된 PDF는 못 찾을 수 있다(그때는 본문 크기 한도만 적용).
function pdfPageCount(bytes: Uint8Array): number {
  const text = Buffer.from(bytes).toString("latin1")
  let pages = 0
  for (const m of text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)) {
    pages = Math.max(pages, Number(m[1] ?? m[2]))
  }
  return pages
}

function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin")
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  if (!origin || !host) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

function clientKey(request: Request): string {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  return createHash("sha256").update(ip).digest("hex").slice(0, 32)
}

// 요청 1건을 먼저 세고(동시 요청이 상한을 함께 넘지 않도록) 오늘 합계를 확인한다.
async function reserve(sql: Sql, client: string): Promise<string | null> {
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
  if (Number(mine.requests) > CLIENT_DAILY_REQUESTS) {
    return "오늘 이 접속 위치에서 쓸 수 있는 AI 인식 횟수를 모두 썼습니다."
  }
  if (Number(all.requests) > DAILY_REQUESTS || Number(all.input_tokens) > DAILY_INPUT_TOKENS) {
    return "오늘 AI 인식 사용량이 많아 잠시 멈췄습니다."
  }
  return null
}

async function recordTokens(sql: Sql, client: string, usage: { input_tokens: number; output_tokens: number }) {
  await sql`
    UPDATE moarok_ocr_usage
    SET input_tokens = input_tokens + ${usage.input_tokens},
        output_tokens = output_tokens + ${usage.output_tokens},
        updated_at = now()
    WHERE day = (now() AT TIME ZONE 'Asia/Seoul')::date AND client = ${client}`
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

export async function POST(request: Request) {
  if (!fromThisSite(request)) return fail(403, "모아록 화면에서만 사용할 수 있습니다.")
  if (!process.env.ANTHROPIC_API_KEY) {
    return fail(503, "AI 문자 인식이 아직 설정되지 않았습니다.", { needs_setup: true })
  }
  const declared = Number(request.headers.get("content-length"))
  if (declared > MAX_BODY_BYTES + 64 * 1024) return fail(413, "파일이 너무 큽니다. 4MB 이하로 줄여 주세요.")

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return fail(400, "파일을 읽을 수 없습니다.")
  }
  const mode = form.get("mode")
  if (mode !== "statement" && mode !== "receipt") return fail(400, "읽을 문서 종류가 올바르지 않습니다.")
  const files = form.getAll("file").filter((f): f is File => f instanceof File)
  if (!files.length) return fail(400, "읽을 파일이 없습니다.")
  if (files.length > MAX_IMAGES) return fail(400, `한 번에 ${MAX_IMAGES}장까지 읽을 수 있습니다.`)
  if (files.reduce((n, f) => n + f.size, 0) > MAX_BODY_BYTES) {
    return fail(413, "파일이 너무 큽니다. 4MB 이하로 줄여 주세요.")
  }

  const content: Anthropic.Beta.BetaContentBlockParam[] = []
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const type = mediaTypeOf(bytes)
    if (!type) return fail(415, "PDF, JPG, PNG, WebP 파일만 읽을 수 있습니다.")
    const data = Buffer.from(bytes).toString("base64")
    if (type === "application/pdf") {
      if (files.length > 1) return fail(400, "PDF는 한 번에 하나씩 읽을 수 있습니다.")
      const pages = pdfPageCount(bytes)
      if (pages > MAX_PDF_PAGES) {
        return fail(413, `PDF가 ${pages}쪽이라 AI로 한 번에 읽기 어렵습니다. ${MAX_PDF_PAGES}쪽 이하로 나눠 올려 주세요.`, { fallback: false })
      }
      content.push({ type: "document", source: { type: "base64", media_type: type, data } })
    } else {
      content.push({ type: "image", source: { type: "base64", media_type: type, data } })
    }
  }
  // 앞 쪽에서 읽은 명세서 기간 — 연도가 없는 줄의 날짜를 정하는 데 쓴다.
  const hint = str(form.get("hint")).replace(/\s+/g, " ").slice(0, 60)
  content.push({
    type: "text",
    text:
      mode === "statement"
        ? "이 카드 사용내역의 거래를 읽어 주세요." + (hint ? `\n앞 쪽에서 확인한 명세서 기간: ${hint}` : "")
        : "이 카드 영수증의 거래를 읽어 주세요.",
  })

  const sql = getDb()
  const client = clientKey(request)
  if (sql) {
    try {
      const limited = await reserve(sql, client)
      if (limited) return fail(429, limited, { fallback: true })
    } catch (e) {
      console.error("[moarok/ocr] usage check failed", e)
      return fail(503, "AI 인식 사용량을 확인하지 못했습니다.", { fallback: true })
    }
  }

  const anthropic = new Anthropic()
  let response: Anthropic.Beta.BetaMessage
  try {
    response = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // 안전 분류기가 거절하면 같은 요청을 다른 모델로 이어서 처리한다(거절 범주별 기본 경로).
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // 글자를 옮겨 적는 일이라 low로 충분하다(표본 영수증·명세서 스캔·PDF에서 모든 값 일치, 쪽당 3~5초).
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMAS[mode] } },
      system: SYSTEM[mode],
      messages: [{ role: "user", content }],
    })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      console.error("[moarok/ocr] credential rejected", e.status)
      return fail(503, "AI 문자 인식 설정을 확인해야 합니다.", { needs_setup: true, fallback: true })
    }
    if (e instanceof Anthropic.RateLimitError) {
      return fail(429, "AI 인식 요청이 많습니다. 잠시 후 다시 시도해 주세요.", { fallback: true })
    }
    if (e instanceof Anthropic.BadRequestError) {
      console.error("[moarok/ocr] bad request", e.message)
      return fail(422, "이 파일은 AI가 읽을 수 없습니다. 다른 형식으로 저장해 다시 올려 주세요.", { fallback: true })
    }
    if (e instanceof Anthropic.APIError) {
      console.error("[moarok/ocr] api error", e.status, e.message)
      return fail(502, "AI 인식 서버가 응답하지 않습니다.", { fallback: true })
    }
    console.error("[moarok/ocr] unexpected", e)
    return fail(502, "AI 인식 중 문제가 생겼습니다.", { fallback: true })
  }

  if (sql) {
    await recordTokens(sql, client, response.usage).catch((e) => console.error("[moarok/ocr] usage record failed", e))
  }
  if (response.stop_reason === "refusal") {
    return fail(422, "이 문서는 AI가 읽을 수 없습니다.", { fallback: true })
  }
  if (response.stop_reason === "max_tokens") {
    return fail(422, "문서가 길어 끝까지 읽지 못했습니다. 쪽을 나눠 올려 주세요.", { fallback: true })
  }
  const body = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")?.text
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(body ?? "")
  } catch {
    console.error("[moarok/ocr] unparsable output", response.stop_reason)
    return fail(502, "AI 인식 결과를 읽지 못했습니다.", { fallback: true })
  }

  if (mode === "receipt") {
    return NextResponse.json({
      values: {
        date: str(parsed.date),
        merchant: str(parsed.merchant),
        amount: str(parsed.amount),
        approval: str(parsed.approval),
      },
    })
  }
  const list = Array.isArray(parsed.transactions) ? parsed.transactions : []
  const rows = list
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      date: str(r.date),
      merchant: str(r.merchant),
      amount: str(r.amount),
      approval: str(r.approval),
      industry: str(r.industry),
    }))
    .filter((r) => r.date || r.merchant || r.amount)
  return NextResponse.json({ period: str(parsed.period), rows })
}
