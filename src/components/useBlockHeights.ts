import { useEffect, useRef, useState } from 'react'

// Only the viewport, focused/selected rows and the gaps between them need elements.
export function useBlockHeights<T extends HTMLElement>(length: number, size: number, estimate: number, pinned = -1, showAll = false) {
  const first = useRef<T>(null)
  const [range, setRange] = useState({ top: 0, bottom: 1000, focus: -1 })
  const heights = useRef(new Map<number, number>())
  const windowed = !showAll && length > 6 * size && typeof ResizeObserver !== 'undefined'
  const blocks: { start: number; gap: number }[] = []
  let y = 0
  for (let start = 0; start < length; start += size) {
    const height = heights.current.get(start) ?? Math.min(size, length - start) * estimate
    const visible = !windowed || start === range.focus || start === pinned || (y + height >= range.top && y <= range.bottom)
    const last = blocks.at(-1)
    if (!visible && last?.gap) last.gap += height
    else blocks.push({ start, gap: visible ? 0 : height })
    y += height
  }
  const visibleStarts = blocks.filter(block => !block.gap).map(block => block.start).join(',')
  useEffect(() => {
    const parent = first.current?.parentElement
    const root = parent?.closest<HTMLElement>('.duty-planning-table-wrap, .directory-list')
    if (!windowed || !root || !parent) return
    const update = () => {
      if (!root.clientHeight) return
      let focus = -1, resized = false
      for (const block of parent.querySelectorAll<T>(':scope > [data-start]')) {
        const start = Number(block.dataset.start)
        const height = block.offsetHeight
        if (height && height !== heights.current.get(start)) {
          heights.current.set(start, height)
          resized = true
        }
        if (block.contains(document.activeElement)) focus = start
      }
      const top = root.scrollTop - 240
      const bottom = root.scrollTop + root.clientHeight + 240
      setRange(prev => !resized && prev.focus === focus && Math.abs(prev.top - top) < 80
        && Math.abs(prev.bottom - bottom) < 80 ? prev : { top, bottom, focus })
    }
    // Scrolling can trigger many events in one frame. ResizeObserver already
    // runs once per layout, so coalesce only the scroll path.
    let frame = 0
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update() })
    }
    const observer = new ResizeObserver(update)
    observer.observe(root)
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      observer.disconnect()
      root.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [windowed, size, length, visibleStarts])
  return { first, blocks }
}
