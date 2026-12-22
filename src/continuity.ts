export async function maintenanceResponse(response: Response) {
  if (response.status !== 503) return false
  const text = await response.text()
  if (text === '系統維護中，請稍後重新整理。\n') return true
  try {
    const data = JSON.parse(text)
    return data?.code === 'SERVICE_MAINTENANCE' || data?.error === 'EMPLOYEE_REKEY_IN_PROGRESS'
  } catch { return false }
}

export type ScheduledNotice = { key: string; startsAt: string; scope: 'all' | 'writes' }

export async function readStatus(signal: AbortSignal): Promise<{ state: string; retry?: number; schedule?: ScheduledNotice }> {
  const response = await fetch('/api/service-status', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal })
  if (response.status === 404) return { state: 'legacy' }
  if (![200,503].includes(response.status)) throw Error('status unavailable')
  const text = await response.text()
  if (response.status === 503 && text === '系統維護中，請稍後重新整理。\n') return { state: 'maintenance', retry: 60 }
  const data = JSON.parse(text)
  const now = Date.now()
  if (data.version !== 1 || !data.eventId || !(Date.parse(data.updatedAt) <= now + 2000 && Date.parse(data.updatedAt) < Date.parse(data.expiresAt) && Date.parse(data.expiresAt) > now) ||
      !['all','writes'].includes(data.scope)) throw Error('invalid status')
  if (response.status === 503) {
    if (data.state !== 'maintenance' || data.scope !== 'all' || data.code !== 'SERVICE_MAINTENANCE') throw Error('invalid hold')
    return { state: 'maintenance', retry: Number(response.headers.get('retry-after')) || data.retryAfterSeconds }
  }
  if (data.state === 'ready' && data.scope === 'all') return { state: 'ready' }
  if (data.state === 'scheduled' && Date.parse(data.startsAt) > now && Date.parse(data.startsAt) < Date.parse(data.expiresAt)) {
    const { eventId, startsAt, scope, updatedAt } = data
    return { state: 'scheduled', schedule: { key: JSON.stringify([eventId, startsAt, scope, updatedAt]), startsAt, scope } }
  }
  if (data.state === 'degraded') return { state: data.scope, retry: data.retryAfterSeconds }
  throw Error('unknown status')
}

let blocked = false
export function writesBlocked() { return blocked }
export function blockWrites(value: boolean) { blocked = value }
