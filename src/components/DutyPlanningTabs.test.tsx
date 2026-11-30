/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { DutyPlanningTabs } from './DutyPlanningTabs'

it('exposes only map and audit, treating the old configuration tab as map', () => {
  const host = document.createElement('div'), root = createRoot(host), navigate = vi.fn()
  act(() => root.render(<DutyPlanningTabs view="configuration" onNavigate={navigate} />))
  const buttons = [...host.querySelectorAll('button')]
  expect(buttons.map(button => button.textContent)).toEqual(['關係圖', '責任盤點'])
  expect(buttons[0].getAttribute('aria-current')).toBe('page')
  act(() => buttons[1].click())
  expect(navigate).toHaveBeenCalledWith('audit')
  act(() => root.unmount())
})
