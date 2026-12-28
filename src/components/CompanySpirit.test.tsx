/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { CompanySpirit } from './CompanySpirit'
import { GlobalOverlayHost, WorkspaceOverlayProvider } from './workspace/WorkspaceOverlayHosts'

it('opens the company spirit details and closes them', () => {
  const proto = HTMLDialogElement.prototype
  const show = Object.getOwnPropertyDescriptor(proto, 'showModal')
  const close = Object.getOwnPropertyDescriptor(proto, 'close')
  Object.defineProperty(proto, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', '') } })
  Object.defineProperty(proto, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')) } })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    act(() => root.render(<WorkspaceOverlayProvider><GlobalOverlayHost /><CompanySpirit companyName="測試公司" /></WorkspaceOverlayProvider>))
    act(() => host.querySelector('button')!.click())
    expect(document.querySelector('dialog')?.textContent).toContain('主管對同仁的三項承諾')
    act(() => document.querySelector<HTMLButtonElement>('dialog button')!.click())
    expect(document.querySelector('dialog')).toBeNull()
  } finally {
    act(() => root.unmount())
    host.remove()
    if (show) Object.defineProperty(proto, 'showModal', show); else Reflect.deleteProperty(proto, 'showModal')
    if (close) Object.defineProperty(proto, 'close', close); else Reflect.deleteProperty(proto, 'close')
  }
})
