import { useCallback, useLayoutEffect, useRef } from 'react'
import type { PointerEvent, ReactNode } from 'react'

const MIN_THUMB_HEIGHT = 36
const SCROLL_VISIBILITY_MS = 650

interface ThumbDrag {
  pointerId: number
  startY: number
  startScroll: number
  scrollPerPixel: number
}

interface SidebarScrollAreaProps {
  id: string
  hidden: boolean
  children: ReactNode
}

export default function SidebarScrollArea({ id, hidden, children }: SidebarScrollAreaProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLDivElement>(null)
  const drag = useRef<ThumbDrag | null>(null)
  const hideTimer = useRef<number | undefined>(undefined)

  const updateThumb = useCallback(() => {
    const area = viewport.current
    const rail = track.current
    const handle = thumb.current
    if (!area || !rail || !handle) return

    const scrollRange = area.scrollHeight - area.clientHeight
    rail.hidden = scrollRange <= 0
    if (rail.hidden) return

    const trackHeight = rail.clientHeight
    const proportionalHeight = Math.round(trackHeight * area.clientHeight / area.scrollHeight)
    const height = Math.min(trackHeight, Math.max(MIN_THUMB_HEIGHT, proportionalHeight))
    const position = Math.max(0, Math.min(1, area.scrollTop / scrollRange))
    handle.style.height = `${height}px`
    handle.style.transform = `translateY(${position * (trackHeight - height)}px)`
  }, [])

  useLayoutEffect(() => {
    updateThumb()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateThumb)
    if (viewport.current) observer?.observe(viewport.current)
    if (content.current) observer?.observe(content.current)
    return () => {
      observer?.disconnect()
      window.clearTimeout(hideTimer.current)
    }
  }, [updateThumb])

  function handleScroll() {
    updateThumb()
    const rail = track.current
    if (!rail || rail.hidden) return
    rail.dataset.scrolling = ''
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => delete rail.dataset.scrolling, SCROLL_VISIBILITY_MS)
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    const area = viewport.current
    const rail = track.current
    if (event.button !== 0 || !area || !rail || drag.current) return
    const travel = rail.clientHeight - event.currentTarget.offsetHeight
    if (travel <= 0) return

    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScroll: area.scrollTop,
      scrollPerPixel: (area.scrollHeight - area.clientHeight) / travel,
    }
    rail.dataset.dragging = ''
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const activeDrag = drag.current
    const area = viewport.current
    if (!area || activeDrag?.pointerId !== event.pointerId) return
    area.scrollTop = activeDrag.startScroll + (event.clientY - activeDrag.startY) * activeDrag.scrollPerPixel
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    if (track.current) delete track.current.dataset.dragging
  }

  return (
    <div className="sidebar-scroll-area relative min-h-0 flex-1" hidden={hidden}>
      <div
        id={id}
        ref={viewport}
        className="sidebar-viewport h-full overflow-y-auto overscroll-contain"
        role="region"
        aria-label="Map settings"
        tabIndex={0}
        onScroll={handleScroll}
      >
        <div ref={content}>{children}</div>
      </div>
      <div ref={track} className="sidebar-scrollbar" aria-hidden="true" hidden>
        <div
          ref={thumb}
          className="sidebar-scrollbar-thumb"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        />
      </div>
    </div>
  )
}
