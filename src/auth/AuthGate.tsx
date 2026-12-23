import { ssoReturnTo } from './ssoReturnTo'
import { isLinkedPortal, watchAgentStatus } from './platformLogout'
import { fromPlatformLaunch } from './platformLogout'
import { requestPlatformLogout } from './platformLogout'
import { readStatus, blockWrites, watchInterruption, type ScheduledNotice } from '../continuity'
import { invalidateOrgMasterPermissions } from './permissionInvalidation'
import { InlineSpinner } from '../components/InlineSpinner'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AuthApiError, getAuthMode, getCurrentSession, getDevelopmentAuthMode, loginDevelopmentProfile, logoutCurrentSession, type AuthModeResponse, type AuthSessionView, type DevelopmentAuthMode, type DevelopmentAuthProfileView } from './authApiClient'

export interface AuthSessionContextValue {
  session: AuthSessionView
  managedIdentityEnabled: boolean
  employeeNumberManagementEnabled: boolean
  phase: 'active' | 'processing' | 'failed'
  logout: () => Promise<void>
  recoverSession: () => Promise<void>
  recheckSession?: () => void
}

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null)

function ssoLoginReturnTo() {
  return ssoReturnTo(window.location.pathname === '/login'
    ? new URLSearchParams(window.location.search).get('returnTo') ?? '/'
    : window.location.pathname + window.location.search + window.location.hash, window.location.origin)
}

function ssoLoginMessage() {
  const code = new URLSearchParams(window.location.search).get('auth_error')
  if (code === 'sso_transaction_expired') return '登入連結已失效，請重新登入。'
  if (code === 'sso_access_denied') return '登入未完成，或此帳號目前沒有 OrgMaster 的使用權限。可重新登入或改用其他 Google 帳號。'
  if (code === 'sso_dependency_unavailable') return '登入服務暫時無法使用，請稍後重試。'
  return undefined
}

export function useAuthSession() {
  return useContext(AuthSessionContext)
}

type GateState =
  | { kind: 'loading' }
  | { kind: 'authenticated'; session: AuthSessionView; mode: AuthModeResponse | null; employeeNumberManagementEnabled?: boolean }
  | { kind: 'login'; mode: AuthModeResponse; message?: string }
  | { kind: 'development-login'; mode: DevelopmentAuthMode; message?: string }
  | { kind: 'blocked'; code: string; correlationId?: string }
  | { kind: 'unavailable'; correlationId?: string; maintenance?: boolean }
  | { kind: 'logout-processing'; session: AuthSessionView; mode: AuthModeResponse | null; employeeNumberManagementEnabled?: boolean }
  | { kind: 'logout-failed'; session: AuthSessionView; mode: AuthModeResponse | null; employeeNumberManagementEnabled?: boolean }
  | { kind: 'expired' }
  | { kind: 'logout-complete' }

function blockedState(error: unknown): GateState {
  if (!(error instanceof AuthApiError)) return { kind: 'unavailable' }
  if (error.code === 'SERVICE_MAINTENANCE') return { kind: 'unavailable', maintenance: true }
  if (error.code === 'principal_not_active' || error.code === 'principal_ambiguous') return { kind: 'blocked', code: error.code, correlationId: error.correlationId }
  if (error.status === 503 || error.code === 'auth_contract_mismatch') return { kind: 'unavailable', correlationId: error.correlationId }
  return { kind: 'unavailable', correlationId: error.correlationId }
}

function pageAvailable() {
  return !document.hidden && navigator.onLine !== false
}

// A frozen page can resume after the account, service or notice has changed.
// Aborting is advisory. The caller also guards each continuation, including failures.
function watchPage(pause: () => void, resume: () => void) {
  const changed = () => pageAvailable() ? resume() : pause()
  const restored = (event: PageTransitionEvent) => { if (event.persisted) changed() }
  document.addEventListener('visibilitychange', changed)
  window.addEventListener('pagehide', pause)
  window.addEventListener('pageshow', restored)
  window.addEventListener('offline', pause)
  window.addEventListener('online', changed)
  if (!pageAvailable()) pause()
  return () => {
    document.removeEventListener('visibilitychange', changed)
    window.removeEventListener('pagehide', pause)
    window.removeEventListener('pageshow', restored)
    window.removeEventListener('offline', pause)
    window.removeEventListener('online', changed)
  }
}

// A same-origin message is a hint to recheck, never evidence of identity or revocation.
function notifySessionEnded() {
  const channel = sessionChannel()
  try { channel?.postMessage('session-ended') } catch { /* Already signed out. */ }
  finally { channel?.close() }
}

function sessionChannel() {
  try { return new window.BroadcastChannel('orgmaster.session.v1') } catch { return null }
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [busyProfileId, setBusyProfileId] = useState<DevelopmentAuthProfileView['id'] | null>(null)
  useEffect(() => {
    if (isLinkedPortal() && state.kind === 'authenticated') {
      return watchAgentStatus()
    }
  }, [state.kind])
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState<string | ScheduledNotice>('')
  const [dismissed, setDismissed] = useState(dismissedSchedule)
  const [concealed, setConcealed] = useState(false)
  const [needsLogin, setNeedsLogin] = useState(false)
  const checkLogin = useRef<() => void>(() => {})
  const recheckSession = useCallback(() => checkLogin.current(), [])
  const activeSession = state.kind === 'authenticated' ? state.session : null
  const principal = activeSession?.user.principalId
  const employee = activeSession?.user.employeeId
  const assurance = activeSession?.assuranceLevel
  const canHandoff = state.kind === 'authenticated' && state.mode?.ssoHandoffEnabled && !activeSession?.developmentProfile
  const initialExpiry = canHandoff ? activeSession?.session.expiresAt : undefined
  useEffect(() => {
    if (state.kind !== 'unavailable') return
    const timer = setTimeout(() => { if (pageAvailable()) setAttempt(n => n + 1) }, state.maintenance ? 60000 : 15000)
    return () => clearTimeout(timer)
  }, [state])
  useEffect(() => {
    if (!principal) return
    let flight: AbortController | undefined
    let timer: number | undefined, restricted = false, after = 0
    let paused = false, held = false, confirming = false
    let deadline = initialExpiry ? Date.parse(initialExpiry) : Infinity
    let deadlineTimer: number | undefined
    let awaitingLogin = false
    const linked = isLinkedPortal()
    let lastCheck = Date.now()
    const validate = async (signal: AbortSignal) => {
      const session = await getCurrentSession(signal, true)
      if (signal.aborted) return null
      if (session.user.principalId !== principal || session.user.employeeId !== employee ||
          (assurance === 'aal2' && session.assuranceLevel !== 'aal2')) {
        setState({ kind: 'expired' })
        return null
      }
      lastCheck = Date.now()
      return session
    }
    const armExpiry = () => {
      window.clearTimeout(deadlineTimer)
      if (!canHandoff || !Number.isFinite(deadline)) return
      const remaining = deadline - Date.now()
      if (remaining > 2_147_483_647) return
      deadlineTimer = window.setTimeout(() => { if (pageAvailable()) resume() }, Math.max(0, remaining))
    }
    async function check(identity: boolean) {
      if (!pageAvailable() || flight) return
      window.clearTimeout(timer)
      if (identity) {
        setConcealed(true)
        blockWrites(true)
        restricted = true
      }
      if (Date.now() < after) {
        timer = window.setTimeout(() => check(identity), after - Date.now() + 10)
        return
      }
      const controller = new AbortController()
      flight = controller
      confirming = identity
      let seconds = 30
      let startsIn = Infinity
      try {
        const status = await readStatus(AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]))
          .catch(() => ({ state: 'unknown', retry: undefined, schedule: undefined, validUntil: undefined }))
        if (controller.signal.aborted) return
        // A visible tab may never regain focus when another device signs out.
        // Piggyback on the normal check, without touching the permission tree on success.
        if (linked && !restricted && !identity && !['maintenance','all'].includes(status.state)
            && Date.now() - lastCheck >= 60000) {
          try {
            if (!await validate(controller.signal)) return
          } catch (error) {
            if (controller.signal.aborted) return
            restricted = true
            setConcealed(true)
            blockWrites(true)
            throw error
          }
        }
        if (status.state === 'unknown' && !identity && !restricted) throw Error('status unavailable')
        // An older revision may not implement the status route. Once the
        // service has stopped writes, neither a 404 nor the clock lifts it.
        if (held && ['unknown', 'legacy', 'scheduled'].includes(status.state)) {
          setNotice('尚未確認服務恢復，請保留輸入。')
          seconds = 15 + Math.random() * 5
          return
        }
        const pause = status.state === 'writes'
        if (pause || ['maintenance', 'all'].includes(status.state)) held = true
        if (['maintenance', 'all'].includes(status.state) || (pause && (!restricted || paused) && !identity)) {
          paused = pause
          restricted = true
          blockWrites(true)
          setConcealed(status.state !== 'writes')
          setNotice(status.state === 'writes' ? '暫停儲存，請保留輸入。' : 'OrgMaster 維護中，請保留此頁。')
          seconds = Number.isSafeInteger(status.retry) && Number(status.retry) > 0 ? Number(status.retry) : 60
          return
        }
        if (restricted || identity) {
          if (held) paused = false // Keep the editor concealed until identity succeeds again.
          setConcealed(true)
          blockWrites(true)
          restricted = true
          setNotice('正在確認目前身分…')
          const session = await validate(controller.signal)
          if (!session) return
          if (status.state === 'ready' && !(Number(status.validUntil) > Date.now())) {
            setNotice('服務確認已逾時，請保留輸入。')
            seconds = 15
            return
          }
          awaitingLogin = false
          setNeedsLogin(false)
          deadline = canHandoff && session.session.expiresAt ? Date.parse(session.session.expiresAt) : Infinity
          if (deadline > Date.now()) armExpiry()
          invalidateOrgMasterPermissions('permissions-changed')
          if (status.state === 'unknown') {
            setNotice('暫時無法確認服務狀態，請保留輸入。')
            restricted = paused
            blockWrites(paused)
            setConcealed(false)
            return
          }
          if (status.state === 'ready') held = false
          paused = pause
          restricted = pause
          blockWrites(pause)
          setConcealed(false)
        }
        if (pause) { setNotice('暫停儲存，請保留輸入。'); return }
        setNotice(status.schedule ?? '')
        if (status.schedule) startsIn = Math.max(1000, Date.parse(status.schedule.startsAt) - Date.now())
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof AuthApiError && error.code === 'SERVICE_MAINTENANCE') {
          held = restricted = true
          paused = false
          setNotice('OrgMaster 維護中，請保留此頁。')
          seconds = 60
          return
        }
        // An absent cookie can mean expiry or logout. Require a user gesture and never
        // redirect this tab away from an unsaved editor on an ambiguous 401.
        if (canHandoff && Date.now() >= deadline && error instanceof AuthApiError &&
            error.status === 401 && error.code === 'auth_session_invalid') {
          awaitingLogin = true
          setNeedsLogin(true)
          setNotice('')
          return
        }
        if (error instanceof AuthApiError && [401,403].includes(error.status)) {
          setState({ kind: 'expired' })
          return
        }
        setNotice(restricted ? '目前無法確認身分，請保留此頁，稍後會再試。' : '暫時無法確認服務狀態。')
        seconds = 15 + Math.random() * 5
      } finally {
        if (!controller.signal.aborted) {
          flight = undefined
          confirming = false
          // Only a known service restriction imposes a lower bound on a new foreground probe.
          after = held ? Date.now() + seconds * 1000 : 0
          if (!awaitingLogin) timer = window.setTimeout(() => check(false), Math.min(startsIn, seconds * 1000) + 10)
        }
      }
    }
    const cancel = () => {
      window.clearTimeout(timer)
      flight?.abort()
      flight = undefined
      confirming = false
    }
    const suspend = () => {
      cancel()
      restricted = true
      blockWrites(true)
      setConcealed(true)
      if (navigator.onLine === false) setNotice('目前離線，請保留此頁。連線恢復後會重新確認身分。')
    }
    const resume = () => {
      if (confirming) return
      cancel()
      setNotice(held && Date.now() < after ? '尚未確認服務恢復，請保留輸入。' : '正在確認目前身分…')
      void check(true)
    }
    const assets = (event: Event) => {
      event.preventDefault()
      setNotice('版本已更新，請先保留未存變更，再從帳號選單檢查更新。')
    }
    timer = window.setTimeout(() => check(false), 1000)
    armExpiry()
    checkLogin.current = resume
    const unwatch = watchPage(suspend, resume)
    const channel = sessionChannel()
    if (channel) channel.onmessage = event => {
      if (event.data !== 'session-ended') return
      suspend()
      if (pageAvailable()) resume()
    }
    const stopInterruption = watchInterruption((reason, retry) => {
      cancel()
      held ||= reason === 'maintenance'
      restricted = true
      paused = false
      blockWrites(true)
      setConcealed(true)
      setNotice(reason === 'identity' ? '目前無法確認身分，請保留此頁，稍後會再試。' : 'OrgMaster 維護中，請保留此頁。')
      after = Math.max(after, Date.now() + retry * 1000)
      timer = window.setTimeout(() => check(false), after - Date.now() + 10)
    })
    window.addEventListener('vite:preloadError', assets)
    return () => {
      unwatch()
      channel?.close()
      stopInterruption()
      window.clearTimeout(deadlineTimer)
      checkLogin.current = () => {}
      cancel()
      blockWrites(false)
      window.removeEventListener('vite:preloadError', assets)
    }
  }, [principal, employee, assurance, initialExpiry, canHandoff])
  const recoveryFlight = useRef<Promise<void> | null>(null)
  const recoveryRequest = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    if (state.kind !== 'logout-failed') return
    const cancel = () => {
      recoveryRequest.current?.abort()
      recoveryRequest.current = null
      recoveryFlight.current = null
    }
    const unwatch = watchPage(cancel, () => { void recoverFailedSession(state) })
    return () => { cancel(); unwatch() }
  }, [state])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const discovering = state.kind === 'loading' || state.kind === 'unavailable'
  useEffect(() => {
    if (!discovering) return
    const controller = new AbortController()
    let active = true
    const pause = () => {
      active = false
      controller.abort()
      if (navigator.onLine === false) setState({ kind: 'unavailable' })
    }
    const unwatch = watchPage(pause, () => {
      if (!active) setAttempt(n => n + 1)
    })
    queueMicrotask(async () => {
      if (!active) return
      const discovery = import.meta.env.DEV ? null : getAuthMode()
      const optionalMode = discovery?.catch(() => null)
      try {
        const session = await getCurrentSession(controller.signal, attempt > 0)
        if (!active) return
        if (import.meta.env.DEV && session.developmentProfile) {
          const developmentMode = await getDevelopmentAuthMode().catch(() => null)
          if (active) setState({ kind: 'authenticated', session, mode: null, employeeNumberManagementEnabled: developmentMode?.employeeNumberManagementEnabled === true })
          return
        }
        const mode = await (optionalMode ?? getAuthMode().catch(() => null))
        if (active) setState({ kind: 'authenticated', session, mode, employeeNumberManagementEnabled: mode?.employeeNumberManagementEnabled === true })
      } catch (error) {
        if (!active) return
        if (error instanceof AuthApiError && error.status === 401) {
          if (error.code === 'auth_session_invalid' && new URLSearchParams(window.location.search).get('auth_error') === 'sso_access_denied') {
            notifySessionEnded()
          }
          if (import.meta.env.DEV) {
            try {
              // The server exposes this only in pure local role mode. An
              // existing real SSO session never reaches this fallback.
              const developmentMode = await getDevelopmentAuthMode()
              if (!active) return
              if (developmentMode) {
                setState(developmentMode.session
                  ? { kind: 'authenticated', session: developmentMode.session, mode: null, employeeNumberManagementEnabled: developmentMode.employeeNumberManagementEnabled === true }
                  : { kind: 'development-login', mode: developmentMode })
                return
              }
            } catch {
              // SSO and production runtimes do not expose development profiles.
            }
          }
          try {
            const mode = await (discovery ?? getAuthMode())
            if (active && mode.ssoHandoffEnabled && error.code !== 'auth_epoch_stale' && fromPlatformLaunch()) {
              window.location.assign('/api/auth/jenfu-sso/start?returnTo=' + encodeURIComponent(ssoLoginReturnTo()))
              return
            }
            if (active) setState({ kind: 'login', mode, message: ssoLoginMessage() ?? (error.code === 'auth_epoch_stale' ? '登入已失效，請重新登入。' : undefined) })
          } catch (modeError) {
            if (active) setState(blockedState(modeError))
          }
          return
        }
        setState(blockedState(error))
      }
    })
    return () => { unwatch(); active = false; controller.abort() }
  }, [attempt, discovering])

  async function submitDevelopmentLogin(profileId: DevelopmentAuthProfileView['id']) {
    if (state.kind !== 'development-login' || busy) return
    const employeeNumberManagementEnabled = state.mode.employeeNumberManagementEnabled === true
    setBusy(true)
    setBusyProfileId(profileId)
    try {
      const session = await loginDevelopmentProfile(profileId)
      setState({ kind: 'authenticated', session, mode: null, employeeNumberManagementEnabled })
    } catch {
      setState({ kind: 'development-login', mode: state.mode, message: '無法建立地端工作階段，請再試一次。' })
    } finally {
      setBusy(false)
      setBusyProfileId(null)
    }
  }

  function recoverFailedSession(previous: Extract<GateState, { session: AuthSessionView }>): Promise<void> {
    if (recoveryFlight.current) return recoveryFlight.current
    if (!mounted.current || !pageAvailable()) return Promise.resolve()
    const request = new AbortController()
    recoveryRequest.current = request
    const current = () => mounted.current && !request.signal.aborted
    const flight = (async () => {
      try {
        const session = await getCurrentSession(request.signal, true)
        if (!current()) return
        if (session.user.principalId !== previous.session.user.principalId) { setState({ kind: 'expired' }); return }
        setState({ kind: 'authenticated', session, mode: previous.mode, employeeNumberManagementEnabled: previous.employeeNumberManagementEnabled })
      } catch (error) {
        if (!current()) return
        if (error instanceof AuthApiError && error.status === 401) {
          try {
            if (previous.session.developmentProfile) {
              const mode = await getDevelopmentAuthMode()
              if (current()) setState({ kind: 'development-login', mode, message: '登入已失效，請重新登入。' })
            } else {
              const mode = await getAuthMode()
              if (current()) setState({ kind: 'login', mode, message: '登入已失效，請重新登入。' })
            }
          } catch (modeError) { if (current()) setState(blockedState(modeError)) }
        } else setState({ kind: 'logout-failed', session: previous.session, mode: previous.mode, employeeNumberManagementEnabled: previous.employeeNumberManagementEnabled })
      }
    })()
    recoveryFlight.current = flight
    void flight.finally(() => { if (recoveryFlight.current === flight) recoveryFlight.current = null })
    return flight
  }

  async function recoverSession() {
    if (state.kind === 'logout-failed') await recoverFailedSession(state)
  }

  async function logout() {
    if (recoveryFlight.current) return
    if (state.kind !== 'authenticated' && state.kind !== 'logout-failed') return
    if (!state.session.developmentProfile && requestPlatformLogout()) return
    const previous = state
    setState({ kind: 'logout-processing', session: previous.session, mode: previous.mode, employeeNumberManagementEnabled: previous.employeeNumberManagementEnabled })
    try {
      await logoutCurrentSession()
      notifySessionEnded()
      if (previous.session.developmentProfile) {
        try {
          setState({ kind: 'development-login', mode: await getDevelopmentAuthMode() })
        } catch {
          setState({ kind: 'logout-complete' })
        }
      } else setState({ kind: 'logout-complete' })
    } catch {
      setState({ kind: 'logout-failed', session: previous.session, mode: previous.mode, employeeNumberManagementEnabled: previous.employeeNumberManagementEnabled })
      await recoverFailedSession(previous)
    }
  }

  if (state.kind === 'authenticated' || state.kind === 'logout-processing' || state.kind === 'logout-failed') {
    return <AuthSessionContext.Provider value={{
      session: state.session,
      managedIdentityEnabled: Boolean(state.session.developmentProfile || state.mode?.managedLoginEnabled),
      employeeNumberManagementEnabled: state.employeeNumberManagementEnabled === true || state.mode?.employeeNumberManagementEnabled === true,
      phase: state.kind === 'logout-processing' ? 'processing' : state.kind === 'logout-failed' ? 'failed' : 'active',
      logout,
      recoverSession,
      recheckSession,
    }}>
      {needsLogin && concealed && <main className="auth-gate">
        <h1>登入已失效</h1>
        <p>請保留此頁，在新分頁用原帳號登入，完成後回到此頁確認。</p>
        <a href="/api/auth/jenfu-sso/start?returnTo=%2F" target="_blank" rel="noopener noreferrer">在新分頁登入 OrgMaster</a>
        <button type="button" onClick={() => checkLogin.current()}>確認已登入</button>
      </main>}
      {typeof notice === 'string' ? notice && <div role="status" className="orgmaster-permission-feedback">{notice}</div> :
        notice.key !== dismissed && <div role="status" className="orgmaster-permission-feedback">
          OrgMaster 預計於 {new Date(notice.startsAt).toLocaleString()} {notice.scope === 'writes' ? '暫停儲存' : '暫停服務'}，請先儲存目前工作。
          <button type="button" aria-label="關閉維護預告" title="關閉維護預告" onClick={() => { rememberDismissal(notice.key); setDismissed(notice.key); }}>×</button>
        </div>}
      <div hidden={concealed} inert={concealed} style={{ display: concealed ? 'none' : 'contents' }}>{children}</div>
    </AuthSessionContext.Provider>
  }

  if (state.kind === 'loading') return <main className="auth-gate" aria-busy="true"><p><InlineSpinner />正在確認登入狀態…</p></main>
  if (state.kind === 'expired') return <main className="auth-gate"><h1>登入已失效或帳號已變更</h1><button type="button" onClick={() => window.location.reload()}>返回登入</button></main>
  if (state.kind === 'logout-complete') return <main className="auth-gate"><h1>已安全登出</h1><p>重新整理頁面即可再次登入。</p><button type="button" onClick={() => window.location.reload()}>返回登入</button></main>
  if (state.kind === 'blocked') return <main className="auth-gate"><h1>目前無法進入 OrgMaster</h1><p>{state.code === 'principal_ambiguous' ? '帳號對應存在衝突，請聯絡管理員處理。' : '帳號尚未連結有效員工，請聯絡管理員。'}</p>{state.correlationId && <small>追蹤碼：{state.correlationId}</small>}</main>
  if (state.kind === 'unavailable') return <main className="auth-gate"><h1>{state.maintenance ? 'OrgMaster 維護中' : '登入服務暫時無法使用'}</h1><p>系統採安全關閉，尚未載入任何組織資料。請稍後再試。</p>{state.correlationId && <small>追蹤碼：{state.correlationId}</small>}</main>
  if (state.kind === 'development-login') return <main className="auth-gate">
    <section className="auth-login auth-login--development" aria-labelledby="development-login-title">
      <div><p className="auth-login__eyebrow">地端開發環境</p><h1 id="development-login-title">選擇測試角色</h1></div>
      {state.message && <p className="auth-login__error" role="alert">{state.message}</p>}
      <div className="auth-development-profiles">
        {state.mode.profiles.map((profile) => <button
          key={profile.id}
          type="button"
          className="auth-development-profile"
          disabled={busy}
          onClick={() => { void submitDevelopmentLogin(profile.id) }}
        >
          <strong>{busyProfileId === profile.id ? <><InlineSpinner />登入中…</> : profile.roleName}</strong>
          <span>{profile.employeeName}</span>
          <small>{profile.description}</small>
        </button>)}
      </div>
    </section>
  </main>
  if (state.mode.authMode === 'local_principal_sandbox' && state.mode.localSandboxEnabled) return <main className="auth-gate">
    <section className="auth-login auth-login--managed" aria-labelledby="local-sandbox-login-title">
      <div><p className="auth-login__eyebrow">隔離地端測試環境</p><h1 id="local-sandbox-login-title">使用本機測試身分登入</h1><p>登入會沿用 OrgMaster 原生權限與工作階段檢查。</p></div>
      {state.message && <p className="auth-login__error" role="alert">{state.message}</p>}
      <button type="button" disabled={busy} onClick={() => { setBusy(true); window.location.assign(`/api/auth/local-sandbox/start?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`) }}>{busy ? <><InlineSpinner />準備登入…</> : '使用本機測試身分登入'}</button>
    </section>
  </main>
  if (state.mode.ssoHandoffEnabled) return <main className="auth-gate">
    <section className="auth-login auth-login--managed" aria-labelledby="sso-login-title">
      <div><p className="auth-login__eyebrow">OrgMaster</p><h1 id="sso-login-title">登入 OrgMaster</h1><p>{state.mode.localHostIntegrated ? '透過 Platform 選擇 Google 或中央測試身分，登入後返回此頁。' : '使用公司 Google 帳號登入後，回到原本的頁面。'}</p></div>
      {state.message && <p className="auth-login__error" role="alert">{state.message}</p>}
      <button type="button" disabled={busy} onClick={() => { setBusy(true); window.location.assign(`/api/auth/jenfu-sso/start?returnTo=${encodeURIComponent(ssoLoginReturnTo())}`) }}>{busy ? <><InlineSpinner />準備登入…</> : state.mode.localHostIntegrated ? '由 Platform 登入' : '使用 Google 登入'}</button>
      {ssoLoginMessage() && <a href={`/api/auth/jenfu-sso/start?reauth=1&returnTo=${encodeURIComponent(ssoLoginReturnTo())}`}>改用其他 Google 帳號</a>}
    </section>
  </main>
  return <main className="auth-gate"><h1>登入服務暫時無法使用</h1><p>Platform 單一登入尚未啟用，請稍後再試。</p></main>
}

const dismissalKey = "jenfu.org.dismissedSchedule.v1";
function dismissedSchedule() {
  try { return window.localStorage.getItem(dismissalKey) ?? ""; }
  catch { return ""; }
}
function rememberDismissal(key: string) {
  try { window.localStorage.setItem(dismissalKey, key); }
  catch { /* Storage is optional. Keep the page-local dismissal. */ }
}
