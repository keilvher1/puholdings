import { put } from "@vercel/blob"
import { NextResponse } from "next/server"
import { createHash } from "node:crypto"
import { getDb } from "@/lib/db"
import { clientKey, fail, fromThisSite, hasMoarokSession, reserveWrites } from "@/lib/moarok"

// 모아록 공유 파일 올리기. 내용 해시(sha256) 이름으로 Vercel Blob(private)에 둔다 — 같은 파일은 한 번만 저장된다.
// 내려받기는 /api/file?pathname=moarok/files/… (모아록 세션이 있어야 열린다).

export const runtime = "nodejs"

// Vercel 함수 요청 본문 한도(4.5MB) 안쪽. 화면은 큰 사진을 JPEG로 줄여 보낸다.
const MAX_BYTES = 4 * 1024 * 1024

type Kind = { type: string; ext: string }

// 화면이 보낸 형식을 믿지 않고 첫 바이트(텍스트는 이름)로 정한다. 실행될 수 있는 형식은 받지 않는다.
function kindOf(bytes: Uint8Array, name: string): Kind | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (ascii(0, 5) === "%PDF-") return { type: "application/pdf", ext: "pdf" }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { type: "image/jpeg", ext: "jpg" }
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return { type: "image/png", ext: "png" }
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { type: "image/webp", ext: "webp" }
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return { type: "image/gif", ext: "gif" }
  // 카드 사용내역서 원본(엑셀·CSV)
  if (ascii(0, 4) === "PK\u0003\u0004" && /\.xlsx$/i.test(name)) {
    return { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" }
  }
  if ([0xd0, 0xcf, 0x11, 0xe0].every((b, i) => bytes[i] === b) && /\.xls$/i.test(name)) {
    return { type: "application/vnd.ms-excel", ext: "xls" }
  }
  if (/\.(csv|tsv)$/i.test(name) && !bytes.subarray(0, 4096).includes(0)) {
    return { type: "text/csv; charset=utf-8", ext: /\.tsv$/i.test(name) ? "tsv" : "csv" }
  }
  return null
}

export async function POST(request: Request) {
  if (!fromThisSite(request)) return fail(403, "모아록 화면에서만 올릴 수 있습니다.")
  if (!(await hasMoarokSession(request))) return fail(401, "비밀번호를 입력해 주세요.", { locked: true })
  const sql = getDb()
  if (!sql) return fail(503, "파일을 저장할 수 없습니다.")
  if (Number(request.headers.get("content-length")) > MAX_BYTES + 64 * 1024) return fail(413, "4MB보다 큰 파일은 공유할 수 없습니다.")

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return fail(400, "파일을 읽을 수 없습니다.")
  }
  const file = form.get("file")
  if (!(file instanceof File) || !file.size) return fail(400, "올릴 파일이 없습니다.")
  if (file.size > MAX_BYTES) return fail(413, "4MB보다 큰 파일은 공유할 수 없습니다.")
  const bytes = new Uint8Array(await file.arrayBuffer())
  const kind = kindOf(bytes, file.name)
  if (!kind) return fail(415, "PDF·사진·엑셀·CSV 파일만 공유할 수 있습니다.")

  // 화면이 보낸 해시와 실제 내용이 같아야 한다 — 다른 파일을 같은 이름으로 덮어쓰지 못하게.
  const hash = createHash("sha256").update(bytes).digest("hex")
  const claimed = form.get("hash")
  if (typeof claimed === "string" && claimed && claimed !== hash) return fail(400, "파일 내용이 바뀌었습니다. 다시 올려 주세요.")

  const limited = await reserveWrites(sql, clientKey(request), { files: 1, bytes: bytes.length })
  if (limited) return fail(429, limited)

  const pathname = `moarok/files/${hash}.${kind.ext}`
  try {
    await put(pathname, Buffer.from(bytes), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: kind.type,
    })
  } catch (e) {
    console.error("[moarok/files] put failed", e)
    return fail(502, "파일 저장소에 올리지 못했습니다.")
  }
  return NextResponse.json({ pathname, size: bytes.length, type: kind.type }, { headers: { "Cache-Control": "no-store" } })
}
