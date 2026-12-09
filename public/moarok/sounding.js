// 수심도 — 증빙 현황 요약 띠에서, 고른 기간의 증빙 대상 거래를 거래일 자리에 부표 하나씩 찍는다.
// 가로는 실제 날짜 비율이다. 같은 날(기간이 넓으면 같은 주·같은 달) 거래는 위로 쌓고, 빠진 것(✕)을 바닥에 깔아
// 날마다 견줄 수 있게 한다. 부표가 8px 이상이면 스프라이트 모양(● ▲ ✕), 더 촘촘하면 네모(있음은 속 빈 네모)로 그린다.
// 표지 하나가 거래 하나다. 마우스는 가까운 부표를 짚어 주고 누르면 연다. 손가락은 한 번 눌러 확인하고 한 번 더 눌러 연다.
// 키보드는 좌우 화살표로 날짜 칸을, 위아래로 같은 칸 안을 옮기고 Enter·Space로 연다(listbox + aria-activedescendant).
(() => {
  "use strict";
  const SVG = "http://www.w3.org/2000/svg", DAY = 864e5;
  const STACK = { miss: 0, part: 1, ok: 2 };
  const SIZES = [10, 8, 6, 5, 4, 3];
  const FIELD_H = 40, AXIS_H = 18, MIN_BIN = 9, MAX_H = 96;
  let serial = 0; // aria-activedescendant가 가리킬 id는 문서 안에서 하나뿐이어야 하므로 그림마다 앞머리를 달리한다
  const make = (tag, attrs = {}) => {
    const n = document.createElementNS(SVG, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  const dayOf = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  };

  window.createSoundingChart = ({ onOpen }) => {
    const root = document.createElement("div"), idBase = "snd" + ++serial + "-";
    root.className = "sounding";
    root.tabIndex = 0;
    root.hidden = true;
    root.setAttribute("role", "listbox");
    const svg = make("svg", { class: "soundSvg", role: "none" });
    const axis = make("g", { class: "axis", "aria-hidden": "true" });
    const field = make("g", { role: "none" });
    // 열린 거래는 날짜 축 밑의 남색 막대, 짚은 거래(마우스·손가락·키보드)는 부표를 두른 2px 남색 테두리 —
    // 둘이 한 부표에 겹치거나 나란히 있어도 겹테두리로 보이지 않게 모양을 나눈다
    const selMark = make("rect", { class: "selMark", height: 3, visibility: "hidden", "aria-hidden": "true" });
    const actRing = make("rect", { class: "ring", rx: 2, visibility: "hidden", "aria-hidden": "true" });
    const tip = document.createElement("div");
    tip.className = "soundTip";
    tip.hidden = true;
    tip.setAttribute("aria-hidden", "true");
    svg.append(axis, field, selMark, actRing);
    root.append(svg, tip);

    const nodes = new Map(), seen = new Map();
    let units = [], start = "", end = "", placed = [], bins = [], selected = "", activeId = "", kind = "mouse", width = 0, fieldH = FIELD_H, drawn = "";

    function layout() {
      const w = Math.floor(root.clientWidth);
      if (!w || root.hidden) return;
      const sig = w + "|" + start + "|" + end + "|" + units.map(u => u.id + ":" + u.state + ":" + u.text).join("\n");
      if (sig === drawn) return paint();
      drawn = sig;
      width = w;
      const t0 = dayOf(start), t1 = dayOf(end), days = Math.max(1, Math.round((t1 - t0) / DAY) + 1), px = w / days;
      const xOf = t => (t - t0) / DAY * px;
      // 하루 칸이 너무 좁으면 주(월요일 시작)로, 그래도 좁으면 달로 묶는다
      const grain = px >= MIN_BIN ? "day" : px * 7 >= MIN_BIN ? "week" : "month";
      const span = t => {
        if (grain === "day") return [t, t + DAY];
        const d = new Date(t);
        if (grain === "week") {
          const s = t - ((d.getUTCDay() + 6) % 7) * DAY;
          return [s, s + 7 * DAY];
        }
        return [Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)];
      };
      const byStart = new Map();
      for (const u of units) {
        const t = dayOf(u.date), [s, e] = span(t);
        let b = byStart.get(s);
        if (!b) byStart.set(s, b = { x0: Math.max(0, xOf(s)), x1: Math.min(w, xOf(e)), list: [] });
        b.list.push({ u, t });
      }
      bins = [...byStart.values()].sort((a, b) => a.x0 - b.x0);
      for (const b of bins) b.list.sort((a, c) => STACK[a.u.state] - STACK[c.u.state] || a.t - c.t);

      // 가장 많이 쌓인 칸도 들어가는 가장 큰 부표를 고른다(칸 사이 1px은 비운다)
      let size = 0, gap = 1, step = 0, colsOf = null;
      for (const s of SIZES) {
        const g = s >= 8 ? 2 : 1, rows = Math.floor((FIELD_H + g) / (s + g));
        if (bins.every(b => Math.ceil(b.list.length / rows) * (s + g) - g <= b.x1 - b.x0 - 1)) {
          size = s; gap = g; step = s + g;
          colsOf = b => Math.ceil(b.list.length / rows);
          break;
        }
      }
      // 그림 높이는 늘 40px — 기간을 바꿔도 아래 표가 오르내리지 않고, 짚은 거래 설명이 부표 위 빈자리에 들어간다
      fieldH = FIELD_H;
      if (!size) {
        // 가장 작은 네모로도 넘치면 그림을 위로 늘리고(최대 96px), 그래도 모자라면 조금씩 겹쳐 쌓는다
        size = 3; gap = 1;
        colsOf = b => Math.max(1, Math.floor((b.x1 - b.x0 - 1 + gap) / (size + gap)));
        const rows = Math.max(...bins.map(b => Math.ceil(b.list.length / colsOf(b))));
        fieldH = Math.max(FIELD_H, Math.min(MAX_H, rows * (size + gap) - gap));
        step = rows > 1 ? Math.min(size + gap, (fieldH - size) / (rows - 1)) : size + gap;
      }
      placed = [];
      for (const [index, b] of bins.entries()) {
        const cols = colsOf(b), used = Math.min(b.list.length, cols) * (size + gap) - gap;
        const left = Math.round(b.x0 + (b.x1 - b.x0 - used) / 2);
        b.index = index;
        b.cols = cols;
        b.first = placed.length;
        b.list.forEach(({ u }, k) => placed.push({ u, bin: b, s: size, x: left + (k % cols) * (size + gap), y: Math.round(fieldH - size - Math.floor(k / cols) * step) }));
        b.last = placed.length - 1;
      }

      // 아이콘용 전역 svg 규칙(18px)을 이기도록 크기는 인라인으로 준다
      svg.setAttribute("width", w);
      svg.setAttribute("height", fieldH + AXIS_H);
      svg.style.width = w + "px";
      svg.style.height = (fieldH + AXIS_H) + "px";
      drawAxis(t0, t1, days, px, w);
      const dense = size < 8, keep = new Set();
      placed.forEach((p, i) => {
        const id = p.u.id;
        keep.add(id);
        let n = nodes.get(id);
        if (!n) nodes.set(id, n = { g: make("g", { class: "u", role: "option" }), glyph: null, look: "" });
        const look = p.u.state + (dense ? "/dot" : "/buoy") + size;
        if (n.look !== look) {
          // 촘촘한 네모에서 있음은 속 빈 네모(1px 테두리를 픽셀에 맞춘다) — 있음과 없음은 밝기가 같아 색을 못 보면 갈리지 않는다
          const inset = dense && p.u.state === "ok" ? .5 : 0;
          const glyph = dense
            ? make("rect", { class: "dot " + p.u.state, x: inset, y: inset, width: size - inset * 2, height: size - inset * 2, rx: size >= 5 ? 1 : 0 })
            : make("use", { href: "#b-" + p.u.state, width: size, height: size });
          // 상태가 바뀐 거래만 표의 표지처럼 두 단계로 딱 자리 잡는다(크기만 바뀐 것은 그대로)
          if (seen.has(id) && seen.get(id) !== p.u.state) glyph.classList.add("flip");
          if (n.glyph) n.glyph.replaceWith(glyph); else n.g.append(glyph);
          n.glyph = glyph;
          n.look = look;
        }
        seen.set(id, p.u.state);
        n.g.setAttribute("transform", "translate(" + p.x + " " + p.y + ")");
        n.g.id = idBase + i;
        n.g.setAttribute("aria-label", p.u.text);
        n.g.setAttribute("aria-posinset", String(i + 1));
        n.g.setAttribute("aria-setsize", String(placed.length));
        p.node = n.g;
      });
      for (const [id, n] of nodes) if (!keep.has(id)) { n.g.remove(); nodes.delete(id); }
      field.replaceChildren(...placed.map(p => p.node));
      paint();
    }

    // 날짜 축: 한 달이면 1·8·15·22·29일, 더 길면 달 첫날(자리가 넉넉하면 15일도). 겹치는 글자는 빼고 눈금만 둔다.
    function drawAxis(t0, t1, days, px, w) {
      axis.replaceChildren();
      const y = fieldH + 1.5;
      axis.append(make("line", { class: "base", x1: 0, x2: w, y1: y, y2: y }));
      const first = new Date(t0), fy = first.getUTCFullYear(), fm = first.getUTCMonth();
      const multiYear = new Date(t1).getUTCFullYear() !== fy, ticks = [];
      if (days <= 31) {
        for (const d of [1, 8, 15, 22, 29]) {
          const t = Date.UTC(fy, fm, d);
          if (t <= t1) ticks.push({ t, text: d === 1 ? (fm + 1) + "월 1일" : d + "일", major: d === 1 });
        }
      } else {
        // 달 칸이 좁으면(휴대폰에서 1년) 첫 달과 해가 바뀌는 달만 '월'을 붙이고 나머지는 숫자만 쓴다
        const compact = px * 28 < 36;
        for (let k = 0; ; k++) {
          const t = Date.UTC(fy, fm + k, 1);
          if (t > t1) break;
          const d = new Date(t), m = d.getUTCMonth(), yr = d.getUTCFullYear(), yearMark = multiYear && (k === 0 || m === 0);
          ticks.push({ t, text: (yearMark ? yr + "년 " : "") + (m + 1) + (compact && k > 0 && !yearMark ? "" : "월"), major: true });
          const mid = Date.UTC(yr, m, 15);
          if (px * 14 >= 56 && mid <= t1) ticks.push({ t: mid, text: "15일", major: false });
        }
      }
      let right = -Infinity;
      for (const tk of ticks) {
        const x = Math.round((tk.t - t0) / DAY * px) + .5;
        axis.append(make("line", { class: "tick", x1: x, x2: x, y1: fieldH + 2, y2: fieldH + 5 }));
        const label = make("text", { x: Math.floor(x), y: fieldH + AXIS_H - 2, class: tk.major ? "major" : "" });
        label.textContent = tk.text;
        axis.append(label);
        // 실제 글자 폭으로 겹침을 본다 — 오른쪽 끝에 걸리면 끝에 맞추고, 앞 글자와 겹치면 글자만 뺀다(눈금은 둔다)
        const tw = label.getComputedTextLength();
        let leftEdge = Math.floor(x);
        if (leftEdge + tw > w) { label.setAttribute("x", w); label.setAttribute("text-anchor", "end"); leftEdge = w - tw; }
        if (leftEdge < right + 4) { label.remove(); continue; }
        right = leftEdge + tw;
      }
    }

    function ring(r, p, off) {
      if (!p) { r.setAttribute("visibility", "hidden"); return; }
      r.setAttribute("x", p.x - off);
      r.setAttribute("y", p.y - off);
      r.setAttribute("width", p.s + off * 2);
      r.setAttribute("height", p.s + off * 2);
      r.setAttribute("visibility", "visible");
    }
    function mark(p) {
      if (!p) { selMark.setAttribute("visibility", "hidden"); return; }
      selMark.setAttribute("x", p.x - 2);
      selMark.setAttribute("y", fieldH + 2);
      selMark.setAttribute("width", p.s + 4);
      selMark.setAttribute("visibility", "visible");
    }
    function paint() {
      mark(placed.find(p => p.u.id === selected));
      for (const p of placed) p.node.setAttribute("aria-selected", p.u.id === selected ? "true" : "false");
      show(placed.findIndex(p => p.u.id === activeId));
    }
    function show(i) {
      const p = placed[i];
      ring(actRing, p, 3);
      if (!p) {
        activeId = "";
        tip.hidden = true;
        root.removeAttribute("aria-activedescendant");
        return;
      }
      activeId = p.u.id;
      root.setAttribute("aria-activedescendant", p.node.id);
      tip.textContent = p.u.text + (kind === "touch" ? " · 한 번 더 누르면 엽니다" : "");
      tip.hidden = false;
      tip.style.left = "0px"; // 칸 너비 전체로 재야 쓸데없이 줄이 바뀌지 않는다
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = Math.max(0, Math.min(width - tw, Math.round(p.x + p.s / 2 - tw / 2))) + "px";
      // 부표 위 빈자리(띠의 줄 사이 8px까지)에 들어가면 위에, 아니면(높이 쌓인 칸·두 줄 설명) 요약 문장을 덮지 않게 날짜 축 아래에
      const above = p.y - th - 7;
      tip.style.top = (above >= -8 ? above : fieldH + AXIS_H + 4) + "px";
    }
    // 가장 가까운 부표(세로 거리는 덜 따져, 칸 위쪽 빈자리를 짚어도 그 칸의 맨 위 부표를 고른다)
    function nearest(x, y) {
      if (y < -12 || y > fieldH + AXIS_H) return -1;
      let best = -1, bestD = Infinity;
      for (const b of bins) {
        if (b.x1 + 8 < x) continue;
        if (b.x0 - 8 > x) break;
        for (let i = b.first; i <= b.last; i++) {
          const p = placed[i], dx = p.x + p.s / 2 - x, dy = (p.y + p.s / 2 - y) * .6, d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = i; }
        }
      }
      return best;
    }
    // 키보드로 처음 들어오면 열려 있는 거래, 없으면 처음 빠진 거래에서 시작한다
    function startIndex() {
      const s = placed.findIndex(p => p.u.id === selected);
      if (s >= 0) return s;
      const m = placed.findIndex(p => p.u.state === "miss");
      return m >= 0 ? m : 0;
    }
    const local = e => {
      const r = svg.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    root.addEventListener("pointermove", e => {
      if (e.pointerType === "touch") return;
      kind = e.pointerType || "mouse";
      const i = nearest(...local(e));
      root.classList.toggle("over", i >= 0);
      if (i >= 0) show(i);
    });
    root.addEventListener("pointerleave", e => {
      // 손가락은 뗄 때마다 leave가 오므로 짚어 둔 부표를 지우지 않는다(두 번째 누름으로 열어야 한다)
      if (e.pointerType === "touch") return;
      root.classList.remove("over");
      if (!(document.activeElement === root && root.matches(":focus-visible"))) show(-1);
    });
    root.addEventListener("pointerdown", e => { kind = e.pointerType || "mouse"; });
    root.addEventListener("click", e => {
      const i = nearest(...local(e));
      if (i < 0) return;
      if (kind === "touch" && placed[i].u.id !== activeId) { show(i); return; }
      onOpen(placed[i].u.id);
      // 손가락으로 연 다음에는 설명을 걷는다(손가락은 떼도 짚은 상태가 남는다). 열린 거래는 축 밑 막대로 남는다
      if (kind === "touch") show(-1);
    });
    root.addEventListener("focus", () => { if (!activeId && root.matches(":focus-visible")) show(startIndex()); });
    root.addEventListener("blur", () => show(-1));
    root.addEventListener("keydown", e => {
      if (!placed.length) return;
      const i = placed.findIndex(p => p.u.id === activeId);
      if ((e.key === "Enter" || e.key === " ") && i >= 0) {
        e.preventDefault();
        onOpen(placed[i].u.id);
        return;
      }
      let next;
      if (i < 0) next = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key) ? startIndex() : -1;
      else if (e.key.startsWith("Arrow")) {
        // 좌우는 이웃 날짜 칸의 같은 높이로(칸이 낮으면 맨 위로), 위아래는 같은 칸 안에서 한 줄씩(줄이 여러 칸으로 놓여도 화면 그대로)
        const b = placed[i].bin, k = i - b.first, len = b.last - b.first + 1, row = Math.floor(k / b.cols), col = k % b.cols;
        const into = nb => nb.first + Math.min(nb.last - nb.first, row * nb.cols + Math.min(col, nb.cols - 1));
        if (e.key === "ArrowRight") next = b.index < bins.length - 1 ? into(bins[b.index + 1]) : i;
        else if (e.key === "ArrowLeft") next = b.index > 0 ? into(bins[b.index - 1]) : i;
        else if (e.key === "ArrowUp") next = k + b.cols < len ? i + b.cols : Math.floor((len - 1) / b.cols) > row ? b.last : i;
        else next = k >= b.cols ? i - b.cols : i;
      } else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = placed.length - 1;
      else return;
      if (next < 0) return;
      e.preventDefault();
      kind = "keyboard";
      show(next);
    });
    // 띠 너비가 바뀌면 다시 놓는다(자료가 같으면 layout이 그리지 않고 넘어간다)
    new ResizeObserver(() => layout()).observe(root);

    return {
      root,
      update(next) {
        start = next.start;
        end = next.end;
        const t0 = dayOf(start), t1 = dayOf(end);
        units = next.units.filter(u => { const t = dayOf(u.date); return t >= t0 && t <= t1; });
        root.hidden = !units.length;
        layout();
      },
      select(id) {
        selected = id || "";
        if (!root.hidden) paint();
      },
      hide() {
        root.hidden = true;
        show(-1);
      }
    };
  };
})();
