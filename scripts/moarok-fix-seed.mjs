// 모아록 회의록 수정 요청(/moarok/fix)에 항목을 넣는다(담당자가 직접 실행).
// items.json: [{ id, kind: 'card' | 'missing' | 'pool', ..., photos: [{ file, cap }], slips: [{ key, file }] }]
//   pool = 건마다 사진을 바꿀 때 고르는 사진 모음(photos만).
//   file은 items.json과 같은 폴더의 JPEG 이름. 그림은 Vercel Blob(private) moarok/files/{sha256}.jpg 에 올리고
//   기록에는 { pathname }만 남긴다. 회의록 내용은 공개 저장소에 두지 않으므로 items.json은 저장소 밖에 둔다.
// 같은 id는 내용을 바꾸고(고친 값은 그대로 남는다), 파일에 없는 id는 지우지 않고 알려만 준다.
//
// 사용법: node --env-file=.env.local scripts/moarok-fix-seed.mjs /경로/items.json

import { neon } from "@neondatabase/serverless"
import { put } from "@vercel/blob"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const jsonPath = process.argv[2] && resolve(process.argv[2])
if (!jsonPath) fail("사용법: node --env-file=.env.local scripts/moarok-fix-seed.mjs /경로/items.json")
if (!process.env.DATABASE_URL) fail("DATABASE_URL이 없습니다.")
if (!process.env.BLOB_READ_WRITE_TOKEN) fail("BLOB_READ_WRITE_TOKEN이 없습니다.")

const items = JSON.parse(readFileSync(jsonPath, "utf8"))
if (!Array.isArray(items) || !items.every((it) => typeof it?.id === "string" && it.id.length <= 40 && ["card", "missing", "pool"].includes(it.kind))) {
  fail("items.json 모양이 올바르지 않습니다(id 40자 이하, kind card·missing·pool).")
}

const uploaded = new Map()
async function upload(file) {
  if (!/^[\w.-]+\.jpg$/.test(file)) fail(`그림 이름이 올바르지 않습니다: ${file}`)
  if (uploaded.has(file)) return uploaded.get(file)
  const bytes = readFileSync(join(dirname(jsonPath), file))
  const pathname = `moarok/files/${createHash("sha256").update(bytes).digest("hex")}.jpg`
  await put(pathname, bytes, { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "image/jpeg" })
  uploaded.set(file, pathname)
  return pathname
}

const sql = neon(process.env.DATABASE_URL)
for (const [sort, item] of items.entries()) {
  const { id, ...data } = item
  for (const list of [data.photos, data.slips]) {
    for (const pic of list ?? []) {
      pic.pathname = await upload(pic.file)
      delete pic.file
    }
  }
  await sql`
    INSERT INTO moarok_fix_items (id, sort, data) VALUES (${id}, ${sort}, ${JSON.stringify(data)}::jsonb)
    ON CONFLICT (id) DO UPDATE SET sort = EXCLUDED.sort, data = EXCLUDED.data`
}
const ids = items.map((it) => it.id)
const extra = await sql`SELECT id FROM moarok_fix_items WHERE NOT (id = ANY(${ids}))`
console.log(`항목 ${items.length}건, 그림 ${uploaded.size}개를 넣었습니다.`)
if (extra.length) console.log(`파일에 없는 항목(지우지 않음): ${extra.map((r) => r.id).join(", ")}`)
