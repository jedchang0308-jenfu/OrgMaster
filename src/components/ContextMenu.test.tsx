/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DirectoryContextMenu } from './DirectoryContextMenu'
import { PositionContextMenu } from './PositionContextMenu'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function press(key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  act(() => { document.activeElement!.dispatchEvent(event) })
  return event.defaultPrevented
}

it('positions the directory menu within its layer and skips disabled actions in both directions', () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 30, 400, 300))
  const onClose = vi.fn()
  const items = ['新增', '編輯', '複製', '刪除'].map((label, i) => ({
    id: label, label, icon: null, onSelect: vi.fn(), disabled: i % 2 === 0,
  }))
  act(() => root.render(<DirectoryContextMenu x={95} y={110} label="名錄" items={items} onClose={onClose} />))
  const menu = host.querySelector<HTMLElement>('[role="menu"]')!
  const buttons = menu.querySelectorAll('button')
  expect([menu.style.left, menu.style.top]).toEqual(['75px', '80px'])
  expect(document.activeElement).toBe(buttons[1])
  for (const [key, index] of [['ArrowUp', 3], ['ArrowDown', 1], ['End', 3], ['Home', 1]] as const) {
    expect(press(key)).toBe(true)
    expect(document.activeElement).toBe(buttons[index])
  }
  buttons[1].click()
  expect(items[1].onSelect).toHaveBeenCalledOnce()
  expect(press('Escape')).toBe(true)
  expect(onClose).toHaveBeenCalledOnce()
})

it('keeps position menu events out of the canvas and dispatches only the chosen action', () => {
  const onClose = vi.fn(), onDelete = vi.fn(), other = vi.fn(), canvasKey = vi.fn()
  act(() => root.render(<div onKeyDown={canvasKey}>
    <PositionContextMenu x={0} y={0} title="工程師" onAddChild={other} onAddSibling={other}
      onDuplicate={other} onEdit={other} onDelete={onDelete} onClose={onClose} />
  </div>))
  const menu = host.querySelector<HTMLElement>('[aria-label="工程師操作選單"]')!
  const buttons = menu.querySelectorAll('button')
  expect(document.activeElement).toBe(buttons[0])
  expect(press('Tab')).toBe(false)
  press('ArrowUp')
  expect(document.activeElement).toBe(buttons[4])
  expect(canvasKey).not.toHaveBeenCalled()
  buttons[4].dispatchEvent(new Event('pointerdown', { bubbles: true }))
  buttons[4].click()
  expect(onDelete).toHaveBeenCalledOnce()
  expect(other).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
  menu.parentElement!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(onClose).toHaveBeenCalledOnce()
})
