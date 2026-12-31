/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { ProcessModuleAdapter } from './ProcessModuleAdapter'

describe('ProcessModuleAdapter', () => {
  it('prefers the explicit list and keeps a focus target when a selected detail is closed', async () => {
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(
      <ProcessModuleAdapter visibility="hidden" list="清單" detail="明細" detailVisible={false} listWidthPx={320}>
        備用內容
      </ProcessModuleAdapter>,
    ))
    const panel = host.querySelector('[data-module="processes"]')!
    expect(panel.getAttribute('data-detail-state')).toBe('closed')
    expect(panel.getAttribute('data-list-width-mode')).toBe('preferred')
    expect(panel.querySelector('[data-workspace-slot="list"]')?.textContent).toBe('清單')
    expect(panel.querySelector('[data-workspace-slot="detail"] [data-workspace-focus-fallback]')).not.toBeNull()
    expect(panel.textContent).not.toContain('明細')
    await act(async () => root.unmount())
  })

  it('passes lifecycle visibility without creating another domain owner', async () => {
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => { root.render(<ProcessModuleAdapter visibility="active"><div>流程圖</div></ProcessModuleAdapter>) })
    expect(host.querySelector('[data-visibility="active"]')?.textContent).toContain('流程圖')
    root.unmount()
  })
})
