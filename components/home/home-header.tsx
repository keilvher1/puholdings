"use client"

/* eslint-disable @next/next/no-img-element -- 기존 로고의 크롭과 흰색 처리를 유지한다. */
import { useEffect, useRef, useState } from "react"

const links = [
  { id: "company", title: "Company" },
  { id: "investment", title: "Investment Areas" },
  { id: "portfolio", title: "Portfolio" },
  { id: "team", title: "Team" },
  { id: "signature", title: "Program", label: "Program 프로그램" },
  { id: "contact", title: "Contact" },
]

export function HomeHeader() {
  const header = useRef<HTMLElement>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState("home")
  const [atEnd, setAtEnd] = useState(false)
  const [stagePosition, setStagePosition] = useState<"top" | "leaving" | "behind">("top")

  useEffect(() => {
    const bar = header.current!
    const home = document.querySelector("#puh #home")!
    const stage = home.querySelector(".hero-stage")!
    const copy = stage.querySelector(".hero-copy")!
    let releaseAt = 0
    let clearance = 0
    let frame = 0

    function update() {
      frame = 0
      const offset = window.scrollY - releaseAt
      setStagePosition(offset < 1 ? "top" : offset < clearance ? "leaving" : "behind")
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    function measure() {
      // 무대가 위로 움직이기 시작하는 위치다. 장면을 쌓으면 무대와 트랙 높이가 같아 맨 위가 된다.
      const box = stage.getBoundingClientRect()
      releaseAt = window.scrollY + home.getBoundingClientRect().bottom - box.height
      clearance = copy.getBoundingClientRect().top - box.top - bar.offsetHeight
      queue()
    }

    const observer = new ResizeObserver(measure)
    observer.observe(home)
    observer.observe(stage)
    observer.observe(copy)
    observer.observe(bar)
    measure()
    window.addEventListener("scroll", queue, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", queue)
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const sections = document.querySelectorAll("#puh main > section[id]")
    // 화면이 길면 CONTACT가 머리글까지 올라오기 전에 문서가 끝난다.
    const footer = document.querySelector("#puh footer")
    const end = new IntersectionObserver(([entry]) => setAtEnd(entry.isIntersecting))
    if (footer) end.observe(footer)

    let observer: IntersectionObserver
    let frame = 0

    // 머리글 바로 아래의 한 줄을 지나는 섹션을 관찰한다. 긴 섹션도 같은 기준으로 판정한다.
    function observe() {
      frame = 0
      const line = header.current!.offsetHeight + 1
      const bottom = Math.max(0, window.innerHeight - line - 1)
      observer?.disconnect()
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setCurrent(entry.target.id)
        }
      }, { rootMargin: `-${line}px 0px -${bottom}px 0px` })
      sections.forEach((section) => observer.observe(section))
    }
    function resize() {
      if (!frame) frame = requestAnimationFrame(observe)
    }
    observe()
    window.addEventListener("resize", resize)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", resize)
      observer.disconnect()
      end.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const mobile = window.matchMedia("(max-width: 760px)")
    const closeMenu = () => setOpen(false)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMenu()
        menu.current?.focus({ preventScroll: true })
      }
    }
    mobile.addEventListener("change", closeMenu)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      mobile.removeEventListener("change", closeMenu)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const close = () => setOpen(false)
  const visible = atEnd ? "contact" : current

  return (
    <header
      ref={header}
      data-solid={visible !== "home" || open || stagePosition !== "top"}
      data-covered={stagePosition === "behind"}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
      }}
    >
      <a className="brand official-brand" href="#home" aria-label="포항연합기술지주 홈" onClick={close}>
        <img src="/home/pu-holdings-logo.png" alt="포항연합기술지주" width="621" height="196" />
      </a>
      <button
        ref={menu}
        type="button"
        className="menu"
        aria-label={open ? "메뉴 닫기" : "메뉴 열기"}
        aria-expanded={open}
        aria-controls="home-navigation"
        onClick={() => setOpen((v) => !v)}
      >
        메뉴 ☰
      </button>
      <nav id="home-navigation" aria-label="주 메뉴" className={open ? "open" : undefined}>
        {links.map(({ id, title, label }) => (
          <a
            key={id} href={`#${id}`} aria-label={label}
            aria-current={visible === id ? "true" : undefined}
            onClick={close}
          >
            {title}
          </a>
        ))}
      </nav>
    </header>
  )
}
