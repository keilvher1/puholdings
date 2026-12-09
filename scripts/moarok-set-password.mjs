// 모아록(/moarok) 팀 비밀번호를 바꾼다. 비밀번호는 화면에 보이지 않게 두 번 입력받고,
// bcrypt 해시만 moarok_settings(password_hash)에 넣는다 — 비밀번호도 해시도 코드·저장소·출력에 남기지 않는다.
// 바꾸면 기존 세션은 모두 끊긴다(서버가 해시를 1분 동안 기억하므로 늦어도 1분 안에).
//
// 사용법(맥의 터미널 앱에서 직접 실행 — 채팅이나 다른 프로그램을 거치지 않는다):
//   node --env-file=.env.local scripts/moarok-set-password.mjs

import { neon } from "@neondatabase/serverless"
import bcrypt from "bcryptjs"

const MIN_LENGTH = 8

function fail(message) {
  console.error(message)
  process.exit(1)
}

// 입력한 글자를 화면에 표시하지 않고 한 줄을 읽는다.
function askHidden(question) {
  return new Promise((resolve, reject) => {
    const input = process.stdin
    process.stdout.write(question)
    input.setRawMode(true)
    input.resume()
    input.setEncoding("utf8")
    let value = ""
    const finish = (error) => {
      input.setRawMode(false)
      input.pause()
      input.removeListener("data", onData)
      process.stdout.write("\n")
      if (error) reject(error)
      else resolve(value)
    }
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return finish()
        if (ch === "\u0003") return finish(new Error("취소했습니다."))
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1)
        else if (ch >= " ") value += ch
      }
    }
    input.on("data", onData)
  })
}

if (!process.stdin.isTTY) fail("터미널에서 직접 실행해 주세요. 비밀번호를 파이프나 파일로 넘기지 않습니다.")
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL) fail("DATABASE_URL이 없습니다. node --env-file=.env.local scripts/moarok-set-password.mjs 로 실행해 주세요.")

try {
  console.log(`모아록 팀 비밀번호를 새로 정합니다. ${MIN_LENGTH}자 이상, 숫자만으로 된 비밀번호는 받지 않습니다.`)
  const first = await askHidden("새 비밀번호: ")
  if (first.length < MIN_LENGTH) fail(`${MIN_LENGTH}자 이상으로 정해 주세요. 바꾸지 않았습니다.`)
  if (/^\d+$/.test(first)) fail("숫자만으로 된 비밀번호는 추측하기 쉽습니다. 글자를 섞어 주세요. 바꾸지 않았습니다.")
  if (first.trim() !== first) fail("앞뒤에 빈칸이 없게 입력해 주세요. 바꾸지 않았습니다.")
  const second = await askHidden("한 번 더 입력: ")
  if (first !== second) fail("두 번 입력한 비밀번호가 다릅니다. 바꾸지 않았습니다.")

  const hash = await bcrypt.hash(first, 12)
  const sql = neon(DATABASE_URL)
  await sql`
    INSERT INTO moarok_settings (key, value, updated_at)
    VALUES ('password_hash', ${hash}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `
  console.log("바꿨습니다. 1분 안에 모든 기기의 기존 접속이 끊기고, 새 비밀번호로 다시 들어와야 합니다.")
  console.log("새 비밀번호는 함께 쓰는 분들께 메신저 개인 대화 등 따로 전해 주세요.")
} catch (error) {
  fail(error instanceof Error && /[가-힣]/.test(error.message) ? error.message : "저장하지 못했습니다. DATABASE_URL과 인터넷 연결을 확인해 주세요.")
}
