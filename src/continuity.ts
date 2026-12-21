export async function maintenanceResponse(response: Response) {
  if (response.status !== 503) return false
  const text = await response.text()
  if (text === '系統維護中，請稍後重新整理。\n') return true
  try {
    const data = JSON.parse(text)
    return data?.code === 'SERVICE_MAINTENANCE' || data?.error === 'EMPLOYEE_REKEY_IN_PROGRESS'
  } catch { return false }
}

export async function readStatus(signal: AbortSignal): Promise<{ state: string; retry?: number; startsAt?: string }> {
  const response = await fetch('/api/service-status', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal })
  if (response.status === 404) return { state: 'legacy' }
  if (response.status === 503 && await maintenanceResponse(response.clone())) {
    return { state: 'maintenance', retry: Number(response.headers.get('retry-after')) || 60 }
  }
  if (response.status !== 200) throw Error('status unavailable')
  const data = await response.json()
  const now = Date.now()
  if (data.version !== 1 || !data.eventId || !(Date.parse(data.updatedAt) <= now && Date.parse(data.expiresAt) > now) ||
      !['all','writes'].includes(data.scope)) throw Error('invalid status')
  if (data.state === 'ready' && data.scope === 'all') return { state: 'ready' }
  if (data.state === 'scheduled' && Number.isFinite(Date.parse(data.startsAt))) return { state: 'scheduled', startsAt: data.startsAt }
  if (data.state === 'degraded') return { state: data.scope, retry: data.retryAfterSeconds }
  throw Error('unknown status')
}

let blocked = false
export function writesBlocked() { return blocked }
export function blockWrites(value: boolean) { blocked = value }
