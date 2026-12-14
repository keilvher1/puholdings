"use client"

/* eslint-disable @next/next/no-img-element -- 공개 홈의 기존 WebP를 원본 크기와 경로로 공유한다. */
import { useLayoutEffect, useRef, useState } from "react"

const scenes = [
  { word: "DISCOVER", name: "발굴", photo: "hero", width: 1536, height: 1024 },
  {
    word: "INVEST", name: "투자", photo: "university", width: 1100, height: 733,
    copy: "투자 가능한 기업으로 성장시켜 자본과 연결합니다.",
  },
  {
    word: "INCUBATE", name: "보육",
    copy: "창업기획자이자 LIPS 운영사로서 지역 기업의 다음 성장을 지원합니다.",
  },
  {
    word: "GROW", name: "성장", photo: "impact", width: 1100, height: 733,
    copy: "회수 성과가 지역의 새로운 도전으로 이어지는 선순환을 만듭니다.",
  },
]
const campuses = [
  { photo: "handong-incubator", width: 710, height: 479 },
  { photo: "handong-campus", width: 807, height: 465 },
  { photo: "pohang-tp", width: 1400, height: 550 },
  { photo: "sunlin-campus-user", width: 419, height: 300 },
  { photo: "pohang-university-user", width: 547, height: 365 },
]
const last = scenes.length - 1
const clamp = (value: number) => Math.max(0, Math.min(1, value))
type Mode = "scroll" | "flow" | "still"

// 장면의 정지점은 0, 1/3, 2/3, 1이다. 양 끝에 여백을 둬 한 장면을 읽는 동안 그림이 멈춘다.
function scrub(stage: HTMLElement, progress: number) {
  stage.style.setProperty("--progress", String(progress))
  for (let i = 1; i <= last; i++) {
    const t = clamp((progress * last - (i - 1) - 0.12) / 0.76)
    stage.style.setProperty(`--scene-${i}`, String(t * t * (3 - 2 * t)))
  }
}

export function HeroSection() {
  const track = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const action = useRef<HTMLDivElement>(null)
  const targets = useRef<number[]>([])
  const restoreFocus = useRef(false)
  const [active, setActive] = useState(0)
  const [mode, setMode] = useState<Mode | null>(null)

  useLayoutEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
    const stacked = window.matchMedia("(max-width: 760px), (max-aspect-ratio: 4/5)")
    const select = () => setMode(reduce.matches ? "still" : stacked.matches ? "flow" : "scroll")
    select()
    reduce.addEventListener("change", select)
    stacked.addEventListener("change", select)
    return () => {
      reduce.removeEventListener("change", select)
      stacked.removeEventListener("change", select)
    }
  }, [])

  useLayoutEffect(() => {
    if (!mode) return
    const root = track.current!
    const surface = stage.current!
    const panels = Array.from(surface.querySelectorAll<HTMLElement>(".hero-scene"))
    let frame = 0
    let dirty = true
    let distance = 1
    let midpoint = 0
    let previous = -1

    function update() {
      frame = 0
      const y = window.scrollY
      if (dirty) {
        dirty = false
        const box = root.getBoundingClientRect()
        const start = box.top + y
        distance = Math.max(1, box.height - surface.getBoundingClientRect().height)
        midpoint = window.innerHeight / 2
        targets.current = panels.map((panel, i) => mode === "scroll"
          ? start + distance * i / last
          : panel.getBoundingClientRect().top + y)
      }

      const stops = targets.current
      const progress = mode === "scroll"
        ? clamp((y - stops[0]) / distance)
        : stops.reduce((index, top, i) => y + midpoint >= top ? i : index, 0) / last
      if (progress === previous) return
      if (mode === "scroll") scrub(surface, progress)
      else surface.style.setProperty("--progress", String(progress))

      const index = Math.round(progress * last)
      if (index !== Math.round(previous * last)) {
        restoreFocus.current = !!action.current?.contains(document.activeElement)
        setActive(index)
      }
      previous = progress
    }

    function queue() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    function resize() {
      dirty = true
      queue()
    }

    update()
    const observer = new ResizeObserver(resize)
    observer.observe(root)
    observer.observe(surface)
    if (mode !== "scroll") panels.forEach((panel) => observer.observe(panel))
    window.addEventListener("resize", resize)
    window.addEventListener("scroll", queue, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener("resize", resize)
      window.removeEventListener("scroll", queue)
    }
  }, [mode])

  // 마지막 장면에서 버튼과 링크가 서로 교체될 때 키보드 초점을 잃지 않는다.
  useLayoutEffect(() => {
    if (restoreFocus.current) {
      action.current?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true })
      restoreFocus.current = false
    }
  }, [active])

  function seek(index: number) {
    window.scrollTo({ top: targets.current[index], behavior: mode === "still" ? "instant" : "smooth" })
    if (mode === "still") {
      stage.current?.querySelectorAll<HTMLElement>(".hero-caption")[index]?.focus({ preventScroll: true })
    }
  }

  function next(index: number) {
    const destination = index + 1
    return (
      <button
        type="button"
        aria-label={`다음 장면 0${destination + 1} ${scenes[destination].name}`}
        onClick={() => seek(destination)}
      >
        다음 장면 <span>↓</span>
      </button>
    )
  }

  return (
    <section className="hero" id="home" ref={track} data-mode={mode ?? "flow"}>
      <div className="hero-stage" ref={stage}>
        {scenes.map((scene, index) => (
          <div className="hero-scene" key={scene.word} data-active={active === index}>
            <div className="hero-art">
              {scene.photo ? (
                <img
                  src={`/home/${scene.photo}.webp`}
                  width={scene.width} height={scene.height} alt=""
                  loading={index === 0 ? "eager" : "lazy"}
                  fetchPriority={index === 0 ? "high" : undefined}
                  decoding="async"
                />
              ) : (
                <div className="hero-campuses">
                  {campuses.map(({ photo, width, height }) => (
                    <img key={photo} src={`/home/${photo}.webp`} width={width} height={height} alt="" loading="lazy" decoding="async" />
                  ))}
                </div>
              )}
            </div>
            <div className="hero-copy">
              <div className="hero-word" aria-hidden="true"><span>{scene.word}</span></div>
              <div className="hero-caption" tabIndex={mode === "still" ? -1 : undefined}>
                {scene.copy ? <p>{scene.copy}</p> : (
                  <>
                    <h1>지역의 가능성을 발굴하고,<br />투자로 성장을 연결합니다.</h1>
                    <p>대학과 지역의 창업기업이 더 넓은 시장으로 나아가도록.<br />발굴부터 투자, 보육과 후속 성장까지 함께합니다.</p>
                  </>
                )}
              </div>
            </div>
            {/* 동작 줄이기에서는 띠도 고정하지 않아 각 장면 끝에서 바로 다음으로 갈 수 있게 한다. */}
            {mode === "still" && index < last && <div className="hero-action">{next(index)}</div>}
          </div>
        ))}
        <div className="hero-bottom">
          <div className="hero-identity">
            경북 포항 유일 공공형 액셀러레이터
            <span>UNIVERSITY TECHNOLOGY HOLDINGS &amp; ACCELERATOR</span>
          </div>
          {mode && (
            <div className="hero-steps" role="group" aria-label="장면 이동">
              {scenes.map(({ name }, index) => (
                <button
                  type="button" key={name} aria-current={active === index ? "step" : undefined}
                  onClick={() => seek(index)}
                >
                  <span>0{index + 1}</span> {name}
                </button>
              ))}
            </div>
          )}
          <div className="hero-action" ref={action}>
            {mode && mode !== "still" && active !== last ? (
              next(active)
            ) : (
              <a href="#company" aria-label="회사 소개">회사 소개 <span>↓</span></a>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
