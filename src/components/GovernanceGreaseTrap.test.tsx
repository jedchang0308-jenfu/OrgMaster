/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, it, expect, vi } from 'vitest'
import { GovernanceGreaseTrap } from './GovernanceGreaseTrap'
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const row = {
  principalId: 'principal-one',
  employeeId: 'employee-one',
  displayName: '員工甲',
  identityActive: true,
  eligible: false,
  status: 'unassigned',
  revision: '0',
  validFrom: null,
  validUntil: null,
}
const snapshot = (value = row) => ({
  contractVersion: 'orgmaster.grease-trap-qualifications.v1',
  users: [value],
})
let root: ReturnType<typeof createRoot> | undefined, host: HTMLElement
async function render(canManage = true) {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.open = true } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <GovernanceGreaseTrap canManage={canManage} principalId="admin-one" />,
    ),
  )
}
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find(
    (value) => value.textContent === label,
  )
  expect(button).toBeDefined()
  await act(async () => button!.click())
}
async function reason() {
  const input = host.querySelector('form input[maxlength="240"]')!
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!.call(input, '明示任用')
  await act(async () =>
    input.dispatchEvent(new Event('input', { bubbles: true })),
  )
}
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  host?.remove()
  vi.unstubAllGlobals()
})
it('shows explicit no-access state and hides management from read-only users', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(snapshot()))
  vi.stubGlobal('fetch', fetch)
  await render(false)
  expect(host.textContent).toContain('尚無指派員工')
  expect(host.textContent).not.toContain(row.displayName)
  expect(host.querySelector('button')).toBeNull()
  expect(fetch.mock.calls[0][0]).toBe(
    '/api/orgmaster/grease-trap-qualifications/v1',
  )
})
it('publishes a single qualification through the exact CAS endpoint and refreshes displayed state', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(snapshot()))
    .mockResolvedValueOnce(
      Response.json(
        snapshot({ ...row, status: 'active', eligible: true, revision: '1' }),
      ),
    )
  vi.stubGlobal('fetch', fetch)
  await render()
  await click('＋ 新增')
  await click('員工甲 · principal-one')
  expect(host.querySelector('form')!.textContent).toContain('永久刪除案件')
  await reason()
  await act(async () =>
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  )
  expect(fetch).toHaveBeenCalledTimes(2)
  const body = JSON.parse(fetch.mock.calls[1][1].body)
  expect(body).toMatchObject({
    principalId: row.principalId,
    employeeId: row.employeeId,
    expectedRevision: '0',
    status: 'active',
    reason: '明示任用',
  })
  expect(body.actor).toBeUndefined()
  expect(host.querySelector('tbody')!.textContent).toContain('有效')
  expect(host.textContent).toContain('已發布目前資格')
})
it('keeps uncertain command immutable and reads back before an explicit replay', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(snapshot()))
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(Response.json(snapshot()))
    .mockResolvedValueOnce(
      Response.json(
        snapshot({ ...row, status: 'active', eligible: true, revision: '1' }),
      ),
    )
  vi.stubGlobal('fetch', fetch)
  await render()
  await click('＋ 新增')
  await click('員工甲 · principal-one')
  await reason()
  await act(async () =>
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  )
  const sent = JSON.parse(fetch.mock.calls[1][1].body)
  await click('查詢並重送原操作')
  expect(fetch.mock.calls[2][1].method).toBeUndefined()
  expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual(sent)
})
it('edits an assigned identity directly and revokes its grant immediately', async () => {
  const current = { ...row, status: 'active', eligible: true, revision: '4' }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(snapshot(current)))
    .mockResolvedValueOnce(Response.json(snapshot({ ...current, status: 'retired', eligible: false, revision: '5' })))
  vi.stubGlobal('fetch', fetch)
  await render()
  await click(row.displayName)
  expect(host.querySelector('form input[type="datetime-local"]')).not.toBeNull()
  expect(host.querySelector('button[type="submit"]')?.textContent).toBe('更新期限並發布')
  await reason()
  await click('撤銷並發布')
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ principalId: row.principalId, expectedRevision: '4', status: 'retired' })
  expect(host.querySelector('tbody')?.textContent).toContain('尚無指派員工')
})
