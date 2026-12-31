import type { KeyboardEvent } from 'react'

export function navigateMenu(event: KeyboardEvent<HTMLDivElement>, selector = 'button:not(:disabled)') {
  const { key, currentTarget } = event
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return
  event.preventDefault()
  const items = [...currentTarget.querySelectorAll<HTMLElement>(selector)]
  if (!items.length) return
  const index = items.indexOf(document.activeElement as HTMLElement)
  const step = key === 'ArrowDown' ? 1 : -1
  const next = key === 'Home' ? 0
    : key === 'End' ? items.length - 1
    : (index + step + items.length) % items.length
  items[next].focus()
}
