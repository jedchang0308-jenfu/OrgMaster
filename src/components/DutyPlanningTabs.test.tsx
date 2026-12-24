/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { DutyPlanningTabs } from './DutyPlanningTabs'

it('exposes only map and audit, treating the old configuration tab as map', () => {
  const host = document.createElement('div'), root = createRoot(host), navigate = vi.fn()
  act(() => root.render(<DutyPlanningTabs view="configuration" onNavigate={navigate} />))
  const buttons = [...host.querySelectorAll('nav button')]
  expect(buttons.map(button => button.textContent)).toEqual(['關係圖', '責任盤點'])
  expect(buttons[0].getAttribute('aria-current')).toBe('page')
  act(() => buttons[1].click())
  expect(navigate).toHaveBeenCalledWith('audit')
  for (const view of ['map', 'audit'] as const) {
    act(() => root.render(<DutyPlanningTabs view={view} onNavigate={navigate} />))
    expect(host.querySelector('.duty-workspace-slogan')?.textContent).toBe('做好自己的工作，幫助別人把工作做得更好，讓下一次比這一次更好。')
  }
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="收合標語"]')!.click())
  expect(host.querySelector('.duty-workspace-slogan')).toBeNull()
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="展開標語"]')!.click())
  expect(host.querySelector('.duty-workspace-slogan')).toBeTruthy()
  act(() => root.unmount())
})
