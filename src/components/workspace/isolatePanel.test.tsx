/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { isolatePanel } from './isolatePanel'

it('retains focus and the current event callback, but observes revocation, data and selection', () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const renders = vi.fn()
  const View = isolatePanel(({ selection, employees, onEdit }: {
    selection: { kind: string; id: string }; employees: string[]; onEdit?: () => void
  }) => {
    renders()
    return <button disabled={!onEdit} onClick={onEdit}>{selection.id + employees[0]}</button>
  }, p => p.selection.id)
  const show = (id: string, label: string, onEdit?: () => void) => act(() => {
    root.render(<View selection={{ kind: 'employees', id }} employees={[label]} onEdit={onEdit} />)
  })
  try {
    const first = vi.fn(), next = vi.fn()
    show('1', 'A', first)
    const button = host.querySelector('button')!
    button.focus()
    show('1', 'A', next)
    expect(document.activeElement).toBe(button)
    expect(renders).toHaveBeenCalledTimes(1)
    button.click()
    expect(first).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledOnce()
    show('1', 'B')
    expect(button.disabled).toBe(true)
    button.click()
    expect(next).toHaveBeenCalledOnce()
    show('2', 'C', first)
    expect(button.textContent).toBe('2C')
    button.click()
    expect(first).toHaveBeenCalledOnce()
  } finally {
    act(() => root.unmount())
    host.remove()
  }
})
