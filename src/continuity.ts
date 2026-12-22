type Interruption = 'maintenance' | 'identity'
async function classifyInterruption(response: Response): Promise<Interruption | false> {
  if (response.status !== 503) return false
  const text = await response.text()
  if (text === '系統維護中，請稍後重新整理。\n') return 'maintenance'
  try {
    const data = JSON.parse(text)
    if (data?.code === 'SERVICE_MAINTENANCE' || data?.error === 'EMPLOYEE_REKEY_IN_PROGRESS') return 'maintenance'
    return ['auth_server_not_configured', 'auth_epoch_unavailable', 'principal_directory_unavailable'].includes(data?.code) ? 'identity' : false
  } catch { return false }
}

export async function maintenanceResponse(response: Response) {
  return await classifyInterruption(response) === 'maintenance'
}

export type ScheduledNotice = { key: string; startsAt: string; scope: 'all' | 'writes' }

export async function readStatus(signal: AbortSignal): Promise<{ state: string; retry?: number; schedule?: ScheduledNotice; validUntil?: number }> {
  const response = await fetch('/api/service-status', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal })
  if (response.status === 404) return { state: 'legacy' }
  if (![200,503].includes(response.status)) throw Error('status unavailable')
  const text = await response.text()
  if (response.status === 503 && text === '系統維護中，請稍後重新整理。\n') return { state: 'maintenance', retry: 60 }
  const data = JSON.parse(text)
  const now = Date.now()
  if (data.version !== 1 || typeof data.eventId !== 'string' || !data.eventId.trim() ||
      typeof data.updatedAt !== 'string' || typeof data.expiresAt !== 'string' || !(Date.parse(data.updatedAt) <= now + 2000 && Date.parse(data.updatedAt) < Date.parse(data.expiresAt) && Date.parse(data.expiresAt) > now) ||
      !['all','writes'].includes(data.scope)) throw Error('invalid status')
  if (response.status === 503) {
    if (data.state !== 'maintenance' || data.scope !== 'all' || data.code !== 'SERVICE_MAINTENANCE') throw Error('invalid hold')
    return { state: 'maintenance', retry: Number(response.headers.get('retry-after')) || data.retryAfterSeconds }
  }
  if (data.state === 'ready' && data.scope === 'all') return { state: 'ready', validUntil: Date.parse(data.expiresAt) }
  if (data.state === 'scheduled' && Date.parse(data.startsAt) > now && Date.parse(data.startsAt) < Date.parse(data.expiresAt)) {
    const { eventId, startsAt, scope, updatedAt } = data
    return { state: 'scheduled', schedule: { key: JSON.stringify([eventId, startsAt, scope, updatedAt]), startsAt, scope } }
  }
  if (data.state === 'degraded') return { state: data.scope, retry: data.retryAfterSeconds }
  throw Error('unknown status')
}

let blocked = false
export function writesBlocked() { return blocked }
const listeners = new Set<() => void>()
export function watchWrites(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function blockWrites(value: boolean) {
  if (blocked === value) return
  blocked = value
  for (const listener of listeners) listener()
}

type Listener = (reason: Interruption, retry: number) => void
const holds = new Set<Listener>()
export function watchInterruption(listener: Listener) {
  holds.add(listener)
  return () => { holds.delete(listener) }
}

export function captureInterruption() {
  const recipients = [...holds]
  return async (response: Response, signal?: AbortSignal | null) => {
    if (response.status !== 503 || !recipients.length) return
    const reason = await classifyInterruption(response.clone())
    if (!reason || signal?.aborted) return
    const seconds = Number(response.headers.get('retry-after'))
    const retry = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : reason === 'identity' ? 15 : 60
    for (const listener of recipients) if (holds.has(listener)) listener(reason, retry)
  }
}
