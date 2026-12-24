// 모아록 회의록 수정 요청(/moarok/fix). 항목·고친 값은 /api/moarok/fix에서 받고, 고친 칸만 0.7초 뒤 올린다.
// 다른 사람이 고친 내용은 10초마다(창으로 돌아올 때도) 받아 오고, 지금 고치는 칸·아직 안 올린 칸은 덮지 않는다.
// 비밀번호는 모아록과 같은 세션(/api/moarok/auth), 이름은 모아록과 같은 브라우저 저장값(moarok.member)을 쓴다.
"use strict"
;(() => {
  const F = ["date", "time", "topic", "people", "body", "note", "memo"]
  const LABEL = { date: "회의 날짜", time: "회의 시각", topic: "주제", people: "참석자", body: "주요내용", note: "비고", memo: "메모" }
  const ST = { open: "남음", wip: "고치는 중", done: "끝" }
  const NAME_KEY = "moarok.member", POLL_MS = 10000, SAVE_MS = 700, RETRY_MS = 5000
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
  const fileUrl = (p) => "/api/file?pathname=" + encodeURIComponent(p)
  const p2 = (n) => String(n).padStart(2, "0")
  const hm = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const short = (s) => String(s || "").replace(/^\(주\)\s*|^주식회사\s*/, "").slice(0, 11)
  const cardOf = (id) => document.getElementById(id)

  const items = new Map() // id → 항목
  const server = new Map() // id → { data, seq, member, at } 서버에 저장된 고친 값
  const pending = new Map() // id → { 칸: 값 | null } 아직 올리지 않은 고친 칸(null = 원래대로)
  const busy = new Set(), timers = new Map()
  let cursor = 0, polling = false, started = false, lastSaved = null, saveError = ""
  let cards = [], links = new Map(), filter = "all"

  class ApiError extends Error {
    constructor(message, status, locked) { super(message); this.status = status; this.locked = locked }
  }
  // 우리 쪽 문구(한글)는 그대로, 브라우저·네트워크의 영어 문구는 우리 말로 바꾼다.
  const said = (e) => (e instanceof ApiError ? e.message : "인터넷 연결을 확인해 주세요.")
  async function api(path, { method = "GET", body } = {}) {
    const res = await fetch(path, {
      method, cache: "no-store", credentials: "same-origin",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    let data = {}
    try { data = await res.json() } catch {}
    if (!res.ok) throw new ApiError(data.error || `서버가 응답하지 않습니다(${res.status}). 잠시 후 다시 시도해 주세요.`, res.status, !!data.locked)
    return data
  }

  // ---------- 값: 대기 중인 고친 칸 > 서버에 저장된 고친 칸 > 원래 회의록 ----------
  const orig = (id, f) => (f === "memo" ? "" : items.get(id).orig[f] ?? "")
  const stored = (id) => server.get(id)?.data ?? {}
  const cur = (id, f) => {
    const p = pending.get(id)
    if (p && f in p) return p[f] ?? orig(id, f)
    return stored(id)[f] ?? orig(id, f)
  }
  const doneOf = (id) => {
    const p = pending.get(id)
    return (p && "done" in p ? p.done : stored(id).done) ?? []
  }
  const changed = (id, f) => f !== "memo" && cur(id, f) !== orig(id, f)
  function status(id) {
    const d = doneOf(id).length
    if (d >= items.get(id).issues.length) return "done"
    return d || F.some((f) => (f === "memo" ? cur(id, f) !== "" : changed(id, f))) ? "wip" : "open"
  }
  const when = (at) => {
    const d = new Date(at)
    if (Number.isNaN(d.getTime())) return ""
    return (d.toDateString() === new Date().toDateString() ? "" : `${d.getMonth() + 1}/${d.getDate()} `) + hm(d)
  }

  // ---------- 그리기 ----------
  function cardHtml(it) {
    const id = it.id, many = it.pays.length > 1
    const pays = it.pays.map((p) =>
      `<li>${many ? `<span class="key">${esc(p.key)}</span>` : ""}<span>${esc(p.date.slice(5).replace("-", "/"))} ${esc(p.time)} 결제</span>` +
      `<span class="amt">${esc(p.amount)}원</span><span>카드 ${esc(p.card)}</span><span>승인 ${esc(p.approval)}</span></li>`).join("")
    const issues = it.issues.map(([what, how], i) =>
      `<li><label><input type="checkbox" data-i="${i}"><span class="it"><span class="what">${esc(what)}</span><span class="how">${esc(how)}</span></span></label></li>`).join("")
    const pic = (p, cap, cls = "") =>
      `<figure${cls}><button type="button" class="zoom" aria-label="${esc(cap)} 크게 보기"><img src="${esc(fileUrl(p.pathname))}" alt="${esc(cap)}" loading="lazy"></button><figcaption>${esc(cap)}</figcaption></figure>`
    const pics = it.photos.map((p) => pic(p, p.cap)).join("") + it.slips.map((s) => pic(s, `승인전표 ${s.key}`, ' class="slip"')).join("")
    const fld = (f, kind, extra = "") => {
      const fid = esc(`${id}-${f}`)
      const ctl = kind === "area"
        ? `<textarea id="${fid}" data-f="${f}" rows="${f === "body" ? 8 : 2}"${extra}></textarea>`
        : `<input id="${fid}" data-f="${f}" type="${kind}"${extra}>`
      return `<div class="field f-${f}"><div class="lab"><label for="${fid}">${LABEL[f]}</label><button type="button" class="undo" data-u="${f}" hidden>원래대로</button></div>${ctl}</div>`
    }
    const form = `<div class="row2">${fld("date", "date")}${fld("time", "time")}</div>` + fld("topic", "text") +
      fld("people", "area", ' placeholder="이름(소속 직함), 이름(소속 직함)"') + fld("body", "area") +
      fld("note", "text", ' placeholder="출장·후결제 같은 사정이 있으면 한 줄"') +
      `<div class="field f-memo"><div class="lab"><label for="${esc(id)}-memo">메모 <span class="sub">담당자에게 전할 말</span></label></div>` +
      `<textarea id="${esc(id)}-memo" data-f="memo" rows="2" placeholder="사진을 바꿔야 함, 확인한 사실 같은 것"></textarea></div>`
    return `<article class="card" id="${esc(id)}" data-id="${esc(id)}" data-level="${esc(it.level)}">
  <header class="head"><h2><span class="key">${esc(id)}</span> ${esc(it.title)}</h2>
    <p class="lv lv-${esc(it.level)}">${it.level === "fix" ? "고칠 것" : "확인만"}</p>
    <p class="st"><svg aria-hidden="true"><use href="#s-open"/></svg><span>남음</span></p>
    <ul class="pays">${pays}</ul></header>
  <section class="issues" aria-label="${esc(id)} 고칠 내용"><ol>${issues}</ol></section>
  <div class="work"><div class="pics">${pics}</div>
    <div class="form"><p class="by">작성자 ${esc(it.orig.author)}<span class="who-ed"></span></p>${form}</div></div>
</article>`
  }

  function missingHtml(m) {
    const won = (n) => Number(n).toLocaleString("ko-KR") + "원"
    const rows = m.rows.map((r) =>
      `<tr><td>${esc(r.n)}</td><td>${esc(r.date.slice(5).replace("-", "/"))} ${esc(r.time)}</td><td>${esc(r.merchant)}</td>` +
      `<td class="num">${won(r.amount)}</td><td>${r.slip ? "있음" : "없음"}</td></tr>`).join("")
    return `<section class="missing"><details><summary>${m.rows.length}건 · ${won(m.total)} — 회의 사진·회의록 없음</summary>
  <p>회의 사진과 회의록을 새로 갖춰야 하는 건입니다. 승인전표 칸이 '없음'이면 전표도 함께 갖춰야 합니다.</p>
  <table><thead><tr><th>순</th><th>결제</th><th>가맹점</th><th class="num">금액</th><th>승인전표</th></tr></thead><tbody>${rows}</tbody></table></details></section>`
  }

  function fit(t) {
    if (t.tagName !== "TEXTAREA") return
    t.style.height = "auto"
    t.style.height = t.scrollHeight + 2 + "px"
  }
  // 칸을 저장된 값으로 채운다. force가 아니면 지금 고치는 칸·대기 중인 칸은 그대로 둔다.
  function fill(card, force = false) {
    const id = card.dataset.id, p = pending.get(id) || {}
    for (const el of $$("[data-f]", card)) {
      const f = el.dataset.f
      if (!force && (el === document.activeElement || f in p)) continue
      const v = cur(id, f)
      if (el.value !== v) el.value = v
      fit(el)
    }
    if (force || !("done" in p)) {
      const d = doneOf(id)
      for (const b of $$("input[type=checkbox]", card)) b.checked = d.includes(Number(b.dataset.i))
    }
  }
  function paint(card) {
    const id = card.dataset.id, st = status(id), li = links.get(id)
    card.dataset.st = st
    $(".st use", card).setAttribute("href", "#s-" + st)
    $(".st span", card).textContent = ST[st]
    li.dataset.st = st
    $("use", li).setAttribute("href", "#s-" + st)
    for (const el of $$("[data-f]", card)) {
      const f = el.dataset.f, c = changed(id, f)
      el.closest(".field").classList.toggle("changed", c)
      const u = $(`[data-u="${f}"]`, card)
      if (u) u.hidden = !c
    }
    const s = server.get(id)
    $(".who-ed", card).textContent = s?.member ? ` · 마지막 고침 ${s.member} ${when(s.at)}` : ""
  }
  function counts() {
    const n = cards.length, done = cards.filter((c) => c.dataset.st === "done").length
    $("#prog").innerHTML = `끝 <b>${done}</b> / ${n}`
    $("#ndone").textContent = done
    $("#nleft").textContent = n - done
  }
  function apply() {
    let n = 0
    for (const card of cards) {
      const st = card.dataset.st, lv = card.dataset.level
      const ok = filter === "all" || filter === lv || (filter === "done" && st === "done") || (filter === "left" && st !== "done")
      card.hidden = !ok
      links.get(card.dataset.id).hidden = !ok
      if (ok) n++
    }
    $("#empty").style.display = n || !cards.length ? "none" : "block"
  }
  const msg = (text, kind = "") => {
    const m = $("#msg")
    m.className = "msg" + (kind ? " " + kind : "")
    m.textContent = text
  }
  function showSaved() {
    const el = $("#saved")
    el.className = "saved"
    if (pending.size && !name()) { el.className = "saved bad"; el.textContent = "이름을 적으면 저장됩니다." }
    else if (saveError) { el.className = "saved bad"; el.textContent = saveError }
    else if (busy.size || pending.size) el.textContent = "저장 중…"
    else el.textContent = lastSaved ? `모두 저장됨 ${hm(lastSaved)}` : ""
  }

  // ---------- 이름 ----------
  const who = $("#who")
  const name = () => who.value.trim()
  try { who.value = localStorage.getItem(NAME_KEY) || "" } catch {}
  who.addEventListener("input", () => {
    who.removeAttribute("aria-invalid")
    msg("")
    try { if (name()) localStorage.setItem(NAME_KEY, name()) } catch {}
    showSaved()
  })
  who.addEventListener("change", () => { if (name()) for (const id of [...pending.keys()]) flush(id) })

  // ---------- 고치기·저장 ----------
  function edit(card, patch) {
    const id = card.dataset.id
    pending.set(id, { ...(pending.get(id) || {}), ...patch })
    paint(card)
    counts()
    clearTimeout(timers.get(id))
    if (!name()) {
      who.setAttribute("aria-invalid", "true")
      msg("수정한 사람 이름을 먼저 적어 주세요. 이름을 적으면 고친 내용이 저장됩니다.", "err")
    } else {
      timers.set(id, setTimeout(() => flush(id), SAVE_MS))
    }
    showSaved()
  }

  async function flush(id) {
    clearTimeout(timers.get(id))
    const sent = pending.get(id)
    if (!sent || !name() || busy.has(id)) return showSaved()
    busy.add(id)
    showSaved()
    let retry = false
    try {
      const { edit: e } = await api("/api/moarok/fix", { method: "POST", body: { id, patch: sent, member: name() } })
      const now = pending.get(id)
      if (now) {
        for (const k of Object.keys(sent)) if (same(now[k], sent[k])) delete now[k]
        if (!Object.keys(now).length) pending.delete(id)
      }
      if (!server.get(id) || server.get(id).seq < e.seq) server.set(id, e)
      lastSaved = new Date()
      saveError = ""
    } catch (err) {
      if (err.locked) { busy.delete(id); lock(); return }
      if (err.status === 400 || err.status === 404) {
        saveError = `${id}: ${said(err)}`
        msg(saveError, "err")
      } else {
        saveError = "저장하지 못했습니다. 다시 시도하는 중입니다."
        retry = true
      }
    } finally {
      busy.delete(id)
    }
    const card = cardOf(id)
    if (card) { fill(card); paint(card) }
    counts()
    showSaved()
    if (retry) setTimeout(() => flush(id), RETRY_MS)
    else if (pending.has(id) && !saveError) flush(id)
  }

  // ---------- 다른 사람이 고친 내용 받기 ----------
  function take(edits) {
    const touched = []
    for (const e of edits || []) {
      if (!items.has(e.id)) continue
      const s = server.get(e.id)
      if (s && s.seq >= e.seq) continue
      server.set(e.id, e)
      touched.push(e.id)
    }
    for (const id of touched) { const card = cardOf(id); fill(card); paint(card) }
    if (touched.length) counts()
  }
  async function poll() {
    if (polling || !started) return
    polling = true
    try {
      const r = await api(`/api/moarok/fix?since=${cursor}`)
      take(r.edits)
      cursor = r.cursor
    } catch (err) {
      if (err.locked) lock()
    } finally {
      polling = false
    }
  }

  // ---------- 처음 불러오기 ----------
  function wire(card) {
    const id = card.dataset.id
    for (const el of $$("[data-f]", card)) {
      const f = el.dataset.f
      el.addEventListener("input", () => { fit(el); edit(card, { [f]: el.value === orig(id, f) ? null : el.value }) })
      // 고치는 동안 미뤄 둔 다른 사람의 값은 칸을 떠날 때 채운다.
      el.addEventListener("blur", () => {
        if (f in (pending.get(id) || {})) return
        const v = cur(id, f)
        if (el.value !== v) { el.value = v; fit(el) }
      })
    }
    for (const b of $$("input[type=checkbox]", card)) {
      b.addEventListener("change", () => {
        const d = new Set(doneOf(id))
        if (b.checked) d.add(Number(b.dataset.i)); else d.delete(Number(b.dataset.i))
        edit(card, { done: [...d].sort((x, y) => x - y) })
        apply()
      })
    }
    for (const u of $$("[data-u]", card)) {
      u.addEventListener("click", () => {
        const f = u.dataset.u, el = $(`[data-f="${f}"]`, card)
        el.value = orig(id, f)
        fit(el)
        edit(card, { [f]: null })
        el.focus()
      })
    }
    for (const z of $$(".zoom", card)) z.addEventListener("click", () => view($("img", z)))
  }

  function build(list) {
    const cardItems = list.filter((it) => it.kind === "card"), missing = list.find((it) => it.kind === "missing")
    for (const it of cardItems) items.set(it.id, it)
    $("#loading").remove()
    $("#empty").insertAdjacentHTML("beforebegin", cardItems.map(cardHtml).join("\n"))
    if (missing) $("#cards").insertAdjacentHTML("beforeend", missingHtml(missing))
    $("#index").innerHTML = cardItems.map((it) =>
      `<li data-k="${esc(it.id)}"><a href="#${esc(it.id)}"><svg aria-hidden="true"><use href="#s-open"/></svg><span class="key">${esc(it.id)}</span><span class="nm">${esc(short(it.pays[0]?.merchant))}</span></a></li>`).join("")
    cards = $$(".card")
    links = new Map($$("#index li").map((l) => [l.dataset.k, l]))
    const n = cardItems.length, nfix = cardItems.filter((it) => it.level === "fix").length
    $("#nall").textContent = n
    $("#nfix").textContent = nfix
    $("#ncheck").textContent = n - nfix
    $("#lead").textContent = n
      ? `검토에서 고치거나 확인할 내용이 나온 회의록 ${n}건입니다(고칠 것 ${nfix}건, 확인만 ${n - nfix}건). 결제 정보(금액·승인번호)는 고치지 않습니다. 여기서 고친 내용은 모아록에 바로 들어가지 않고, 담당자가 확인한 뒤 반영합니다.`
      : "아직 올라온 건이 없습니다. 담당자에게 문의해 주세요."
    for (const card of cards) wire(card)
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) for (const [k, l] of links) l.classList.toggle("on", k === e.target.id)
    }), { rootMargin: "-30% 0px -60% 0px" })
    cards.forEach((c) => io.observe(c))
  }

  async function load() {
    try {
      const r = await api("/api/moarok/fix")
      build(r.items || [])
      for (const e of r.edits || []) if (items.has(e.id)) server.set(e.id, e)
      cursor = r.cursor
      for (const card of cards) { fill(card, true); paint(card) }
      counts()
      apply()
      fitBar()
      started = true
    } catch (err) {
      if (err.locked) return lock()
      $("#loading").textContent = said(err) + " 화면을 새로 고쳐 주세요."
    }
  }

  // ---------- 비밀번호 ----------
  function lock() {
    started = false
    $("#app").hidden = true
    $("#gate").hidden = false
    $("#gatePw").focus()
  }
  $("#gateForm").addEventListener("submit", async (e) => {
    e.preventDefault()
    const pw = $("#gatePw"), err = $("#gateErr"), go = $("#gateGo")
    if (!pw.value.trim()) {
      pw.setAttribute("aria-invalid", "true")
      err.textContent = "비밀번호를 입력해 주세요."
      pw.focus()
      return
    }
    go.disabled = true
    err.textContent = ""
    try {
      await api("/api/moarok/auth", { method: "POST", body: { password: pw.value } })
      pw.value = ""
      pw.removeAttribute("aria-invalid")
      $("#gate").hidden = true
      $("#app").hidden = false
      if (items.size) {
        started = true
        for (const id of [...pending.keys()]) flush(id)
        poll()
      } else {
        load()
      }
    } catch (x) {
      pw.setAttribute("aria-invalid", "true")
      err.textContent = said(x)
      pw.select()
    } finally {
      go.disabled = false
    }
  })

  // ---------- 표로 내려받기(담당자용) ----------
  $("#export").addEventListener("click", () => {
    const now = new Date(), stamp = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${hm(now)}`
    const head = ["건", "구분", "결제", "상태", "고친 칸", ...F.map((f) => LABEL[f]), "처리한 항목", "남은 항목", "마지막 고친 사람", "마지막 고친 시각", "내려받은 시각"]
    const rows = cards.map((card) => {
      const id = card.dataset.id, it = items.get(id), d = doneOf(id), s = server.get(id)
      return [id, it.level === "fix" ? "고칠 것" : "확인만",
        it.pays.map((p) => `${p.key} ${p.date} ${p.time} ${p.merchant} ${p.amount}원`).join(" / "), ST[status(id)],
        F.filter((f) => changed(id, f)).map((f) => LABEL[f]).join(", "), ...F.map((f) => cur(id, f)),
        d.map((i) => i + 1).join(", "), it.issues.filter((_, i) => !d.includes(i)).map(([w]) => w).join(" / "),
        s?.member || "", s ? when(s.at) : "", stamp]
    })
    // 엑셀이 수식으로 읽지 않게 =·@로 시작하는 칸 앞에 '를 붙인다.
    const q = (v) => '"' + String(v ?? "").replace(/^([=@])/, "'$1").replace(/"/g, '""') + '"'
    const csv = "\ufeff" + [head, ...rows].map((r) => r.map(q).join(",")).join("\r\n")
    const fname = `회의록 수정본_${stamp.replace(/[-: ]/g, "")}.csv`
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    a.download = fname
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    msg(`내려받았습니다: ${fname}`, "ok")
  })

  // ---------- 걸러 보기·크게 보기·기타 ----------
  for (const b of $$(".chip")) {
    b.addEventListener("click", () => {
      filter = b.dataset.v
      $$(".chip").forEach((x) => x.setAttribute("aria-pressed", String(x === b)))
      apply()
    })
  }
  const viewer = $("#viewer"), vimg = document.createElement("img")
  viewer.append(vimg)
  function view(img) { vimg.src = img.src; vimg.alt = img.alt; viewer.showModal() }
  $("#vclose").addEventListener("click", () => viewer.close())
  viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close() })

  const bar = $("#bar")
  function fitBar() { document.documentElement.style.setProperty("--bar-h", bar.offsetHeight + "px") }
  addEventListener("resize", fitBar)
  addEventListener("focus", poll)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") poll()
    else for (const id of [...pending.keys()]) flush(id)
  })
  setInterval(() => { if (document.visibilityState === "visible") poll() }, POLL_MS)
  addEventListener("beforeunload", (e) => { if (pending.size || busy.size) { e.preventDefault(); e.returnValue = "" } })

  load()
})()
