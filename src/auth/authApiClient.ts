import { maintenanceResponse } from '../continuity'

export type AuthMode = {
  authMode: 'jenfu_firebase_bff'
  firebase: { apiKey: string; authDomain: string; projectId: string; appId: string }
  managedLoginEnabled?: boolean
  employeeNumberManagementEnabled?: boolean
  ssoHandoffEnabled?: boolean
  localHostIntegrated?: boolean
  correlationId: string
}

export type LocalPrincipalSandboxMode = {
  authMode: 'local_principal_sandbox'
  localSandboxEnabled: true
  managedLoginEnabled?: false
  employeeNumberManagementEnabled?: false
  ssoHandoffEnabled?: false
  correlationId: string
}

export type AuthModeResponse = AuthMode | LocalPrincipalSandboxMode

export type DevelopmentAuthProfileView = {
  id: 'administrator' | 'governance-manager' | 'method-manager' | 'employee'
  roleCode: string
  roleName: string
  employeeId: string
  employeeName: string
  description: string
}

export type DevelopmentAuthMode = {
  authMode: 'local_development'
  employeeNumberManagementEnabled?: boolean
  profiles: DevelopmentAuthProfileView[]
  session: AuthSessionView | null
  correlationId: string
}

export type AuthSessionView = {
  user: { principalId: string; employeeId: string; email?: string | null }
  session: { expiresAt: string | null; persistence?: 'local-unbounded'; policyVersion?: 'jenfu.local-session-policy.v1' }
  assuranceLevel: 'aal1' | 'aal2'
  developmentProfile?: DevelopmentAuthProfileView
  correlationId: string
}

export class AuthApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, public readonly correlationId?: string) {
    super(code)
  }
}

async function json<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(30000), ...init })
  if (response.status === 503 && await maintenanceResponse(response.clone())) throw new AuthApiError(503, 'SERVICE_MAINTENANCE')
  const body = await response.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      (response.ok && input === '/api/auth/me' && (!body.user?.principalId || !body.session))) throw new AuthApiError(502, 'auth_contract_mismatch')
  if (!response.ok) throw new AuthApiError(response.status, String(body.code ?? 'auth_request_invalid'), typeof body.correlationId === 'string' ? body.correlationId : undefined)
  return body as T
}

export function getAuthMode() {
  return json<AuthModeResponse>('/api/auth/mode')
}

export function getDevelopmentAuthMode() {
  return json<DevelopmentAuthMode>('/api/auth/development/profiles')
}

export function getCurrentSession(signal?: AbortSignal, passive = false) {
  return json<AuthSessionView>('/api/auth/me', {
    ...(signal && { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) }),
    ...(passive && { headers: { 'x-jenfu-session-probe': 'v1' } }),
  })
}

export function exchangeFirebaseToken(idToken: string, managedIdentifier?: string) {
  return json<AuthSessionView>('/api/auth/firebase/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken, ...(managedIdentifier === undefined ? {} : { managedIdentifier }) }),
  })
}

export function loginDevelopmentProfile(profileId: DevelopmentAuthProfileView['id']) {
  return json<AuthSessionView>('/api/auth/development/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileId }),
  })
}

export function logoutCurrentSession() {
  return json<{ status: 'completed'; correlationId: string }>('/api/auth/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
}
