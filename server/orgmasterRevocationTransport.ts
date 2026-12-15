import { setTimeout as delay } from 'node:timers/promises'
import { PLATFORM_PRINCIPAL_LIFECYCLE_ORIGIN, defaultIdTokenProvider } from './orgmasterPrincipalLifecycleClient'
import {localAdministrationOrigins,type OrgmasterLocalAdministrationRuntime} from './orgmasterLocalAdministrationRuntime'
import { signLocalAiRequest } from '../contracts/ai-app/v1/local-workload.mjs'
import { localAiWorkloadOrigin as localAiRevocationOrigin } from './orgmasterLocalAiWorkload'
export { localAiWorkloadOrigin as localAiRevocationOrigin } from './orgmasterLocalAiWorkload'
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
  if (configured === undefined) {
    if (environment.ORGMASTER_DEPLOYMENT_ENV === 'staging') {
      const target = assertOrgmasterStagingLifecycleTarget(environment)
      if (origin !== target.platform) throw new Error('ORGMASTER_STAGING_REVOCATION_TIMEOUT_FORBIDDEN')
      // The exact test broker and consumer can both start from zero instances.
      return 20_000
    }
    return 5_000
  }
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
  const aiOrigin = localAiRevocationOrigin(environment)
  if (staging && aiOrigin) throw new Error(unavailable)
  const localHost = !aiOrigin && !staging && environment.JENFU_LOCAL_HOST_MODE === 'integrated' && Boolean(environment.JENFU_LOCAL_HOST_RELAY_FILE)
  if ((dependencies.local || dependencies.localRuntime) && !dependencies.tokenProvider) throw new Error(unavailable)
  const origin = aiOrigin ?? (staging ? staging.platform : localHost ? environment.ORGMASTER_JENFU_SSO_BROKER_ORIGIN!
    : dependencies.localRuntime ? localAdministrationOrigins(dependencies.localRuntime).platform
    : dependencies.local ? 'http://localhost:1000' : PLATFORM_PRINCIPAL_LIFECYCLE_ORIGIN)
  const tokenProvider = dependencies.tokenProvider ?? defaultIdTokenProvider
  const fetchImpl = dependencies.fetch ?? fetch
  const timeoutMs = aiOrigin ? 20_000 : orgmasterRevocationRequestTimeout(environment, origin)

  async function post(endpoint: string, body?: string) {
    const signal = AbortSignal.timeout(timeoutMs)
    if(aiOrigin)return fetchImpl(origin+endpoint,{method:'POST',headers:{Authorization:'JenfuLocal '+signLocalAiRequest({privateKey:environment.JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY!,subject:'orgmaster',audience:origin,method:'POST',url:origin+endpoint,body:body??''}),'Content-Type':'application/json',Accept:'application/json'},body,redirect:'error',signal})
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
      throw Object.assign(new Error(response.status === 409 ? conflict : unavailable), {
        retryableReadback: readback && [408, 429, 500, 502, 503, 504].includes(response.status),
      })
    }
    return parseReceipt(await readBoundedJson(response), command)
  }

  async function readback(command: Command) {
    for (let attempt = 0; ; attempt++) {
      try { return await request(command, true) }
      catch (error) {
        const transient = error instanceof TypeError || error instanceof Error &&
          (['AbortError', 'TimeoutError'].includes(error.name) ||
            (error as Error & { retryableReadback?: boolean }).retryableReadback === true)
        if (!staging || attempt >= 1 || !transient) throw error
        // Retry only a safe observation of the same event. Never repeat a write
        // or retry an authorization denial, conflict or invalid receipt.
        await delay(500)
      }
    }
  }

  return {
    post,
    readBoundedJson,
    readback,
    async dispatch(command: Command) {
      // Keep one frozen command throughout recovery from an unknown response.
      const prior = await readback(command)
      if (prior) return prior
      try {
        const receipt = await request(command, false)
        if (!receipt) throw new Error(invalidReceipt)
        return receipt
      } catch (error) {
        const committed = await readback(command)
        if (committed) return committed
        throw error
      }
    },
  }
}
import { relayToken } from '../contracts/local-host-handoff/v1/relay.mjs'
