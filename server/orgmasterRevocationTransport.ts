import { PLATFORM_PRINCIPAL_LIFECYCLE_ORIGIN, defaultIdTokenProvider } from './orgmasterPrincipalLifecycleClient'
import {localAdministrationOrigins,type OrgmasterLocalAdministrationRuntime} from './orgmasterLocalAdministrationRuntime'
import { assertOrgmasterStagingLifecycleTarget } from './orgmasterStagingLifecycleTarget'

export type RevocationTransportDependencies = {
  environment?: NodeJS.ProcessEnv
  tokenProvider?: (audience: string) => Promise<string>
  fetch?: typeof fetch
  local?: boolean
  localRuntime?: OrgmasterLocalAdministrationRuntime
}

/** Two eight-second relay attempts need at least two seconds of outer overhead. */
export function orgmasterRevocationRequestTimeout(environment: NodeJS.ProcessEnv, origin: string) {
  const configured = environment.ORGMASTER_LOCAL_REVOCATION_TIMEOUT_MS
  if (configured === undefined) return 5_000
  const url = new URL(origin)
  if (environment.NODE_ENV !== 'development' || environment.JENFU_LOCAL_HOST_MODE !== 'integrated'
    || !environment.JENFU_LOCAL_HOST_RELAY_FILE || environment.K_SERVICE || environment.K_REVISION
    || url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.origin !== origin
    || !/^[0-9]{5}$/u.test(configured) || Number(configured) < 18_000 || Number(configured) > 20_000) {
    throw new Error('ORGMASTER_LOCAL_REVOCATION_TIMEOUT_FORBIDDEN')
  }
  return Number(configured)
}

export function createOrgmasterRevocationTransport<Command, Receipt>(options: {
  path: string
  invalidReceipt: string
  unavailable: string
  conflict: string
  parseReceipt: (value: unknown, command: Command) => Receipt
}, dependencies: RevocationTransportDependencies) {
  const { path, invalidReceipt, unavailable, conflict, parseReceipt } = options
  const environment = dependencies.environment ?? process.env
  const staging = environment.ORGMASTER_DEPLOYMENT_ENV === 'staging'
    ? assertOrgmasterStagingLifecycleTarget(environment) : undefined
  if (staging && (dependencies.local || dependencies.localRuntime)) throw new Error(unavailable)
  const localHost = !staging && environment.JENFU_LOCAL_HOST_MODE === 'integrated' && Boolean(environment.JENFU_LOCAL_HOST_RELAY_FILE)
  if ((dependencies.local || dependencies.localRuntime) && !dependencies.tokenProvider) throw new Error(unavailable)
  const origin = staging ? staging.platform : localHost ? environment.ORGMASTER_JENFU_SSO_BROKER_ORIGIN!
    : dependencies.localRuntime ? localAdministrationOrigins(dependencies.localRuntime).platform
    : dependencies.local ? 'http://localhost:1000' : PLATFORM_PRINCIPAL_LIFECYCLE_ORIGIN
  const tokenProvider = dependencies.tokenProvider ?? defaultIdTokenProvider
  const fetchImpl = dependencies.fetch ?? fetch
  const timeoutMs = orgmasterRevocationRequestTimeout(environment, origin)

  async function post(endpoint: string, body?: string) {
    const signal = AbortSignal.timeout(timeoutMs)
    const token = localHost ? relayToken({
      sourceApp: 'orgmaster', sourceOrigin: environment.ORGMASTER_PUBLIC_BASE_URL!,
      targetOrigin: origin, path: endpoint,
    }, environment) : await new Promise<string>((resolve, reject) => {
      const onAbort = () => reject(new Error(unavailable))
      signal.addEventListener('abort', onAbort, { once: true })
      void Promise.resolve().then(() => tokenProvider(origin)).then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', onAbort))
    })
    if (!/^[A-Za-z0-9._~-]+$/u.test(token)) throw new Error(unavailable)
    return fetchImpl(origin + endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json',
        ...(localHost ? { 'X-Jenfu-Local-Relay': 'jenfu.local-host-relay.v1' } : {}) },
      body,
      redirect: 'error',
      signal,
    })
  }

  async function readBoundedJson(response: Response) {
    if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json'
      || !response.body) throw new Error(invalidReceipt)
    const chunks: Uint8Array[] = []
    let length = 0
    const reader = response.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        length += value.byteLength
        if (length > 4096) {
          void reader.cancel().catch(() => undefined)
          throw new Error(invalidReceipt)
        }
        chunks.push(value)
      }
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as unknown
    } catch {
      throw new Error(invalidReceipt)
    } finally {
      reader.releaseLock()
    }
  }

  async function request(command: Command, readback: boolean) {
    const response = await post(path + (readback ? '/readback' : ''), JSON.stringify(command))
    if (response.status !== 200) {
      void response.body?.cancel().catch(() => undefined)
      if (readback && response.status === 404) return null
      throw new Error(response.status === 409 ? conflict : unavailable)
    }
    return parseReceipt(await readBoundedJson(response), command)
  }

  return {
    post,
    readBoundedJson,
    readback(command: Command) { return request(command, true) },
    async dispatch(command: Command) {
      // Keep one frozen command throughout recovery from an unknown response.
      const prior = await request(command, true)
      if (prior) return prior
      try {
        const receipt = await request(command, false)
        if (!receipt) throw new Error(invalidReceipt)
        return receipt
      } catch (error) {
        const committed = await request(command, true)
        if (committed) return committed
        throw error
      }
    },
  }
}
import { relayToken } from '../contracts/local-host-handoff/v1/relay.mjs'
