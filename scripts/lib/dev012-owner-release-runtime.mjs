import { AI_ACCESS_MODE, EFFECTIVE_MODE, NOTICE_MODE } from './dev025-release-notice-contract.mjs'
import { AI_CONNECTION_MODE } from './dev074-ai-connection-migration.mjs'
import { LOGIN_PERFORMANCE_MODE } from './dev057-login-performance-migration.mjs'
import { GOVERNANCE_READ_MODE } from './dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_MODE } from './dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_MODE } from './dev070-unified-root-migration.mjs'
import { PROJET_NAME_MODE } from './dev057-projet-name-migration.mjs'
import { EMPLOYEE_DEADLINE_MODE, PROJET_SIGNIN_MODE } from './dev057-projet-signin-migration.mjs'
import { UNIFIED_PDM_MODE } from './dev057-unified-pdm-migration.mjs'
import { CENTRAL_EMPLOYEE_MODE } from "./dev057-central-employee-migration.mjs"
import { APP_ADMIN_FULL_MODE } from './dev070-app-admin-full-migration.mjs'
import { EMPLOYEE_LINK_MODE } from './dev057-projed-employee-link-migration.mjs'
import { GOVERNANCE_UPDATE_MODE } from './dev070-governance-update-migration.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_SLICE, GREASE_ADMIN_REMEDIATION, assertGreaseAdminEntries, assertGreaseAdminAppend, assertGreaseAdminReleaseAuthority } from './dev038-grease-admin-migration.mjs'
import { CANONICAL_WRITE_MODE } from './dev070-canonical-write-migration.mjs'
import { verifySixSystemCapacityAdmission } from './dev038-six-system-capacity-admission.mjs'
import {FULL_ACCESS_MODE,GREASE_TRAP_MODE,ADMIN_SCOPE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE} from './dev070-fms-projection-current-migration.mjs'
import { DEV057_USERS_RELEASE_MODE } from './dev057-projed-users-migration.mjs'
import { DEV057_EXTERNAL_RELEASE_MODE } from './dev057-projed-external-migration.mjs'
import { DEV057_PROJED_RELEASE_MODE } from './dev057-projed-principal-migration.mjs'
import { principalOnlyActivationRequest, assertPrincipalOnlyActivationReadback, assertPrincipalOnlyRecoveryReadback, assertRecoveryProofReadback, principalOnlyQuiescenceRequest, assertPrincipalOnlyQuiescenceReadback, principalOnlyMaintenanceRequest, assertPrincipalOnlyMaintenanceReadback } from './dev057-principal-only-release.mjs'
import { canonicalize, crc32cBase64, parseGsUri, sha256 } from './dev012-production-migration-runner.mjs'
import { GCC_PBDS_CVE, readNativeInventoryProgram, gccPbdsOccurrenceMatches, readGccApplicabilityPolicy, assertGccApplicabilityAssessment } from './dev015-gcc-applicability.mjs'
import { GCC_ALIGNED_NEW_CVE, readAlignedNewInspectionProgram, gccAlignedNewOccurrenceMatches, readAlignedNewApplicabilityPolicy, assertAlignedNewApplicabilityAssessment } from './dev015-gcc-aligned-new-applicability.mjs'
import { runOrgmasterPrincipalSsoSmoke } from './dev015-orgmaster-principal-sso-smoke.mjs'
import {DEV070_RELEASE_MODE} from './dev070-administration-migration.mjs'
import { DEV060_RELEASE_MODE } from './dev060-fms-catalog-activation-migration.mjs'
import { fmsPublicationControl, pdmPublicationControl } from './dev057-pdm-publication-control.mjs'

const H40 = /^[a-f0-9]{40}$/u
const H64 = /^[a-f0-9]{64}$/u
const APPLICATION_IMAGE_PLACEHOLDER = 'APPLICATION_IMAGE_DIGEST'
const ENTRYPOINT_UPDATE_MASK = 'ingress,defaultUriDisabled,invokerIamDisabled'
const unsafeLoaderEnvironment = name => typeof name !== 'string' || name.startsWith('LD_')
  || ['NODE_OPTIONS', 'NODE_PATH', 'GLIBC_TUNABLES', 'GCONV_PATH', 'VIPS_PATH', 'SHARP_FORCE_GLOBAL_LIBVIPS'].includes(name)

// Cloud Run may report either deterministic or provider-hash hostnames for the
// same exact service. Project only its provider-readback origins, never a wildcard.
export function candidateTagUriMatches(service, candidate, observedUri) {
  if (!/^candidate-[a-f0-9]{12}$/u.test(candidate?.tag ?? '') || typeof candidate?.tagUri !== 'string' || typeof observedUri !== 'string') return false
  const allowed = new Set([candidate.tagUri])
  for (const value of [service?.uri, ...(Array.isArray(service?.urls) ? service.urls : [])]) {
    try {
      const base = new URL(value)
      if (base.protocol !== 'https:' || base.port || base.username || base.password || base.pathname !== '/' || base.search || base.hash || base.origin !== value) continue
      allowed.add(`https://${candidate.tag}---${base.hostname}`)
    } catch {}
  }
  return allowed.has(observedUri)
}

export class OwnerReleaseError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}:${detail}` : code)
    this.code = code
    this.detail = detail
  }
}

const providerServices = ['sqladmin', 'run', 'cloudbuild', 'storage', 'artifactregistry', 'iam', 'workflows', 'workflowexecutions']

// Keep the machine code unchanged. Never print raw response bodies, URLs or exception text.
export function ownerFailureContext(error) {
  if (!(error instanceof OwnerReleaseError)) return ''
  const detail = String(error.detail)
  const http = /^[45][0-9]{2}$/u.test(detail)
  if (error.code === 'HTTP_SUITE_CREDENTIAL_MISSING') {
    if (detail === 'DEV012_ORGMASTER_FIREBASE_REFRESH_TOKEN') return ' [production REFRESH_TOKEN_MISSING_OR_INVALID]'
    if (detail === 'DEV012_ORGMASTER_FIREBASE_API_KEY') return ' [production API_KEY_MISSING_OR_INVALID]'
    return ' [CHECK_REQUIRED_BINDING]'
  }
  if (['AUTH_SMOKE_TOKEN_REFRESH_FAILED', 'AUTH_SMOKE_SESSION_FAILED', 'AUTH_SMOKE_RELOAD_FAILED'].includes(error.code)) {
    const reason = http ? 'HTTP_' + detail : detail === 'TimeoutError' ? 'TIMEOUT' : 'CHECK_IDENTITY'
    return ' [ORGMASTER ' + reason + ']'
  }
  if (error.code === 'CONTROL_OWNER_RUN_READBACK_FAILED') {
    const reason = http ? 'HTTP_' + detail : detail === 'id' ? 'ID_MISMATCH'
      : detail === 'TimeoutError' ? 'TIMEOUT' : 'TRANSPORT'
    return ' [GITHUB_RUN ' + reason + ']'
  }
  if (!['DENIED', 'AUTH_REQUIRED', 'OUTCOME_UNKNOWN', 'PROVIDER_REQUEST_FAILED'].includes(error.code)) return ''
  if (/^gcs-(media|write)-[45][0-9]{2}$/u.test(detail)) return ' [' + detail + ']'
  if (['TimeoutError', 'TypeError', 'network', 'gcs-media', 'gcs-write'].includes(detail)) return ' [' + detail + ']'
  const service = providerServices.includes(error.service)
    ? error.service + ' ' : ''
  return http ? ' [' + service + 'HTTP_' + detail + ']' : ''
}

function fail(code, detail = '') {
  throw new OwnerReleaseError(code, detail)
}

function sleepDefault(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function typedProviderCode(status) {
  if (status === 401) return 'AUTH_REQUIRED'
  if (status === 403) return 'DENIED'
  if (status === 404) return 'MISSING'
  if (status === 409 || status === 412) return 'CONFLICT'
  if (status === 429) return 'QUOTA_OR_RATE_LIMIT'
  if (status >= 500) return 'OUTCOME_UNKNOWN'
  return 'PROVIDER_REQUEST_FAILED'
}

export function immutableRef(uri, bytes) {
  return { uri, sha256: sha256(bytes) }
}

export function assertImmutableRef(value, bucket, prefixes = ['receipts']) {
  if (!value || typeof value !== 'object' || Object.keys(value).sort().join(',') !== 'sha256,uri' || !H64.test(value.sha256 ?? '')) fail('IMMUTABLE_REF_INVALID')
  const match = /^gs:\/\/([^/]+)\/(.+)$/u.exec(value.uri ?? '')
  if (!match || match[1] !== bucket || !prefixes.some((prefix) => match[2].startsWith(`${prefix}/`)) || match[2].includes('..')) fail('IMMUTABLE_REF_INVALID')
  return value
}

const CONTROLLER_RESOLUTION_SCHEMA = 'jenfu.dev057.controller-image-resolution.v1'
const INDEX_MEDIA = new Set(['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json'])
const MANIFEST_MEDIA = new Set(['application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'])
const MANIFEST_LIMIT = 4 * 1024 * 1024

function controllerManifestBinding(profile, image) {
  if (profile.application?.id !== 'orgmaster' || profile.application.repository !== 'jedchang0308-jenfu/OrgMaster' ||
      profile.target?.projectId !== 'jenfu-platform-prod' || profile.target.region !== 'asia-east1' ||
      profile.artifact?.repository !== 'orgmaster-release' || profile.artifact.releaseBucket !== 'jenfu-platform-prod-orgmaster-release') fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  const host = profile.target.region + '-docker.pkg.dev'
  const imagePath = profile.target.projectId + '/' + profile.artifact.repository + '/orgmaster-abort-controller'
  const prefix = host + '/' + imagePath + '@sha256:'
  if (typeof image !== 'string' || !image.startsWith(prefix) || !H64.test(image.slice(prefix.length))) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  return { digest: 'sha256:' + image.slice(prefix.length), uri: 'https://' + host + '/v2/' + imagePath + '/manifests/sha256:' + image.slice(prefix.length) }
}

function assertControllerManifest(value, binding, mediaTypes) {
  if (!value || Object.keys(value).sort().join(',') !== 'byteLength,contentDigest,mediaType,rawBytesBase64,sha256,uri' ||
      value.uri !== binding.uri || value.contentDigest !== binding.digest || value.sha256 !== binding.digest.slice(7) ||
      !mediaTypes.has(value.mediaType) || !Number.isSafeInteger(value.byteLength) || value.byteLength < 1 || value.byteLength > MANIFEST_LIMIT ||
      typeof value.rawBytesBase64 !== 'string' || value.rawBytesBase64.length > Math.ceil(MANIFEST_LIMIT / 3) * 4) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  const bytes = Buffer.from(value.rawBytesBase64, 'base64')
  if (bytes.toString('base64') !== value.rawBytesBase64 || bytes.length !== value.byteLength || sha256(bytes) !== value.sha256) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  let document
  try { document = JSON.parse(bytes.toString('utf8')) } catch { fail('CONTROLLER_IMAGE_RESOLUTION_INVALID') }
  if (document?.schemaVersion !== 2 || document.mediaType !== value.mediaType) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  return document
}

// Content-addressed raw manifests let prepare verify membership offline; no
// provider credentials or a caller-supplied resolved-image exemption are used.
export function assertControllerImageResolutionProof({ profile, parentImage, servingImage, proof }) {
  const parent = controllerManifestBinding(profile, parentImage), child = controllerManifestBinding(profile, servingImage)
  const fields = ['schemaVersion', 'ownerApplicationId', 'projectId', 'region', 'repository', 'parentImage', 'servingImage',
    'mode', 'parentManifest', 'childManifest', 'credentialMaterialPresent']
  if (!proof || Object.keys(proof).sort().join(',') !== fields.sort().join(',') || proof.schemaVersion !== CONTROLLER_RESOLUTION_SCHEMA ||
      proof.ownerApplicationId !== profile.application.id || proof.projectId !== profile.target.projectId || proof.region !== profile.target.region ||
      proof.repository !== profile.artifact.repository || proof.parentImage !== parentImage || proof.servingImage !== servingImage ||
      proof.credentialMaterialPresent !== false) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  if (parentImage === servingImage) {
    if (proof.mode !== 'DIRECT_DIGEST_MATCH' || proof.parentManifest !== null || proof.childManifest !== null) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
    return proof
  }
  if (proof.mode !== 'OCI_INDEX_LINUX_AMD64') fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  const index = assertControllerManifest(proof.parentManifest, parent, INDEX_MEDIA)
  const manifest = assertControllerManifest(proof.childManifest, child, MANIFEST_MEDIA)
  if (!Array.isArray(index.manifests)) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  const descriptors = index.manifests.filter((row) => row?.platform?.os === 'linux' && row.platform.architecture === 'amd64')
  if (descriptors.length !== 1 || descriptors[0].digest !== child.digest || descriptors[0].size !== proof.childManifest.byteLength ||
      descriptors[0].mediaType !== proof.childManifest.mediaType || Object.keys(descriptors[0].platform).sort().join(',') !== 'architecture,os' ||
      !/^sha256:[a-f0-9]{64}$/u.test(manifest.config?.digest ?? '') || !Array.isArray(manifest.layers) ||
      manifest.layers.some((row) => !/^sha256:[a-f0-9]{64}$/u.test(row?.digest ?? ''))) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
  return proof
}

export const OWNER_EXECUTION_MODES = Object.freeze({
  full_release: Object.freeze(['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']),
  migration_only: Object.freeze(['prepare', 'build', 'migrate']),
})

export function assertOwnerExecutionMode(profile, environment, stage = null) {
  const mode = environment.OWNER_EXECUTION_MODE ?? 'full_release'
  if (typeof mode !== 'string' || !Object.hasOwn(OWNER_EXECUTION_MODES, mode)) fail('OWNER_EXECUTION_MODE_INVALID')
  if (profile.workflow?.executionModes !== undefined &&
      canonicalize(profile.workflow.executionModes) !== canonicalize(OWNER_EXECUTION_MODES)) fail('OWNER_EXECUTION_PROFILE_INVALID')
  if (mode === 'migration_only') {
    if (profile.application.id !== 'orgmaster' ||
        canonicalize(profile.workflow?.executionModes) !== canonicalize(OWNER_EXECUTION_MODES)) fail('OWNER_EXECUTION_PROFILE_INVALID')
    if (stage !== null && !OWNER_EXECUTION_MODES.migration_only.includes(stage)) fail('MIGRATION_ONLY_STAGE_DENIED')
  }
  return mode
}

export function assertProtectedGitHubContext(profile, intent, environment) {
  assertOwnerExecutionMode(profile, environment)
  const expectedRef = `refs/heads/${profile.application.branch}`
  const expectedWorkflowRef = `${profile.application.repository}/${profile.workflow.path}@${expectedRef}`
  if (environment.GITHUB_ACTIONS !== 'true' || !environment.ACTIONS_ID_TOKEN_REQUEST_URL || !environment.GOOGLE_OAUTH_ACCESS_TOKEN) fail('PROTECTED_WORKFLOW_REQUIRED')
  if (environment.GITHUB_REPOSITORY !== profile.application.repository || environment.GITHUB_SHA !== intent.sourceRevision || environment.GITHUB_WORKFLOW_SHA !== intent.sourceRevision || environment.GITHUB_WORKFLOW_REF !== expectedWorkflowRef || environment.GITHUB_REF !== expectedRef || environment.GITHUB_EVENT_NAME !== 'workflow_dispatch') fail('GITHUB_SOURCE_AUTHORITY_MISMATCH')
  if (!H40.test(environment.GITHUB_SHA ?? '') || !/^[0-9]+$/u.test(environment.GITHUB_REPOSITORY_ID ?? '') || !/^[0-9]+$/u.test(environment.GITHUB_REPOSITORY_OWNER_ID ?? '') || !/^[0-9]+$/u.test(environment.GITHUB_RUN_ID ?? '') || !/^[0-9]+$/u.test(environment.GITHUB_RUN_ATTEMPT ?? '')) fail('GITHUB_PUBLISHER_IDENTITY_MISSING')
  return true
}

function runtimeTemplate(profile, plainEnvironment, secretVersions) {
  const code = 'RUNTIME_CONFIG_READBACK_MISMATCH'
  const requiredPlain = profile.environment?.requiredPlainEnvironmentNames ?? profile.environment?.requiredNames ?? []
  const fixedValues = profile.environment?.fixedValues ?? {}
  const controlledValues = profile.environment?.controlledValues ?? {}
  const allowedSecrets = profile.environment?.allowedSecretIds ?? profile.environment?.secretIds ?? {}
  const requiredSecrets = profile.environment?.requiredSecretNames ?? Object.keys(allowedSecrets)
  if (!plainEnvironment || !secretVersions
    || canonicalize(Object.keys(plainEnvironment).sort()) !== canonicalize([...requiredPlain].sort())
    || canonicalize(Object.keys(secretVersions).sort()) !== canonicalize([...requiredSecrets].sort())
    || Object.values(plainEnvironment).some((value) => typeof value !== 'string')
    || Object.values(secretVersions).some((value) => !/^[1-9][0-9]*$/u.test(String(value)))) fail(code)
  if (!fixedValues || typeof fixedValues !== 'object' || Array.isArray(fixedValues)
    || Object.entries(fixedValues).some(([name, value]) => !requiredPlain.includes(name) || typeof value !== 'string' || plainEnvironment[name] !== value)) fail(code)
  if (!controlledValues || typeof controlledValues !== 'object' || Array.isArray(controlledValues)
    || Object.entries(controlledValues).some(([name, rule]) => !requiredPlain.includes(name)
      || Object.hasOwn(fixedValues, name)
      || !rule || typeof rule !== 'object' || Array.isArray(rule)
      || canonicalize(Object.keys(rule).sort()) !== canonicalize(['allowedValues', 'defaultValue'])
      || typeof rule.defaultValue !== 'string'
      || !Array.isArray(rule.allowedValues) || rule.allowedValues.length === 0
      || new Set(rule.allowedValues).size !== rule.allowedValues.length
      || rule.allowedValues.some((value) => typeof value !== 'string')
      || !rule.allowedValues.includes(rule.defaultValue)
      || !rule.allowedValues.includes(plainEnvironment[name]))) fail(code)
  // The image-bound loader proof cannot authorize runtime loader injection.
  if ([...requiredPlain, ...requiredSecrets].some(unsafeLoaderEnvironment)) fail(code)
  const port = profile.runtime.port
  const proxyPort = profile.runtime.cloudSqlProxyPort
  const project = profile.target.projectId
  return {
    serviceAccount: profile.target.runtimeServiceAccount,
    executionEnvironment: 'EXECUTION_ENVIRONMENT_GEN2',
    maxInstanceRequestConcurrency: profile.runtime.concurrency,
    timeout: `${profile.runtime.timeoutSeconds}s`,
    scaling: { minInstanceCount: 0, maxInstanceCount: profile.runtime.maxInstances },
    vpcAccess: {
      egress: 'ALL_TRAFFIC',
      networkInterfaces: [{
        network: `projects/${project}/global/networks/${profile.runtime.network}`,
        subnetwork: `projects/${project}/regions/${profile.target.region}/subnetworks/${profile.runtime.subnet}`,
      }],
    },
    containers: [
      {
        name: profile.runtime.containerName,
        image: APPLICATION_IMAGE_PLACEHOLDER,
        dependsOn: [profile.runtime.cloudSqlProxyContainer],
        ports: [{ name: 'http1', containerPort: port }],
        env: [
          ...requiredPlain.map((name) => ({ name, value: plainEnvironment[name] })),
          ...requiredSecrets.map((name) => ({ name, valueSource: { secretKeyRef: { secret: allowedSecrets[name], version: String(secretVersions[name]) } } })),
        ],
        resources: { limits: { cpu: profile.runtime.cpu, memory: profile.runtime.memory }, cpuIdle: true, startupCpuBoost: true },
        startupProbe: { initialDelaySeconds: 0, timeoutSeconds: 2, periodSeconds: 5, failureThreshold: 24, httpGet: { path: profile.runtime.startupProbePath, port } },
      },
      {
        name: profile.runtime.cloudSqlProxyContainer,
        image: profile.runtime.cloudSqlProxyImage,
        args: ['--address=0.0.0.0', `--port=${proxyPort}`, '--private-ip', '--auto-iam-authn', '--lazy-refresh', '--structured-logs', `--max-connections=${profile.runtime.cloudSqlProxyMaximumConnections}`, profile.runtime.cloudSqlConnectionName],
        resources: { limits: { cpu: '1', memory: '256Mi' }, cpuIdle: true, startupCpuBoost: true },
        startupProbe: { initialDelaySeconds: 1, timeoutSeconds: 2, periodSeconds: 3, failureThreshold: 20, tcpSocket: { port: proxyPort } },
      },
    ],
  }
}

export function resolvePlainEnvironment(profile, previousPlainEnvironment, controlledOverrides = {}) {
  const code = 'RUNTIME_CONFIG_READBACK_MISMATCH'
  const requiredPlain = profile.environment?.requiredPlainEnvironmentNames ?? profile.environment?.requiredNames ?? []
  const fixedValues = profile.environment?.fixedValues ?? {}
  const controlledValues = profile.environment?.controlledValues ?? {}
  if (!previousPlainEnvironment || typeof previousPlainEnvironment !== 'object' || Array.isArray(previousPlainEnvironment)
    || !controlledOverrides || typeof controlledOverrides !== 'object' || Array.isArray(controlledOverrides)
    || Object.keys(previousPlainEnvironment).some((name) => !requiredPlain.includes(name))
    || Object.keys(controlledOverrides).some((name) => !Object.hasOwn(controlledValues, name))) fail(code)
  const result = { ...previousPlainEnvironment }
  for (const [name, value] of Object.entries(fixedValues)) {
    if (result[name] !== undefined && result[name] !== value) fail(code)
    result[name] = value
  }
  for (const [name, rule] of Object.entries(controlledValues)) {
    const value = controlledOverrides[name] ?? result[name] ?? rule?.defaultValue
    if (!Array.isArray(rule?.allowedValues) || !rule.allowedValues.includes(value)) fail(code)
    result[name] = value
  }
  if (canonicalize(Object.keys(result).sort()) !== canonicalize([...requiredPlain].sort()) || Object.values(result).some((value) => typeof value !== 'string')) fail(code)
  return result
}

export function buildRuntimeConfig(profile, { plainEnvironment, secretVersions }) {
  const template = runtimeTemplate(profile, plainEnvironment, secretVersions)
  return {
    runtimeServiceAccount: profile.target.runtimeServiceAccount,
    applicationContainerName: profile.runtime.containerName,
    cloudSqlProxyContainerName: profile.runtime.cloudSqlProxyContainer,
    cloudSqlProxyImage: profile.runtime.cloudSqlProxyImage,
    plainEnvironment: structuredClone(plainEnvironment),
    secretVersions: structuredClone(secretVersions),
    serviceTemplateSha256: sha256(canonicalize(template)),
    template,
  }
}

export function assertRuntimeConfig(profile, runtimeConfig) {
  const code = 'RUNTIME_CONFIG_READBACK_MISMATCH'
  const template = runtimeConfig?.template
  const appName = profile?.runtime?.containerName
  const proxyName = profile?.runtime?.cloudSqlProxyContainer
  const proxyImage = profile?.runtime?.cloudSqlProxyImage
  if (!runtimeConfig || runtimeConfig.runtimeServiceAccount !== profile?.target?.runtimeServiceAccount
    || runtimeConfig.applicationContainerName !== appName
    || runtimeConfig.cloudSqlProxyContainerName !== proxyName
    || runtimeConfig.cloudSqlProxyImage !== proxyImage
    || !H64.test(runtimeConfig.serviceTemplateSha256 ?? '')
    || runtimeConfig.serviceTemplateSha256 !== sha256(canonicalize(template))
    || template?.revision != null) fail(code)
  let expected
  try { expected = runtimeTemplate(profile, runtimeConfig.plainEnvironment, runtimeConfig.secretVersions) } catch { fail(code) }
  if (canonicalize(template) !== canonicalize(expected)) fail(code)
  return structuredClone(template)
}

export function releasePaths(profile, intent, intentSha256) {
  if (!H64.test(intentSha256) || !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(intent.releaseId ?? '')) fail('RELEASE_PATH_INPUT_INVALID')
  const root = `receipts/releases/${intent.releaseId}/${intentSha256}`
  const uri = (name) => `gs://${profile.artifact.releaseBucket}/${root}/${name}.json`
  return {
    root,
    prepare: uri('prepare'),
    build: uri('build'),
    provenance: uri('provenance'),
    sbom: uri('sbom'),
    scan: uri('scan'),
    deployment: uri('deployment-capsule'),
    migrate: uri('migrate'),
    candidate: uri('candidate'),
    entrypoint: uri('entrypoint'),
    verify: uri('verify'),
    decision: uri('decision'),
    activate: uri('activate'),
    canonical: uri('canonical'),
    finalize: uri('finalize'),
    rollback: uri('rollback'),
    terminal: uri('terminal'),
    control: `gs://${profile.artifact.releaseBucket}/control/active.json`,
  }
}

export function createOwnerTransport({ token, fetchImpl = fetch, sleep = sleepDefault, now = () => new Date().toISOString() }) {
  if (typeof token !== 'string' || token.length < 20) fail('PROVIDER_TOKEN_INVALID')
  const authHeaders = { authorization: `Bearer ${token}` }

  async function request(url, options = {}) {
    let response
    try {
      response = await fetchImpl(url, { ...options, headers: { ...authHeaders, ...(options.headers ?? {}) }, signal: options.signal ?? AbortSignal.timeout(30_000) })
    } catch (error) {
      fail('OUTCOME_UNKNOWN', error?.name ?? 'network')
    }
    if (!response.ok) {
      const host = URL.canParse(url) ? new URL(url).hostname : ''
      const service = providerServices.find(name => host === name + '.googleapis.com') ?? 'provider'
      throw Object.assign(new OwnerReleaseError(typedProviderCode(response.status), String(response.status)), { service })
    }
    if (response.status === 204) return null
    const text = await response.text()
    return text ? JSON.parse(text) : null
  }

  async function readControllerImageResolution(profile, parentImage, servingImage) {
    const parent = controllerManifestBinding(profile, parentImage), child = controllerManifestBinding(profile, servingImage)
    const read = async (binding, mediaTypes) => {
      let response
      try {
        response = await fetchImpl(binding.uri, { method: 'GET', redirect: 'error', headers: { ...authHeaders,
          accept: [...mediaTypes].join(',') }, signal: AbortSignal.timeout(30_000) })
      } catch { fail('CONTROLLER_MANIFEST_READ_FAILED') }
      if (!response.ok || response.redirected || (response.url && response.url !== binding.uri)) fail('CONTROLLER_MANIFEST_READ_FAILED')
      const mediaType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      const contentDigest = response.headers.get('docker-content-digest')
      if (!mediaTypes.has(mediaType) || contentDigest !== binding.digest) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
      const declaredLength = response.headers.get('content-length')
      if (declaredLength !== null && (!/^[1-9][0-9]*$/u.test(declaredLength) || Number(declaredLength) > MANIFEST_LIMIT)) fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
      let reader, byteLength = 0
      const chunks = []
      try {
        reader = response.body?.getReader()
        if (!reader) fail('CONTROLLER_MANIFEST_READ_FAILED')
        while (true) {
          const next = await reader.read()
          if (next.done) break
          byteLength += next.value.byteLength
          if (byteLength > MANIFEST_LIMIT) {
            await reader.cancel()
            fail('CONTROLLER_IMAGE_RESOLUTION_INVALID')
          }
          chunks.push(Buffer.from(next.value))
        }
      } catch (error) {
        if (error instanceof OwnerReleaseError) throw error
        fail('CONTROLLER_MANIFEST_READ_FAILED')
      } finally { reader?.releaseLock() }
      const bytes = Buffer.concat(chunks, byteLength)
      const value = { uri: binding.uri, mediaType, contentDigest, byteLength: bytes.length,
        sha256: sha256(bytes), rawBytesBase64: bytes.toString('base64') }
      assertControllerManifest(value, binding, mediaTypes)
      return value
    }
    const proof = { schemaVersion: CONTROLLER_RESOLUTION_SCHEMA, ownerApplicationId: profile.application.id,
      projectId: profile.target.projectId, region: profile.target.region, repository: profile.artifact.repository,
      parentImage, servingImage, mode: parentImage === servingImage ? 'DIRECT_DIGEST_MATCH' : 'OCI_INDEX_LINUX_AMD64',
      parentManifest: null, childManifest: null, credentialMaterialPresent: false }
    if (parentImage !== servingImage) {
      proof.parentManifest = await read(parent, INDEX_MEDIA)
      proof.childManifest = await read(child, MANIFEST_MEDIA)
    }
    return assertControllerImageResolutionProof({ profile, parentImage, servingImage, proof })
  }

  async function readOwnerRun(profile, ownerRunRef) {
    const prefix = `https://api.github.com/repos/${profile.application.repository}/actions/runs/`
    const runId = ownerRunRef?.startsWith(prefix) ? ownerRunRef.slice(prefix.length) : ''
    if (!/^[1-9][0-9]*$/u.test(runId)) fail('CONTROL_OWNER_RUN_REF_INVALID')
    let response
    try {
      response = await fetchImpl(ownerRunRef, {
        headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'jenfu-dev012-owner-control' },
        signal: AbortSignal.timeout(30_000),
      })
    } catch (error) {
      fail('CONTROL_OWNER_RUN_READBACK_FAILED', error?.name ?? 'network')
    }
    if (!response.ok) fail('CONTROL_OWNER_RUN_READBACK_FAILED', String(response.status))
    const value = await response.json()
    if (String(value?.id ?? '') !== runId) fail('CONTROL_OWNER_RUN_READBACK_FAILED', 'id')
    return { id: String(value.id), status: value.status, conclusion: value.conclusion, event: value.event, headSha: value.head_sha,
      workflowPath: value.path, workflowId: value.workflow_id, headBranch: value.head_branch }
  }

  async function readBytes(uri, { prefixes = ['receipts'], expectedSha256 = null } = {}) {
    const bucket = profileBucket(uri)
    const matchingPrefix = prefixes.find((prefix) => {
      try { return parseGsUri(uri, bucket, prefix).object.startsWith(`${prefix}/`) } catch { return false }
    })
    if (!matchingPrefix) fail('GCS_PREFIX_DENIED')
    const parsed = parseGsUri(uri, bucket, matchingPrefix)
    const base = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(parsed.bucket)}/o/${encodeURIComponent(parsed.object)}`
    const metadata = await request(base)
    if (!/^[1-9][0-9]*$/u.test(String(metadata?.generation ?? '')) || typeof metadata?.crc32c !== 'string') fail('GCS_METADATA_INVALID')
    let mediaResponse
    try {
      mediaResponse = await fetchImpl(`${base}?alt=media&generation=${encodeURIComponent(metadata.generation)}`, { headers: authHeaders, signal: AbortSignal.timeout(30_000) })
    } catch (error) {
      fail('OUTCOME_UNKNOWN', error?.name ?? 'gcs-media')
    }
    if (!mediaResponse.ok) fail(typedProviderCode(mediaResponse.status), `gcs-media-${mediaResponse.status}`)
    const bytes = Buffer.from(await mediaResponse.arrayBuffer())
    if (crc32cBase64(bytes) !== metadata.crc32c || (expectedSha256 && sha256(bytes) !== expectedSha256)) fail('GCS_READBACK_HASH_MISMATCH')
    return { bytes, metadata, ref: immutableRef(uri, bytes) }
  }

  function profileBucket(uri) {
    const match = /^gs:\/\/([^/]+)\//u.exec(uri ?? '')
    if (!match) fail('GCS_URI_INVALID')
    return match[1]
  }

  async function readJson(ref, bucket, prefixes = ['receipts']) {
    assertImmutableRef(ref, bucket, prefixes)
    const result = await readBytes(ref.uri, { prefixes, expectedSha256: ref.sha256 })
    let value
    try { value = JSON.parse(result.bytes.toString('utf8')) } catch { fail('GCS_JSON_INVALID') }
    return { ...result, value }
  }

  async function putBytes(uri, bytes, { bucket, prefix, contentType = 'application/octet-stream', ifGenerationMatch = '0' }) {
    parseGsUri(uri, bucket, prefix)
    const object = uri.slice(`gs://${bucket}/`.length)
    const endpoint = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(object)}&ifGenerationMatch=${encodeURIComponent(ifGenerationMatch)}`
    let response
    try {
      response = await fetchImpl(endpoint, { method: 'POST', headers: { ...authHeaders, 'content-type': contentType }, body: bytes, signal: AbortSignal.timeout(60_000) })
    } catch (error) {
      fail('OUTCOME_UNKNOWN', error?.name ?? 'gcs-write')
    }
    if (response.status === 412 && ifGenerationMatch === '0') {
      const existing = await readBytes(uri, { prefixes: [prefix], expectedSha256: sha256(bytes) })
      if (!existing.bytes.equals(bytes)) fail('GCS_IMMUTABILITY_CONFLICT')
      return { ...existing, reused: true }
    }
    if (!response.ok) fail(typedProviderCode(response.status), `gcs-write-${response.status}`)
    const written = await response.json()
    const readback = await readBytes(uri, { prefixes: [prefix], expectedSha256: sha256(bytes) })
    if (String(written.generation) !== String(readback.metadata.generation) || !readback.bytes.equals(bytes)) fail('GCS_WRITE_READBACK_MISMATCH')
    return { ...readback, reused: false }
  }

  async function putJson(uri, value, options) {
    return putBytes(uri, Buffer.from(`${canonicalize(value)}\n`, 'utf8'), { ...options, contentType: 'application/json' })
  }

  async function waitBuild(operation, deadlineAt, projectId, region) {
    if (!operation?.name || !Number.isFinite(Date.parse(deadlineAt)) || !/^[a-z][a-z0-9-]{4,62}$/u.test(projectId ?? '') || !/^[a-z]+-[a-z]+[0-9]$/u.test(region ?? '')) fail('BUILD_OPERATION_OR_DEADLINE_INVALID')
    const encoded = operation.name.split('/').at(-1) ?? ''
    let decoded = ''
    try { decoded = Buffer.from(encoded, 'base64url').toString('utf8') } catch {}
    const candidates = [operation.metadata?.build?.id, operation.metadata?.build?.name?.split('/').at(-1), encoded, decoded]
    const buildId = candidates.find((value) => /^[a-f0-9]{8}-[a-f0-9-]{27}$/u.test(value ?? ''))
    if (!buildId) fail('BUILD_ID_MISSING')
    let build
    do {
      if (Date.now() >= Date.parse(deadlineAt)) fail('OPERATION_TIMEOUT')
      build = await request(`https://cloudbuild.googleapis.com/v1/projects/${projectId}/locations/${region}/builds/${buildId}`)
      if (!['QUEUED', 'WORKING', 'PENDING'].includes(build.status)) return build
      await sleep(1000)
    } while (true)
  }

  async function getService(profile) {
    return request(`https://run.googleapis.com/v2/projects/${profile.target.projectId}/locations/${profile.target.region}/services/${profile.target.serviceName}`)
  }

  function serviceSettled(service) {
    return service?.reconciling !== true
      && service?.terminalCondition?.state === 'CONDITION_SUCCEEDED'
      && service?.generation != null
      && service?.observedGeneration != null
      && String(service.observedGeneration) === String(service.generation)
  }

  function serviceMutationVisible(service, requested, updateMask) {
    if (updateMask === ENTRYPOINT_UPDATE_MASK) {
      return service?.ingress === requested.ingress
        && (service?.defaultUriDisabled === true) === requested.defaultUriDisabled
        && (service?.invokerIamDisabled === true) === requested.invokerIamDisabled
    }
    if (updateMask === 'template') {
      const revision = requested?.template?.revision
      return typeof revision === 'string'
        && (service?.latestCreatedRevision === revision || String(service?.latestCreatedRevision ?? '').endsWith(`/revisions/${revision}`))
    }
    if (updateMask === 'traffic' || updateMask === 'scaling,traffic') {
      const expected = requested?.traffic
      const actual = service?.traffic
      if (!Array.isArray(expected) || !Array.isArray(actual) || expected.length !== actual.length) return false
      const trafficMatches = expected.every((row, index) => ['type', 'revision', 'percent', 'tag', 'latestRevision']
        .every((key) => row[key] === undefined || (key === 'percent'
          ? Number(actual[index]?.percent ?? 0) === Number(row.percent)
          : actual[index]?.[key] === row[key])))
      const quiescing = requested.scaling?.scalingMode === 'MANUAL'
        && [0, '0'].includes(requested.scaling.manualInstanceCount)
      return trafficMatches && (updateMask === 'traffic' || (quiescing
        ? service?.scaling?.scalingMode === 'MANUAL' && [0, '0'].includes(service.scaling.manualInstanceCount)
        : service?.scaling?.scalingMode === 'AUTOMATIC' &&
          (service.scaling.manualInstanceCount == null || [0, '0'].includes(service.scaling.manualInstanceCount))))
    }
    return false
  }

  async function waitServiceMutation(profile, requested, updateMask, deadlineAt) {
    if (!Number.isFinite(Date.parse(deadlineAt))) fail('OPERATION_OR_DEADLINE_INVALID')
    while (true) {
      if (Date.now() >= Date.parse(deadlineAt)) fail('OPERATION_TIMEOUT')
      const current = await getService(profile)
      if (serviceSettled(current) && serviceMutationVisible(current, requested, updateMask)) return current
      if (current?.reconciling !== true && current?.terminalCondition?.state === 'CONDITION_FAILED') fail('PROVIDER_OPERATION_FAILED', 'run-service')
      await sleep(1000)
    }
  }

  function assertServiceSettled(service, code = 'RUN_SERVICE_NOT_SETTLED') {
    if (
      service?.reconciling === true ||
      service?.terminalCondition?.state !== 'CONDITION_SUCCEEDED' ||
      service?.generation == null ||
      service?.observedGeneration == null ||
      String(service.observedGeneration) !== String(service.generation)
    ) fail(code)
    return service
  }

  async function getRevision(profile, revision) {
    if (!revision?.startsWith(`${profile.target.serviceName}-`) || revision === 'latest') fail('REVISION_TARGET_INVALID')
    const value = await request(`https://run.googleapis.com/v2/projects/${profile.target.projectId}/locations/${profile.target.region}/services/${profile.target.serviceName}/revisions/${revision}`)
    const fullServiceName = `projects/${profile.target.projectId}/locations/${profile.target.region}/services/${profile.target.serviceName}`
    if (!String(value?.name ?? '').endsWith(`/revisions/${revision}`) || ![profile.target.serviceName, fullServiceName].includes(value.service)) fail('REVISION_READBACK_MISMATCH')
    return value
  }

  function immutableImageRepository(image) {
    return /^(.+?)(?::[^/@]+)?@sha256:[a-f0-9]{64}$/u.exec(image ?? '')?.[1] ?? null
  }

  function assertRevisionRuntimeConfig(profile, revision, binding) {
    const expected = assertRuntimeConfig(profile, binding.runtimeConfig)
    const expectedApp = expected.containers.find(row => row.name === profile.runtime.containerName)
    upsertPlainEnvironment(expectedApp, profile.environment.candidateOriginEnvironmentName, binding.origin)
    const projectSecret = value => {
      if (typeof value !== 'string') return value
      for (const project of [profile.target.projectId, profile.target.projectNumber]) {
        const prefix = 'projects/' + project + '/secrets/'
        if (value.startsWith(prefix)) return value.slice(prefix.length)
      }
      return value
    }
    const project = value => ({
      serviceAccount: value.serviceAccount,
      volumes: value.volumes ?? [],
      containers: (value.containers ?? []).map(row => ({
        name: row.name,
        command: row.command ?? [], args: row.args ?? [], volumeMounts: row.volumeMounts ?? [],
        env: (row.env ?? []).map(entry => entry.valueSource?.secretKeyRef ? {
          ...entry, valueSource: { ...entry.valueSource, secretKeyRef: { ...entry.valueSource.secretKeyRef, secret: projectSecret(entry.valueSource.secretKeyRef.secret) } },
        } : entry).sort((a,b) => a.name.localeCompare(b.name)),
      })).sort((a,b) => a.name.localeCompare(b.name)),
    })
    if (canonicalize(project(revision)) !== canonicalize(project(expected))) fail('CANDIDATE_RUNTIME_READBACK_MISMATCH')
  }

  function assertRevisionReady(profile, revision, artifactDigest, expectedResolvedProxyImage = null, runtimeBinding = null) {
    const ready = revision?.conditions?.find((row) => row.type === 'Ready')
    const containers = revision?.containers
    const app = containers?.find((container) => container.name === profile.runtime.containerName)
    const proxy = containers?.find((container) => container.name === profile.runtime.cloudSqlProxyContainer)
    const pinnedProxyRepository = immutableImageRepository(profile.runtime.cloudSqlProxyImage)
    const resolvedProxyRepository = immutableImageRepository(proxy?.image)
    const proxyMatches = expectedResolvedProxyImage == null
      ? resolvedProxyRepository != null && resolvedProxyRepository === pinnedProxyRepository
      : proxy?.image === expectedResolvedProxyImage && resolvedProxyRepository === pinnedProxyRepository
    if (containers?.length !== 2 || app?.image !== artifactDigest || !proxyMatches
      || ready?.state !== 'CONDITION_SUCCEEDED') fail('CANDIDATE_REVISION_READBACK_MISMATCH')
    if (runtimeBinding) assertRevisionRuntimeConfig(profile, revision, runtimeBinding)
    return revision
  }

  async function patchService(profile, service, updateMask, deadlineAt) {
    const expectedKeys = {
      template: ['etag', 'name', 'template'],
      traffic: ['etag', 'name', 'traffic'],
      'scaling,traffic': ['etag', 'name', 'scaling', 'traffic'],
      [ENTRYPOINT_UPDATE_MASK]: ['defaultUriDisabled', 'etag', 'ingress', 'invokerIamDisabled', 'name'],
    }[updateMask]
    if (!expectedKeys || Object.keys(service ?? {}).sort().join(',') !== expectedKeys.join(',') || service?.name !== `projects/${profile.target.projectId}/locations/${profile.target.region}/services/${profile.target.serviceName}` || !service.etag) fail('RUN_MUTATION_INVALID')
    const operation = await request(`https://run.googleapis.com/v2/${service.name}?updateMask=${encodeURIComponent(updateMask)}&allowMissing=false`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(service) })
    if (!operation?.name) fail('PROVIDER_OPERATION_REF_MISSING')
    const response = await waitServiceMutation(profile, service, updateMask, deadlineAt)
    return { operationRef: { name: operation.name }, response }
  }

  function exactOrigin(value, code = 'CANONICAL_ORIGIN_INVALID') {
    let url
    try { url = new URL(value) } catch { fail(code) }
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.origin !== value) fail(code)
    return url
  }

  function candidateOrigin(profile, tag) {
    if (!/^candidate-[a-f0-9]{12}$/u.test(tag ?? '') || !profile.environment?.candidateOriginEnvironmentName) fail('CANDIDATE_ORIGIN_PROFILE_INVALID')
    const canonical = exactOrigin(profile.target.canonicalOrigin)
    return `https://${tag}---${canonical.hostname}`
  }

  function upsertPlainEnvironment(container, name, value) {
    if (!/^[A-Z][A-Z0-9_]+$/u.test(name ?? '')) fail('CANDIDATE_ORIGIN_PROFILE_INVALID')
    const current = Array.isArray(container.env) ? container.env : []
    const retained = current.filter((row) => row?.name !== name)
    container.env = [...retained, { name, value }]
  }

  async function createCandidate({ profile, artifactDigest, runtimeConfig, fingerprint, deadlineAt, principalOnly = false }) {
    if (!artifactDigest.startsWith(`${profile.artifact.uri}@sha256:`) || !H64.test(fingerprint)) fail('CANDIDATE_INPUT_INVALID')
    const before = await getService(profile)
    assertServiceSettled(before, 'CANDIDATE_BASELINE_INVALID')
    if (before.reconciling === true || !before.etag || !Array.isArray(before.traffic) || before.traffic.some((row) => row.latestRevision === true || row.tag)) fail('CANDIDATE_BASELINE_INVALID')
    if (principalOnly && (before.scaling?.scalingMode !== 'MANUAL' || ![0, '0'].includes(before.scaling?.manualInstanceCount))) fail('PRINCIPAL_ONLY_QUIESCENCE_LOST')
    const candidateRevision = `${profile.target.serviceName}-${fingerprint.slice(0, 12)}`
    const tag = `candidate-${fingerprint.slice(0, 12)}`
    const exactCandidateOrigin = candidateOrigin(profile, tag)
    const template = assertRuntimeConfig(profile, runtimeConfig)
    template.revision = candidateRevision
    const app = template.containers.find((container) => container.name === profile.runtime.containerName)
    if (!app) fail('CANDIDATE_TEMPLATE_INVALID')
    app.image = artifactDigest
    upsertPlainEnvironment(app, profile.environment.candidateOriginEnvironmentName, exactCandidateOrigin)
    await patchService(profile, { name: before.name, etag: before.etag, template }, 'template', deadlineAt)
    const created = await getService(profile)
    assertServiceSettled(created, 'CANDIDATE_REVISION_READBACK_MISMATCH')
    if (created.latestCreatedRevision !== `projects/${profile.target.projectId}/locations/${profile.target.region}/services/${profile.target.serviceName}/revisions/${candidateRevision}` && created.latestCreatedRevision !== candidateRevision) fail('CANDIDATE_REVISION_READBACK_MISMATCH')
    const traffic = [...before.traffic, { type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision: candidateRevision, percent: 0, tag }]
    await patchService(profile, { name: created.name, etag: created.etag, traffic }, 'traffic', deadlineAt)
    const tagged = await getService(profile)
    assertServiceSettled(tagged, 'CANDIDATE_TAG_READBACK_MISMATCH')
    if (principalOnly && (tagged.scaling?.scalingMode !== 'MANUAL' || ![0, '0'].includes(tagged.scaling?.manualInstanceCount))) fail('PRINCIPAL_ONLY_QUIESCENCE_LOST')
    const tagStatus = tagged.trafficStatuses?.find((row) => row.tag === tag)
    const generalBefore = before.traffic.map(({ tag: _tag, ...row }) => row)
    const generalAfter = tagged.traffic?.filter((row) => !row.tag).map(({ tag: _tag, ...row }) => row)
    const tagUriMissing = tagStatus?.uri === undefined || tagStatus?.uri === null
    const tagUriMatches = candidateTagUriMatches(tagged, { tag, tagUri: exactCandidateOrigin }, tagStatus?.uri) || (tagUriMissing && tagged.defaultUriDisabled === true)
    if (!tagUriMatches || tagStatus?.revision !== candidateRevision || Number(tagStatus.percent ?? 0) !== 0 || canonicalize(generalAfter) !== canonicalize(generalBefore)) fail('CANDIDATE_TAG_READBACK_MISMATCH')
    const revision = await getRevision(profile, candidateRevision)
    assertRevisionReady(profile, revision, artifactDigest, null, { runtimeConfig, origin: exactCandidateOrigin })
    const revisionApp = revision.containers.find((container) => container.name === profile.runtime.containerName)
    const revisionProxy = revision.containers.find((container) => container.name === profile.runtime.cloudSqlProxyContainer)
    const revisionOrigin = revisionApp?.env?.find((row) => row.name === profile.environment.candidateOriginEnvironmentName)
    if (revisionOrigin?.value !== exactCandidateOrigin || revisionOrigin.valueSource) fail('CANDIDATE_ORIGIN_READBACK_MISMATCH')
    return { candidateRevision, tag, tagUri: exactCandidateOrigin, artifactDigest, cloudSqlProxyResolvedImage: revisionProxy.image, previousRevision: effectiveRevision(before), beforeTraffic: before.traffic, etag: tagged.etag, revisionName: revision.name }
  }

  function entrypointSnapshot(service) {
    return {
      ingress: service?.ingress ?? null,
      defaultUriDisabled: service?.defaultUriDisabled === true,
      invokerIamDisabled: service?.invokerIamDisabled === true,
      uri: service?.uri ?? null,
      urls: Array.isArray(service?.urls) ? [...service.urls].sort() : [],
      serviceEtag: service?.etag ?? null,
      generation: service?.generation == null ? null : String(service.generation),
    }
  }

  function assertEntrypointPolicy(profile) {
    const policy = profile.target?.entryPolicy
    if (profile.target?.projectNumber !== '9536592944' || canonicalize(policy) !== canonicalize({ ingress: 'INGRESS_TRAFFIC_ALL', defaultUriDisabled: false, invokerIamDisabled: true })) fail('ENTRYPOINT_PROFILE_INVALID')
    exactOrigin(profile.target.canonicalOrigin)
    return policy
  }

  function assertCanonicalEntrypoint(profile, service, code = 'ENTRYPOINT_READBACK_MISMATCH') {
    const policy = assertEntrypointPolicy(profile)
    const expectedName = `projects/${profile.target.projectId}/locations/${profile.target.region}/services/${profile.target.serviceName}`
    const providerUri = exactOrigin(service?.uri, code).origin
    if (service?.name !== expectedName || service.ingress !== policy.ingress || (service.defaultUriDisabled === true) !== policy.defaultUriDisabled || (service.invokerIamDisabled === true) !== policy.invokerIamDisabled || !Array.isArray(service.urls) || !service.urls.includes(providerUri) || !service.urls.includes(profile.target.canonicalOrigin)) fail(code)
    return service
  }

  function sameEntrypointFields(service, expected) {
    return service?.ingress === expected.ingress && (service?.defaultUriDisabled === true) === expected.defaultUriDisabled && (service?.invokerIamDisabled === true) === expected.invokerIamDisabled
  }

  async function configureEntrypoint({ profile, candidate, previousRevision, deadlineAt }) {
    const policy = assertEntrypointPolicy(profile)
    const before = await getService(profile)
    assertServiceSettled(before, 'ENTRYPOINT_BASELINE_INVALID')
    const tagged = before.trafficStatuses?.find((row) => row.tag === candidate.tag)
    const tagUriMissing = tagged?.uri === undefined || tagged?.uri === null
    const tagUriMatches = candidateTagUriMatches(before, candidate, tagged?.uri) || (tagUriMissing && before.defaultUriDisabled === true)
    if (tagged?.revision !== candidate.candidateRevision || Number(tagged.percent ?? 0) !== 0 || !tagUriMatches || effectiveRevision(before) !== previousRevision) fail('ENTRYPOINT_CANDIDATE_JOIN_INVALID')
    const templateSha256Before = sha256(canonicalize(before.template))
    const trafficSha256Before = sha256(canonicalize(before.traffic))
    let changed = false
    let providerOperationRef = null
    let after = before
    if (!sameEntrypointFields(before, policy)) {
      changed = true
      try {
        const mutation = await patchService(profile, { name: before.name, etag: before.etag, ...policy }, ENTRYPOINT_UPDATE_MASK, deadlineAt)
        providerOperationRef = mutation.operationRef
      } catch (error) {
        if (error?.code !== 'OUTCOME_UNKNOWN') throw error
        after = await getService(profile)
        assertServiceSettled(after, 'OUTCOME_UNKNOWN')
        if (!sameEntrypointFields(after, policy)) throw error
        providerOperationRef = { name: 'OUTCOME_UNKNOWN_READBACK_CONFIRMED' }
      }
      if (after === before) after = await getService(profile)
    }
    assertServiceSettled(after, 'ENTRYPOINT_READBACK_MISMATCH')
    assertCanonicalEntrypoint(profile, after)
    const templateSha256After = sha256(canonicalize(after.template))
    const trafficSha256After = sha256(canonicalize(after.traffic))
    if (templateSha256After !== templateSha256Before || trafficSha256After !== trafficSha256Before) fail('ENTRYPOINT_SCOPE_DRIFT')
    return { before: entrypointSnapshot(before), after: entrypointSnapshot(after), changed, updateMask: ENTRYPOINT_UPDATE_MASK, templateSha256Before, templateSha256After, trafficSha256Before, trafficSha256After, providerOperationRef }
  }

  async function restoreEntrypoint({ profile, baseline, deadlineAt }) {
    const expectedKeys = ['defaultUriDisabled', 'generation', 'ingress', 'invokerIamDisabled', 'serviceEtag', 'uri', 'urls']
    if (!baseline || Object.keys(baseline).sort().join(',') !== expectedKeys.join(',') || !baseline.serviceEtag || baseline.generation == null) fail('ENTRYPOINT_BASELINE_INVALID')
    const before = await getService(profile)
    assertServiceSettled(before, 'ENTRYPOINT_RESTORE_BASELINE_INVALID')
    const desired = { ingress: baseline.ingress, defaultUriDisabled: baseline.defaultUriDisabled, invokerIamDisabled: baseline.invokerIamDisabled }
    if (sameEntrypointFields(before, desired)) return { changed: false, before: entrypointSnapshot(before), after: entrypointSnapshot(before), providerOperationRef: null }
    let providerOperationRef
    let after
    try {
      const mutation = await patchService(profile, { name: before.name, etag: before.etag, ...desired }, ENTRYPOINT_UPDATE_MASK, deadlineAt)
      providerOperationRef = mutation.operationRef
      after = await getService(profile)
    } catch (error) {
      if (error?.code !== 'OUTCOME_UNKNOWN') throw error
      after = await getService(profile)
      assertServiceSettled(after, 'OUTCOME_UNKNOWN')
      if (!sameEntrypointFields(after, desired)) throw error
      providerOperationRef = { name: 'OUTCOME_UNKNOWN_READBACK_CONFIRMED' }
    }
    assertServiceSettled(after, 'ENTRYPOINT_RESTORE_READBACK_MISMATCH')
    if (!sameEntrypointFields(after, desired)) fail('ENTRYPOINT_RESTORE_READBACK_MISMATCH')
    return { changed: true, before: entrypointSnapshot(before), after: entrypointSnapshot(after), providerOperationRef }
  }

  function effectiveRevision(service) {
    const configured = service.traffic?.filter((item) => Number(item.percent) === 100) ?? []
    const observed = service.trafficStatuses?.filter((item) => Number(item.percent) === 100) ?? []
    if (configured.length !== 1 || observed.length !== 1) fail('EFFECTIVE_REVISION_AMBIGUOUS')
    const target = configured[0]
    const status = observed[0]
    if (target.tag || !target.revision || target.latestRevision === true || !status.revision || status.latestRevision === true || status.revision !== target.revision) fail('EFFECTIVE_REVISION_AMBIGUOUS')
    return status.revision
  }

  async function setTraffic({ profile, revision, candidateTag = null, deadlineAt }) {
    const before = await getService(profile)
    assertServiceSettled(before, 'TRAFFIC_BASELINE_INVALID')
    const traffic = [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision, percent: 100 }]
    if (candidateTag) traffic.push({ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision, percent: 0, tag: candidateTag })
    await patchService(profile, { name: before.name, etag: before.etag, traffic }, 'traffic', deadlineAt)
    const after = await getService(profile)
    assertServiceSettled(after, 'TRAFFIC_READBACK_MISMATCH')
    if (effectiveRevision(after) !== revision) fail('TRAFFIC_READBACK_MISMATCH')
    return after
  }

  async function activatePrincipalOnly({ profile, oldRevision, recovery,
    candidateRevision, candidateTag, deadlineAt }) {
    const before = await getService(profile)
    assertServiceSettled(before, 'PRINCIPAL_ONLY_ACTIVATION_BASELINE_INVALID')
    if (before.uid !== recovery.serviceUid) fail('PRINCIPAL_ONLY_SERVICE_IDENTITY_DRIFT')
    const recoveryRevision = await getRevision(profile, recovery.revision)
    if (recoveryRevision.conditions?.find((row) => row.type === 'Ready')?.state !== 'CONDITION_SUCCEEDED' ||
      recoveryRevision.containers?.find((row) => row.name === profile.runtime.containerName)?.image !== recovery.imageDigest) fail('PRINCIPAL_ONLY_RECOVERY_REVISION_INVALID')
    const requestBody = principalOnlyActivationRequest({ service: before, oldRevision,
      candidateRevision, candidateTag, recoveryRevision: recovery.revision })
    const templateBefore = sha256(canonicalize(before.template))
    const result = await patchService(profile, requestBody, 'scaling,traffic', deadlineAt)
    const after = result.response
    assertPrincipalOnlyActivationReadback({ before, after, candidateRevision, candidateTag,
      recoveryRevision: recovery.revision })
    if (sha256(canonicalize(after.template)) !== templateBefore) fail('PRINCIPAL_ONLY_ACTIVATION_TEMPLATE_DRIFT')
    return after
  }

  async function quiescePrincipalOnly({ profile, intent, proof, deadlineAt, expectedEtag = null }) {
    const before = await getService(profile)
    if (expectedEtag !== null && before.etag !== expectedEtag) fail('PRINCIPAL_ONLY_QUIESCENCE_BASELINE_DRIFT')
    const recovery = intent?.principalOnlyRecovery
    if (!recovery) fail('PRINCIPAL_ONLY_RECOVERY_REQUIRED')
    const revision = await getRevision(profile, recovery.revision)
    assertPrincipalOnlyRecoveryReadback({ intent, profile, proof, service: before, revision })
    const body = principalOnlyQuiescenceRequest({ service: before, oldRevision: intent.previousRevision })
    if (before.scaling?.scalingMode === 'MANUAL' && [0, '0'].includes(before.scaling.manualInstanceCount)) {
      assertPrincipalOnlyQuiescenceReadback({ before, after: before, oldRevision: intent.previousRevision })
      return { service: before, operationRef: null }
    }
    const result = await patchService(profile, body, 'scaling,traffic', deadlineAt)
    assertPrincipalOnlyQuiescenceReadback({ before, after: result.response, oldRevision: intent.previousRevision })
    return { service: result.response, operationRef: result.operationRef }
  }

  async function restorePrincipalOnlyMaintenance({ profile, intent, proof, deadlineAt }) {
    const before = await getService(profile)
    const recovery = intent?.principalOnlyRecovery
    if (!recovery) fail('PRINCIPAL_ONLY_RECOVERY_REQUIRED')
    const body = principalOnlyMaintenanceRequest({ service: before, intent })
    const revision = await getRevision(profile, recovery.revision)
    assertRecoveryProofReadback({ sourceRevision: intent.sourceRevision, oldRevision: intent.previousRevision,
      binding: recovery, profile, proof, service: before, revision, activeRevision: effectiveRevision(before) })
    if (before.scaling?.scalingMode === 'AUTOMATIC' && effectiveRevision(before) === recovery.revision
      && Number(before.scaling.maxInstanceCount) === 1) {
      assertPrincipalOnlyMaintenanceReadback({ before, after: before, intent })
      return { service: before, operationRef: null }
    }
    const result = await patchService(profile, body, 'scaling,traffic', deadlineAt)
    assertPrincipalOnlyMaintenanceReadback({ before, after: result.response, intent })
    return { service: result.response, operationRef: result.operationRef }
  }

  async function removeCandidateTag({ profile, tag, candidateRevision, expectedActiveRevision, deadlineAt }) {
    const before = await getService(profile)
    assertServiceSettled(before, 'CANDIDATE_TAG_CLEANUP_FAILED')
    const tagged = before.traffic?.find((row) => row.tag === tag)
    if (tagged && tagged.revision !== candidateRevision) fail('CANDIDATE_TAG_OWNER_MISMATCH')
    if (!tagged) {
      if (effectiveRevision(before) !== expectedActiveRevision) fail('CANDIDATE_TAG_CLEANUP_FAILED')
      return before
    }
    const traffic = before.traffic.filter((row) => row.tag !== tag)
    await patchService(profile, { name: before.name, etag: before.etag, traffic }, 'traffic', deadlineAt)
    const after = await getService(profile)
    assertServiceSettled(after, 'CANDIDATE_TAG_CLEANUP_FAILED')
    if (after.traffic?.some((row) => row.tag === tag) || effectiveRevision(after) !== expectedActiveRevision) fail('CANDIDATE_TAG_CLEANUP_FAILED')
    return after
  }

  async function runMigrationJob({ profile, deployment, outputUri, deadlineAt, migrationMode = null,
    enrollmentIntentOperation = null, pdmPublicationControlRef = null, fmsPublicationControlRef = null }) {
    const publicationRef = fmsPublicationControlRef ?? pdmPublicationControlRef
    const publication = fmsPublicationControlRef ? fmsPublicationControl : pdmPublicationControl
    if (publicationRef) {
      const output = parseGsUri(outputUri, 'jenfu-platform-prod-orgmaster-release', publication.receiptPrefix)
      if (profile.application.id !== 'orgmaster' || migrationMode || enrollmentIntentOperation ||
          fmsPublicationControlRef && pdmPublicationControlRef || !H40.test(deployment.sourceRevision ?? '') ||
          !/^[a-f0-9]{64}\.json$/u.test(outputUri.split('/').at(-1) ?? '') ||
          outputUri !== `gs://${output.bucket}/${publication.receiptPrefix}/${deployment.sourceRevision}/${outputUri.split('/').at(-1)}`)
        fail('PDM_PUBLICATION_CONTROL_JOB_INPUT_INVALID')
      assertImmutableRef(publicationRef, profile.artifact.releaseBucket, [publication.inputPrefix])
    }
    if(enrollmentIntentOperation&& (migrationMode!==null||profile.application.id!=='orgmaster'||!['plan','admit','revoke','status'].includes(enrollmentIntentOperation.action)||!H64.test(enrollmentIntentOperation.ref?.sha256??'')||!enrollmentIntentOperation.ref?.uri?.startsWith('gs://jenfu-platform-prod-orgmaster-release/source/migration-bundles/enrollment-intents/')||enrollmentIntentOperation.ref.uri.includes('..')||Object.keys(enrollmentIntentOperation).sort().join(',')!=='action,ref'||Object.keys(enrollmentIntentOperation.ref??{}).sort().join(',')!=='sha256,uri'))fail('DEV070_INTENT_JOB_INPUT_INVALID')
    if (deployment.productionDataRef || deployment.firstPrincipalBootstrapRef) fail('MIGRATION_BOOTSTRAP_INPUT_DENIED')
    if (migrationMode !== null && ![AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,DEV060_RELEASE_MODE,DEV070_RELEASE_MODE,DEV057_PROJED_RELEASE_MODE,DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE].includes(migrationMode)) fail('MIGRATION_MODE_INVALID')
    if([AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,DEV070_RELEASE_MODE,DEV057_PROJED_RELEASE_MODE,DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE].includes(migrationMode)&&profile.application.id!=='orgmaster')fail('MIGRATION_MODE_INVALID')
    const jobName = `projects/${profile.target.projectId}/locations/${profile.target.region}/jobs/${profile.migrations.jobName}`
    const job = await request(`https://run.googleapis.com/v2/${jobName}`)
    const container = job.template?.template?.containers?.find((item) => item.name === 'migration')
    const environment = Object.fromEntries((container?.env ?? []).map((row) => [row.name, row.value]))
    const connectionName = 'jenfu-platform-prod:asia-east1:jenfu-platform-prod-pg'
    const expectedEnvironment = {
      OWNER_APPLICATION_ID: profile.application.id,
      RELEASE_BUCKET: profile.artifact.releaseBucket,
      GOOGLE_CLOUD_PROJECT: profile.target.projectId,
      GOOGLE_CLOUD_REGION: profile.target.region,
      CLOUD_SQL_INSTANCE_CONNECTION_NAME: connectionName,
      POSTGRES_DATABASE: 'jenfu_prod',
      POSTGRES_IAM_LOGIN: profile.migrations.serviceAccount.replace('.gserviceaccount.com', ''),
      POSTGRES_SOCKET: `/cloudsql/${connectionName}`,
    }
    if((enrollmentIntentOperation || publicationRef)&&((job.template?.template?.containers?.length??0)!==1||(container?.command?.length??0)!==0))fail('DEV070_INTENT_JOB_TEMPLATE_INVALID')
    const volume = job.template?.template?.volumes?.find((item) => item.name === 'cloudsql')
    const mount = container?.volumeMounts?.find((item) => item.name === 'cloudsql')
    if (job.name !== jobName || job.template?.template?.serviceAccount !== profile.migrations.serviceAccount || container?.image !== deployment.migrationRunnerDigest || canonicalize(environment) !== canonicalize(expectedEnvironment) || canonicalize(volume?.cloudSqlInstance?.instances) !== canonicalize([connectionName]) || mount?.mountPath !== '/cloudsql' || job.template?.taskCount !== 1 || job.template?.parallelism !== 1 || job.template?.template?.maxRetries !== 0 || job.template?.template?.timeout !== '1800s') fail('MIGRATION_JOB_READBACK_MISMATCH')
    let args
    if (publicationRef) {
      args = ['--operation-mode', publication.mode,
        '--operation-ref', publicationRef.uri, '--operation-sha256', publicationRef.sha256,
        '--source-revision', deployment.sourceRevision, '--output-ref', outputUri]
    } else if (enrollmentIntentOperation) {
      args = ['--operation-mode', 'DEV070_ENROLLMENT_INTENT', '--action', enrollmentIntentOperation.action,
        '--intent-ref', enrollmentIntentOperation.ref.uri, '--intent-sha256', enrollmentIntentOperation.ref.sha256,
        '--source-revision', deployment.sourceRevision, '--output-ref', outputUri]
    } else {
      args = ['--bundle-ref', deployment.migrationBundleRef.uri, '--bundle-sha256', deployment.migrationBundleRef.sha256,
        '--source-revision', deployment.sourceRevision, '--output-ref', outputUri]
    }
    if (migrationMode) args.push('--migration-mode', migrationMode)
    const listExecutions = async () => {
      const executions = []
      let pageToken = ''
      for (let page = 0; page < 10; page += 1) {
        const query = new URLSearchParams({ pageSize: '100' })
        if (pageToken) query.set('pageToken', pageToken)
        const value = await request(`https://run.googleapis.com/v2/${jobName}/executions?${query.toString()}`)
        if (!Array.isArray(value?.executions ?? [])) fail('MIGRATION_EXECUTION_LIST_INVALID')
        executions.push(...(value.executions ?? []))
        pageToken = value?.nextPageToken ?? ''
        if (!pageToken) break
        if (page === 9) fail('MIGRATION_EXECUTION_LIST_INCOMPLETE')
      }
      const names = executions.map((execution) => execution?.name)
      if (names.some((name) => typeof name !== 'string' || !name.startsWith(`${jobName}/executions/`)) || new Set(names).size !== names.length) fail('MIGRATION_EXECUTION_LIST_INVALID')
      return executions
    }
    const executionArgsMatch = (execution) => {
      const executionContainer = execution?.template?.containers?.find((item) => item.name === 'migration')
      return canonicalize(executionContainer?.args) === canonicalize(args)
    }
    const beforeExecutions=await listExecutions()
    const beforeNames = new Set(beforeExecutions.map(execution=>execution.name))
    const existingEnrollmentExecutions=(enrollmentIntentOperation || publicationRef)?beforeExecutions.filter(executionArgsMatch):[]
    if(existingEnrollmentExecutions.length>1)fail('MIGRATION_EXECUTION_CARDINALITY_INVALID')
    let operationRef = existingEnrollmentExecutions.length?'REUSED_EXACT_ENROLLMENT_EXECUTION_READBACK':null
    if(!existingEnrollmentExecutions.length)try {
      const operation = await request(`https://run.googleapis.com/v2/${jobName}:run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ overrides: { containerOverrides: [{ name: 'migration', args }] } }) })
      if (!operation?.name) fail('PROVIDER_OPERATION_REF_MISSING')
      operationRef = operation.name
    } catch (error) {
      if (error?.code !== 'OUTCOME_UNKNOWN') throw error
      operationRef = 'OUTCOME_UNKNOWN_EXECUTION_READBACK'
    }
    let executionName = existingEnrollmentExecutions[0]?.name??null
    while (!executionName) {
      if (Date.now() >= Date.parse(deadlineAt)) fail('OPERATION_TIMEOUT')
      const matches = (await listExecutions()).filter((execution) => !beforeNames.has(execution.name) && executionArgsMatch(execution))
      if (matches.length > 1) fail('MIGRATION_EXECUTION_CARDINALITY_INVALID')
      executionName = matches[0]?.name ?? null
      if (!executionName) await sleep(1000)
    }
    while (true) {
      if (Date.now() >= Date.parse(deadlineAt)) fail('OPERATION_TIMEOUT')
      const readback = await request(`https://run.googleapis.com/v2/${executionName}`)
      if (readback?.name !== executionName || !executionArgsMatch(readback)) fail('MIGRATION_EXECUTION_READBACK_MISMATCH')
      const completedConditions = Array.isArray(readback.conditions)
        ? readback.conditions.filter((condition) => condition?.type === 'Completed')
        : []
      if (completedConditions.length > 1) fail('MIGRATION_EXECUTION_READBACK_MISMATCH')
      const completedState = completedConditions[0]?.state ?? null
      if (readback.completionTime == null && completedState !== 'CONDITION_FAILED') {
        await sleep(1000)
        continue
      }
      if (Number(readback.failedCount ?? 0) !== 0 || Number(readback.succeededCount ?? 0) !== 1 || readback.completionTime == null || completedState !== 'CONDITION_SUCCEEDED') fail('MIGRATION_EXECUTION_FAILED')
      return { ...readback, providerOperationRef: operationRef }
    }
  }

  async function createBuild({ profile, intent, sourceObject, deadlineAt, reuseOnly = false }) {
    assertImmutableRef(sourceObject.ref, profile.artifact.releaseBucket, ['source'])
    if (!Number.isFinite(Date.parse(deadlineAt)) || Date.parse(deadlineAt) <= Date.now()
      || !H40.test(intent.sourceRevision ?? '') || !H64.test(intent.sourceSha256 ?? '')
      || !/^[1-9][0-9]*$/u.test(String(sourceObject.metadata?.generation ?? ''))
      || profile.build?.dockerBuilderImage !== 'gcr.io/cloud-builders/docker@sha256:3d00b6c1a9b862621c30fc74d4f2abfc62bcbdee631ed3febd31e7edbdf6252c'
      || !/^[A-Za-z0-9._/-]+$/u.test(profile.build?.dockerfile ?? '')
      || !/^[A-Za-z0-9._-]+$/u.test(profile.build?.dockerTarget ?? '')) fail('BUILD_PROFILE_INVALID')
    const parsed = parseGsUri(sourceObject.ref.uri, profile.artifact.releaseBucket, 'source')
    const tag = `${profile.artifact.uri}:release-${intent.sourceRevision}`
    // OCI version identifies the built source; releaseId stays in attempt receipts.
    const args = ['build', '--pull=false', '--no-cache', '--file', profile.build.dockerfile, '--target', profile.build.dockerTarget, '--build-arg', `SOURCE_REVISION=${intent.sourceRevision}`, '--build-arg', `SOURCE_TREE=${intent.sourceSha256}`, '--build-arg', 'SOURCE_CREATED_AT=1970-01-01T00:00:00Z', '--build-arg', `SOURCE_VERSION=${intent.sourceRevision}`, '--build-arg', 'SOURCE_STATE=frozen', '--tag', tag, '.']
    const body = {
      source: { storageSource: { bucket: parsed.bucket, object: parsed.object, generation: String(sourceObject.metadata.generation) } },
      steps: [{ name: profile.build.dockerBuilderImage, dir: 'source', args }],
      images: [tag], timeout: '1800s', queueTtl: '300s',
      logsBucket: `gs://${profile.artifact.releaseBucket}/logs/cloud-build`,
      serviceAccount: `projects/${profile.target.projectId}/serviceAccounts/${profile.identities.builder}`,
      options: { logging: 'GCS_ONLY', logStreamingOption: 'STREAM_OFF', requestedVerifyOption: 'VERIFIED' },
    }
    const buildInputSha256 = sha256(canonicalize({ ownerApplicationId: profile.application.id,
      sourceArchiveSha256: sourceObject.ref.sha256, request: body }))
    const inputTag = `owner-build-${buildInputSha256}`
    body.tags = ['dev-012', profile.application.id, inputTag, intent.releaseId.toLowerCase()]
    const endpoint = `https://cloudbuild.googleapis.com/v1/projects/${profile.target.projectId}/locations/${profile.target.region}/builds`
    const assertBuildInputs = build => {
      const step = build?.steps?.[0]
      const storage = build?.source?.storageSource
      const submissions = (build?.tags ?? []).filter(value => value.startsWith('owner-submission-'))
      if (!/^[a-f0-9]{8}-[a-f0-9-]{27}$/u.test(build?.id ?? '')
        || build.projectId !== profile.target.projectId || build.serviceAccount !== body.serviceAccount
        || build.steps?.length !== 1 || step?.name !== body.steps[0].name || step.dir !== 'source'
        || canonicalize(step.args) !== canonicalize(args) || step.entrypoint || step.script
        || (step.env?.length ?? 0) || (step.secretEnv?.length ?? 0) || (step.volumes?.length ?? 0)
        || step.automapSubstitutions === true || build.availableSecrets || build.secrets?.length
        || Object.keys(build.substitutions ?? {}).length || build.options?.pool?.name
        || (build.options?.env?.length ?? 0) || (build.options?.secretEnv?.length ?? 0)
        || (build.options?.volumes?.length ?? 0) || build.options?.automapSubstitutions === true
        || build.options?.requestedVerifyOption !== 'VERIFIED'
        || build.options?.logging !== 'GCS_ONLY' || build.options?.logStreamingOption !== 'STREAM_OFF'
        || build.timeout !== body.timeout || build.queueTtl !== body.queueTtl
        || build.logsBucket !== body.logsBucket || canonicalize(build.images) !== canonicalize(body.images)
        || submissions.length !== 1 || !/^owner-submission-[1-3]$/u.test(submissions[0])
        || !build.tags?.includes(inputTag) || storage?.bucket !== parsed.bucket || storage.object !== parsed.object
        || String(storage.generation) !== String(sourceObject.metadata.generation)) fail('BUILD_REUSE_INPUT_MISMATCH')
    }
    const findBuilds = async () => {
      const query = new URLSearchParams({ pageSize: '4', filter: `tags="${inputTag}"` })
      const result = await request(`${endpoint}?${query}`)
      if (result.nextPageToken || (result.builds?.length ?? 0) > 3) fail('BUILD_RETRY_LIMIT')
      const matches = result.builds ?? []
      for (const build of matches) assertBuildInputs(build)
      if (new Set(matches.map(build => build.id)).size !== matches.length
        || new Set(matches.map(build => build.tags.find(value => value.startsWith('owner-submission-')))).size !== matches.length) fail('BUILD_REUSE_CARDINALITY_INVALID')
      return matches
    }
    const matches = await findBuilds()
    const successful = matches.filter(build => build.status === 'SUCCESS')
    const active = matches.filter(build => ['QUEUED', 'WORKING', 'PENDING'].includes(build.status))
    if (successful.length > 1 || active.length > 1 || (successful.length && active.length)) fail('BUILD_REUSE_CARDINALITY_INVALID')
    let build = successful[0] ?? active[0] ?? null
    let reused = Boolean(build)
    if (!build) {
      if (reuseOnly) fail('BUILD_REUSE_NOT_FOUND')
      // Only provider internal/queue-expiry failures are automatic retries, at most 3 submissions.
      if (matches.some(item => !['INTERNAL_ERROR', 'EXPIRED'].includes(item.status))) fail('BUILD_RETRY_REQUIRES_INPUT_FIX', matches.map(item => `${item.id}/${item.status}`).join(','))
      let submission = 1
      // Definite rejected POSTs never created a build; count them toward the same retry bound.
      for (; submission <= 3; submission += 1) {
        if (matches.some(item => item.tags.includes(`owner-submission-${submission}`))) continue
        const rejectionUri = `gs://${profile.artifact.releaseBucket}/receipts/build-inputs/${buildInputSha256}/submission-${submission}-rejected.json`
        let rejection
        try { rejection = await readBytes(rejectionUri) } catch (error) {
          if (!(error instanceof OwnerReleaseError) || error.code !== 'MISSING') throw error
          break
        }
        let value
        try { value = JSON.parse(rejection.bytes.toString('utf8')) } catch { fail('BUILD_SUBMISSION_FENCE_INVALID') }
        const expectedClaim = { schemaVersion: 'jenfu.dev012.build-submission.v1', ownerApplicationId: profile.application.id,
          buildInputSha256, sourceArchiveSha256: sourceObject.ref.sha256, submission, inputTag }
        const claimBytes = await readBytes(rejectionUri.replace('-rejected.json', '.json'))
        if (!claimBytes.bytes.equals(Buffer.from(`${canonicalize(expectedClaim)}\n`, 'utf8'))
          || value.schemaVersion !== 'jenfu.dev012.build-submission-rejected.v1'
          || value.claimSha256 !== claimBytes.ref.sha256 || value.buildInputSha256 !== buildInputSha256
          || !['400', '401', '403', '429'].includes(value.httpStatus)) fail('BUILD_SUBMISSION_FENCE_INVALID')
      }
      if (submission > 3) fail('BUILD_RETRY_LIMIT')
      const claimUri = `gs://${profile.artifact.releaseBucket}/receipts/build-inputs/${buildInputSha256}/submission-${submission}.json`
      const claim = { schemaVersion: 'jenfu.dev012.build-submission.v1', ownerApplicationId: profile.application.id,
        buildInputSha256, sourceArchiveSha256: sourceObject.ref.sha256, submission, inputTag }
      let existingClaim = null
      try { existingClaim = await readBytes(claimUri) } catch (error) {
        if (!(error instanceof OwnerReleaseError) || error.code !== 'MISSING') throw error
      }
      if (existingClaim) {
        if (!existingClaim.bytes.equals(Buffer.from(`${canonicalize(claim)}\n`, 'utf8'))) fail('BUILD_SUBMISSION_FENCE_INVALID')
        // A prior write may still become visible. Never interpret one empty list as failed submission.
        for (let attempt = 0; attempt < 3 && !build; attempt += 1) {
          if (Date.now() >= Date.parse(deadlineAt)) fail('OPERATION_TIMEOUT')
          await sleep(1000 * (attempt + 1))
          const readback = await findBuilds()
          const newMatches = readback.filter(item => !matches.some(previous => previous.id === item.id))
          if (newMatches.length > 1) fail('BUILD_REUSE_CARDINALITY_INVALID')
          build = newMatches[0] ?? null
        }
        if (!build) fail('BUILD_SUBMISSION_OUTCOME_UNRESOLVED', claimUri)
        reused = true
      } else {
        if (matches.length) await sleep(1000 * submission)
        if (Date.now() >= Date.parse(deadlineAt)) fail('OPERATION_TIMEOUT')
        const fence = await putJson(claimUri, claim, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
        if (fence.reused) fail('BUILD_SUBMISSION_OUTCOME_UNRESOLVED', claimUri)
        body.tags.push(`owner-submission-${submission}`)
        // On an unknown POST outcome the durable fence survives; the next call only reads back.
        let operation
        try {
          operation = await request(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        } catch (error) {
          if (error instanceof OwnerReleaseError && ['400', '401', '403', '429'].includes(error.detail)
            && ['PROVIDER_REQUEST_FAILED', 'AUTH_REQUIRED', 'DENIED', 'QUOTA_OR_RATE_LIMIT'].includes(error.code)) {
            await putJson(claimUri.replace('.json', '-rejected.json'), { schemaVersion: 'jenfu.dev012.build-submission-rejected.v1',
              buildInputSha256, claimSha256: fence.ref.sha256, httpStatus: error.detail }, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
          }
          throw error
        }
        build = await waitBuild(operation, deadlineAt, profile.target.projectId, profile.target.region)
      }
    }
    if (['QUEUED', 'WORKING', 'PENDING'].includes(build.status)) {
      build = await waitBuild({ name: `${endpoint}/${build.id}`, metadata: { build: { id: build.id } } }, deadlineAt, profile.target.projectId, profile.target.region)
    }
    assertBuildInputs(build)
    if (build.status !== 'SUCCESS') fail('BUILD_EXECUTION_FAILED', `${build.id}/${build.status}`)
    const result = build.results?.images?.find(row => row.name === tag)
    if (build.results?.images?.length !== 1 || build.sourceProvenance?.resolvedStorageSource?.bucket !== parsed.bucket
      || build.sourceProvenance?.resolvedStorageSource?.object !== parsed.object
      || String(build.sourceProvenance?.resolvedStorageSource?.generation) !== String(sourceObject.metadata.generation)
      || !/^sha256:[a-f0-9]{64}$/u.test(result?.digest ?? '')) fail('BUILD_READBACK_MISMATCH')
    return { build, request: body, tag, artifactDigest: `${profile.artifact.uri}@${result.digest}`, buildInputSha256,
      reused, disposition: reused ? 'REUSED_PROVIDER_BUILD' : 'BUILT', sourceArchiveSha256: sourceObject.ref.sha256 }
  }

  async function readArtifactImage(profile, artifactDigest) {
    if (!artifactDigest.startsWith(`${profile.artifact.uri}@sha256:`)) fail('ARTIFACT_OWNER_MISMATCH')
    const parent = `projects/${profile.target.projectId}/locations/${profile.target.region}/repositories/${profile.artifact.repository}`
    let pageToken = ''
    for (let page = 0; page < 20; page += 1) {
      const query = new URLSearchParams({ pageSize: '100' })
      if (pageToken) query.set('pageToken', pageToken)
      const response = await request(`https://artifactregistry.googleapis.com/v1/${parent}/dockerImages?${query}`)
      const found = (response.dockerImages ?? []).find((row) => row.uri === artifactDigest)
      if (found) return found
      pageToken = response.nextPageToken ?? ''
      if (!pageToken) break
    }
    fail('ARTIFACT_READBACK_MISSING')
  }

  async function listOccurrences(profile, artifactDigest) {
    const resourceUrl = `https://${artifactDigest}`
    const occurrences = []
    for (const kind of ['BUILD', 'DISCOVERY', 'SBOM_REFERENCE', 'VULNERABILITY']) {
      let pageToken = ''
      for (let page = 0; page < 20; page += 1) {
        const query = new URLSearchParams({ filter: `kind=\"${kind}\" AND resourceUrl=\"${resourceUrl}\"`, pageSize: '100' })
        if (pageToken) query.set('pageToken', pageToken)
        const response = await request(`https://containeranalysis.googleapis.com/v1/projects/${profile.target.projectId}/occurrences?${query}`)
        const rows = response.occurrences ?? []
        if (rows.some((row) => row.kind !== kind || row.resourceUri !== resourceUrl)) fail('ARTIFACT_OCCURRENCE_SCOPE_MISMATCH')
        occurrences.push(...rows)
        pageToken = response.nextPageToken ?? ''
        if (!pageToken) break
        if (page === 19) fail('ARTIFACT_OCCURRENCE_PAGE_LIMIT')
      }
    }
    return { resourceUrl, occurrences }
  }

  async function exportSbom(profile, artifactDigest) {
    const resourceUrl = `https://${artifactDigest}`
    const resourceName = `projects/${profile.target.projectId}/locations/${profile.target.region}/resources/${resourceUrl}`
    const response = await request(`https://containeranalysis.googleapis.com/v1beta1/${resourceName}:exportSBOM`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    if (!new RegExp(`^projects/${profile.target.projectId}/locations/${profile.target.region}/occurrences/[^/]+$`, 'u').test(response?.discoveryOccurrenceId ?? '')) fail('SBOM_EXPORT_READBACK_MISMATCH')
    return { resourceUrl, discoveryOccurrenceId: response.discoveryOccurrenceId }
  }

  async function waitArtifactEvidence({ profile, sourceRevision, artifactDigest, deadlineAt, requireActiveAnalysis = false }) {
    if (!Number.isFinite(Date.parse(deadlineAt))) fail('OPERATION_OR_DEADLINE_INVALID')
    let sbomExport = null
    let exportAttempts = 0
    let last = null
    const assessments = new Map()
    while (Date.now() < Date.parse(deadlineAt)) {
      last = await listOccurrences(profile, artifactDigest)
      const build = last.occurrences.filter((row) => row.kind === 'BUILD')
      const discoveries = last.occurrences.filter((row) => row.kind === 'DISCOVERY')
      const sbom = last.occurrences.filter((row) => row.kind === 'SBOM_REFERENCE')
      const vulnerabilities = last.occurrences.filter((row) => row.kind === 'VULNERABILITY')
      const failed = discoveries.filter((row) => ['FINISHED_FAILED', 'FINISHED_UNSUPPORTED', 'ANALYSIS_ERROR'].includes(row.discovery?.analysisStatus))
      const complete = discoveries.filter((row) => row.discovery?.analysisStatus === 'FINISHED_SUCCESS')
      if (requireActiveAnalysis && complete.length && !complete.some(row => row.discovery?.continuousAnalysis === 'ACTIVE' && !row.discovery?.archiveTime)) fail('ARTIFACT_ANALYSIS_REFRESH_REQUIRED')
      const blocking = vulnerabilities.filter((row) => ['HIGH', 'CRITICAL'].includes(row.vulnerability?.effectiveSeverity ?? row.vulnerability?.severity))
      if (failed.length || blocking.some(row => !gccPbdsOccurrenceMatches(row) && !gccAlignedNewOccurrenceMatches(row))) fail('ARTIFACT_POLICY_FAILED')
      const needed = [...new Set(blocking.map(row => gccPbdsOccurrenceMatches(row) ? GCC_PBDS_CVE : GCC_ALIGNED_NEW_CVE))]
      const missing = needed.filter(cve => !assessments.has(cve))
      if (missing.length && complete.length) {
        for (const result of await assessGccApplicability(profile, sourceRevision, artifactDigest, deadlineAt, missing)) assessments.set(result.cve, result)
      }
      if (complete.length && !sbomExport) {
        try {
          sbomExport = await exportSbom(profile, artifactDigest)
        } catch (error) {
          if (!(error instanceof OwnerReleaseError) || error.code !== 'PROVIDER_REQUEST_FAILED' || error.detail !== '400' || exportAttempts >= 23) throw error
          exportAttempts += 1
          await sleep(5000)
          continue
        }
      }
      if (build.length && complete.length && sbomExport && sbom.length && needed.every(cve => assessments.has(cve))) return { resourceUrl: last.resourceUrl, buildOccurrenceNames: build.map((row) => row.name).sort(), discoveryOccurrenceNames: complete.map((row) => row.name).sort(), sbomOccurrenceNames: sbom.map((row) => row.name).sort(), vulnerabilityCount: vulnerabilities.length, rawHighOrCriticalVulnerabilityCount: blocking.length, blockingVulnerabilityCount: 0, notAffectedAssessments: needed.map(cve => assessments.get(cve)), sbomExport, observedAt: now(), status: 'PASS' }
      await sleep(5000)
    }
    fail('ARTIFACT_ANALYSIS_TIMEOUT', String(last?.occurrences?.length ?? 0))
  }

  async function assessGccApplicability(profile, sourceRevision, artifactDigest, deadlineAt, cves) {
    // Policies come only from reviewed owner source, never CLI/env or arbitrary VEX.
    const aligned = cves.includes(GCC_ALIGNED_NEW_CVE)
    if (!artifactDigest.startsWith(`${profile.artifact.uri}@sha256:`) || !H64.test(artifactDigest.split('@sha256:')[1] ?? '')
      || (aligned && !H40.test(sourceRevision ?? ''))) fail('ARTIFACT_POLICY_FAILED')
    const inputs = []
    for (const cve of cves) {
      const policy = cve === GCC_PBDS_CVE ? readGccApplicabilityPolicy(profile) : readAlignedNewApplicabilityPolicy(profile)
      inputs.push({ cve, policy, assessment: await readJson(policy.assessmentRef, profile.artifact.releaseBucket) })
    }
    const nativeInventoryProgram = readNativeInventoryProgram()
    const loaderProgram = aligned ? readAlignedNewInspectionProgram() : null
    if (!profile.build.dockerBuilderImage?.includes('@sha256:')) fail('GCC_APPLICABILITY_INSPECTION_FAILED')
    const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`
    const image = quote(artifactDigest)
    let command = `set -euo pipefail\ndocker pull ${image}\ndocker image inspect --format 'DEV015_IMAGE_USER={{.Config.User}}' ${image}\ndocker run --rm --network=none --read-only --cap-drop=ALL --cap-add=DAC_READ_SEARCH --user=0:0 --entrypoint=/nodejs/bin/node ${image} -e ${quote(nativeInventoryProgram)}\n`
    if (aligned) {
      const run = `docker run --rm --network=none --read-only --cap-drop=ALL --memory=512m --pids-limit=32 --user=65532:65532 --entrypoint=/nodejs/bin/node`
      command += `docker image inspect --format '{{json .Config}}' ${image} | ${run} -i ${image} -e ${quote(loaderProgram)} -- --image-config\n${run} ${image} -e ${quote(loaderProgram)}\n`
    }
    // Literal argv chunks keep Cloud Build's per-argument limit without changing
    // any script bytes. No host mount, app network, schema or business data access.
    const parts = Array.from({ length: Math.ceil(command.length / 4000) }, (_, i) => command.slice(i * 4000, (i + 1) * 4000))
    if (parts.join('') !== command || parts.some(part => Buffer.byteLength(part) > 10000)) fail('GCC_APPLICABILITY_INSPECTION_FAILED')
    const args = ['-c', 'exec bash -eu -c "$(printf \'%s\' "$@")"', 'gcc-applicability', ...parts]
    const body = { steps: [{ name: profile.build.dockerBuilderImage, entrypoint: 'bash', args }], timeout: '600s', queueTtl: '300s', logsBucket: `gs://${profile.artifact.releaseBucket}/logs/cloud-build`, serviceAccount: `projects/${profile.target.projectId}/serviceAccounts/${profile.identities.builder}`, options: { logging: 'GCS_ONLY', logStreamingOption: 'STREAM_OFF' }, tags: ['dev-015', profile.application.id, 'gcc-applicability'] }
    const operation = await request(`https://cloudbuild.googleapis.com/v1/projects/${profile.target.projectId}/locations/${profile.target.region}/builds`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const inspection = await waitBuild(operation, deadlineAt, profile.target.projectId, profile.target.region)
    if (inspection.status !== 'SUCCESS' || inspection.projectId !== profile.target.projectId || inspection.serviceAccount !== body.serviceAccount
      || inspection.steps?.length !== 1 || canonicalize({ name: inspection.steps[0].name, entrypoint: inspection.steps[0].entrypoint, args: inspection.steps[0].args }) !== canonicalize(body.steps[0])) fail('GCC_APPLICABILITY_INSPECTION_FAILED')
    const log = await readBytes(`gs://${profile.artifact.releaseBucket}/logs/cloud-build/log-${inspection.id}.txt`, { prefixes: ['logs'] })
    const readMarker = marker => {
      const lines = log.bytes.toString('utf8').split('\n').filter(line => line.startsWith(marker))
      if (lines.length !== 1) fail('GCC_APPLICABILITY_INSPECTION_FAILED')
      return lines[0].slice(marker.length).trim()
    }
    if (readMarker('DEV015_IMAGE_USER=') !== '65532:65532') fail('GCC_APPLICABILITY_INSPECTION_FAILED')
    const inventory = JSON.parse(readMarker('DEV015_NATIVE_INVENTORY='))
    inventory.runtimeUser = '65532:65532'
    const imageConfig = aligned ? JSON.parse(readMarker('DEV015_ALIGNED_IMAGE_CONFIG=')) : null
    const loader = aligned ? JSON.parse(readMarker('DEV015_ALIGNED_LOADER=')) : null
    return inputs.map(({ cve, policy, assessment }) => {
      if (cve === GCC_PBDS_CVE) assertGccApplicabilityAssessment(policy, assessment.value, inventory)
      else assertAlignedNewApplicabilityAssessment(policy, assessment.value, inventory, imageConfig, loader)
      return { cve, state: 'NOT_AFFECTED', justification: policy.justification, artifactDigest,
        ...(H40.test(sourceRevision ?? '') ? { sourceRevision } : {}),
        nativeCodeFingerprint: policy.nativeCodeFingerprint, assessmentRef: assessment.ref,
        inspectionBuildId: inspection.id, inspectionLogRef: log.ref, inspectionProgramSha256: sha256(nativeInventoryProgram),
        ...(cve === GCC_ALIGNED_NEW_CVE ? { loaderClosureFingerprint: policy.loaderClosureFingerprint, loaderInspectionProgramSha256: sha256(loaderProgram) } : {}),
        applicationUser: inventory.runtimeUser, inspectorUser: `${inventory.uid}:${inventory.gid}`, observedAt: now() }
    })
  }

  async function runHttpSuite({ origin, suite, expectedRevision, expectedArtifactDigest, environment = process.env }) {
    const base = new URL(origin)
    if (base.protocol !== 'https:') fail('HTTP_SUITE_ORIGIN_INVALID')
    const observations = []
    for (const probe of suite?.probes ?? []) {
      const url = new URL(probe.path, base)
      if (url.origin !== base.origin) fail('HTTP_SUITE_REDIRECT_SCOPE_INVALID')
      const headers = {}
      for (const [name, binding] of Object.entries(probe.headers ?? {})) {
        if (!binding?.environmentName || typeof environment[binding.environmentName] !== 'string') fail('HTTP_SUITE_CREDENTIAL_MISSING', binding?.environmentName)
        headers[name] = environment[binding.environmentName]
      }
      const response = await fetchImpl(url, { method: probe.method ?? 'GET', headers, redirect: 'manual', body: probe.body ? JSON.stringify(probe.body) : undefined, signal: AbortSignal.timeout(probe.timeoutMs ?? 20_000) })
      if (response.status !== probe.expectedStatus || response.headers.get('location')) fail('HTTP_SUITE_PROBE_FAILED', probe.id)
      const observedRevision = response.headers.get('x-jenfu-revision')
      const observedArtifact = response.headers.get('x-jenfu-artifact-digest')
      if (probe.requireProvenance !== false && (observedRevision !== expectedRevision || observedArtifact !== expectedArtifactDigest)) fail('HTTP_SUITE_PROVENANCE_MISMATCH', probe.id)
      observations.push({ id: probe.id, status: response.status, revision: observedRevision, artifactDigest: observedArtifact })
    }
    if (!suite?.probes?.length) fail('HTTP_SUITE_EMPTY')
    return { origin: base.origin, observations, status: 'PASS', observedAt: now() }
  }

  async function runAuthenticatedSmoke({ profile, origin, environment = process.env }) {
    const definition = profile.verification
    const base = new URL(origin)
    const sessionOrigin = new URL(profile.target?.canonicalOrigin ?? base.origin).origin
    if (base.protocol !== 'https:' || !definition?.refreshTokenEnvironmentName || !definition?.firebaseApiKeyEnvironmentName || !Array.isArray(definition.authenticatedProbes) || !Array.isArray(definition.negativeProbes)) fail('AUTH_SMOKE_PROFILE_INVALID')
    const refreshToken = environment[definition.refreshTokenEnvironmentName]
    const firebaseApiKey = environment[definition.firebaseApiKeyEnvironmentName]
    if (typeof refreshToken !== 'string' || refreshToken.length < 20 || refreshToken.length > 4096) fail('HTTP_SUITE_CREDENTIAL_MISSING', definition.refreshTokenEnvironmentName)
    if (typeof firebaseApiKey !== 'string' || !/^[A-Za-z0-9_-]{20,256}$/u.test(firebaseApiKey)) fail('HTTP_SUITE_CREDENTIAL_MISSING', definition.firebaseApiKeyEnvironmentName)
    let tokenResponse
    try {
      tokenResponse = await fetchImpl(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(firebaseApiKey)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      })
    } catch (error) {
      fail('AUTH_SMOKE_TOKEN_REFRESH_FAILED', error?.name ?? 'network')
    }
    if (!tokenResponse.ok) fail('AUTH_SMOKE_TOKEN_REFRESH_FAILED', String(tokenResponse.status))
    const tokenValue = await tokenResponse.json()
    const idToken = tokenValue?.id_token
    const expiresIn = Number(tokenValue?.expires_in)
    if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 16384 || !Number.isFinite(expiresIn) || expiresIn < 300) fail('AUTH_SMOKE_TOKEN_REFRESH_INVALID')
    if (definition.sessionMode === 'PLATFORM_SSO_V2') {
      return runOrgmasterPrincipalSsoSmoke({
        fetchImpl, brokerOrigin: definition.brokerOrigin, appOrigin: base.origin, canonicalOrigin: sessionOrigin, idToken,
        tokenExpiresInSeconds: expiresIn, mePath: definition.mePath, logoutPath: definition.logoutPath,
        authenticatedProbes: definition.authenticatedProbes, negativeProbes: definition.negativeProbes, now,
      })
    }
    const call = async (path, options = {}) => {
      const url = new URL(path, base)
      if (url.origin !== base.origin) fail('HTTP_SUITE_REDIRECT_SCOPE_INVALID')
      const response = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...options })
      if (response.headers.get('location')) fail('HTTP_SUITE_PROBE_FAILED', path)
      return response
    }
    const observations = []
    let response = await call(definition.authModePath)
    if (response.status !== 200) fail('AUTH_SMOKE_MODE_FAILED')
    observations.push({ id: 'auth-mode', status: response.status })
    response = await call(definition.sessionPath, { method: 'POST', headers: { origin: sessionOrigin, 'content-type': 'application/json' }, body: JSON.stringify({ idToken }) })
    const setCookie = response.headers.get('set-cookie')
    if (response.status !== 200 || !setCookie) fail('AUTH_SMOKE_SESSION_FAILED', String(response.status))
    const cookie = setCookie.split(';', 1)[0]
    observations.push({ id: 'session-create', status: response.status })
    response = await call(definition.mePath, { headers: { cookie } })
    if (response.status !== 200) fail('AUTH_SMOKE_RELOAD_FAILED', String(response.status))
    observations.push({ id: 'session-reload', status: response.status })
    for (const probe of definition.authenticatedProbes) {
      response = await call(probe.path, { method: probe.method ?? 'GET', headers: { cookie, ...(probe.body ? { 'content-type': 'application/json' } : {}) }, body: probe.body ? JSON.stringify(probe.body) : undefined })
      if (response.status !== probe.expectedStatus) fail('HTTP_SUITE_PROBE_FAILED', probe.id)
      observations.push({ id: probe.id, status: response.status })
    }
    for (const probe of definition.negativeProbes) {
      response = await call(probe.path, { method: probe.method ?? 'GET', headers: probe.body ? { 'content-type': 'application/json' } : {}, body: probe.body ? JSON.stringify(probe.body) : undefined })
      if (response.status !== probe.expectedStatus) fail('HTTP_SUITE_PROBE_FAILED', probe.id)
      observations.push({ id: probe.id, status: response.status })
    }
    response = await call(definition.logoutPath, { method: 'POST', headers: { origin: sessionOrigin, cookie, 'content-type': 'application/json' }, body: '{}' })
    if (response.status !== 200) fail('AUTH_SMOKE_LOGOUT_FAILED')
    response = await call(definition.mePath, { headers: { cookie } })
    if (response.status !== 401) fail('AUTH_SMOKE_REVOCATION_FAILED')
    observations.push({ id: 'session-revoked', status: response.status })
    return { origin: base.origin, tokenSource: 'FIREBASE_REFRESH_TOKEN', tokenExpiresInSeconds: expiresIn, observations, status: 'PASS', observedAt: now() }
  }

  async function runInternalCandidateSmoke({ profile, origin, candidateTag, candidateRevision, artifactDigest, deadlineAt, environment = process.env }) {
    const definition = profile.verification
    const base = new URL(origin)
    const firebaseApiKey = environment[definition?.firebaseApiKeyEnvironmentName]
    if (
      !['WORKFLOWS_INTERNAL_OIDC_V1', 'WORKFLOWS_INTERNAL_OIDC_V2_PRINCIPAL_SSO'].includes(definition?.candidateSmokeMode) ||
      !/^[a-z][a-z0-9-]{2,62}$/u.test(definition?.candidateWorkflowName ?? '') ||
      !/^[a-z][a-z0-9-]{2,254}$/u.test(definition?.candidateRefreshTokenSecretId ?? '') ||
      base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.hash ||
      !/^candidate-[a-f0-9]{12}$/u.test(candidateTag ?? '') ||
      candidateRevision !== `${profile.target.serviceName}-${candidateTag.slice('candidate-'.length)}` ||
      !artifactDigest?.startsWith(`${profile.artifact.uri}@sha256:`) ||
      typeof firebaseApiKey !== 'string' || !/^[A-Za-z0-9_-]{20,256}$/u.test(firebaseApiKey) ||
      !Number.isFinite(Date.parse(deadlineAt))
    ) fail('INTERNAL_CANDIDATE_SMOKE_PROFILE_INVALID')
    const service = await getService(profile)
    const legacyServiceOrigin = exactOrigin(service?.uri, 'INTERNAL_CANDIDATE_SMOKE_SERVICE_URI_INVALID')
    if (!legacyServiceOrigin.hostname.startsWith(`${profile.target.serviceName}-`) || !legacyServiceOrigin.hostname.endsWith('.a.run.app')) fail('INTERNAL_CANDIDATE_SMOKE_SERVICE_URI_INVALID')
    const workflowCandidateOrigin = `https://${candidateTag}---${legacyServiceOrigin.hostname}`
    const workflow = `projects/${profile.target.projectId}/locations/${profile.target.region}/workflows/${definition.candidateWorkflowName}`
    let execution = await request(`https://workflowexecutions.googleapis.com/v1/${workflow}/executions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ argument: JSON.stringify({
        ownerApplicationId: profile.application.id,
        candidateOrigin: workflowCandidateOrigin,
        candidateTag,
        candidateRevision,
        artifactDigest,
        canonicalOrigin: profile.target.canonicalOrigin,
        firebaseApiKey,
      }) }),
    })
    const executionName = /^projects\/([^/]+)\/locations\/([^/]+)\/workflows\/([^/]+)\/executions\/([a-z0-9-]+)$/u.exec(execution?.name ?? '')
    if (!executionName || ![profile.target.projectId, String(profile.target.projectNumber)].includes(executionName[1]) || executionName[2] !== profile.target.region || executionName[3] !== definition.candidateWorkflowName) fail('INTERNAL_CANDIDATE_SMOKE_EXECUTION_INVALID')
    while (execution.state === 'ACTIVE') {
      if (Date.now() >= Date.parse(deadlineAt)) fail('INTERNAL_CANDIDATE_SMOKE_TIMEOUT')
      await sleep(1000)
      execution = await request(`https://workflowexecutions.googleapis.com/v1/${execution.name}`)
    }
    if (execution.state !== 'SUCCEEDED' || typeof execution.result !== 'string') fail('INTERNAL_CANDIDATE_SMOKE_FAILED', execution.state ?? 'unknown')
    let result
    try { result = JSON.parse(execution.result) } catch { fail('INTERNAL_CANDIDATE_SMOKE_RESULT_INVALID') }
    const orgmasterObservations = profile.application.id === 'orgmaster' ? [
      ['auth-mode', 200], ['platform-principal-session', 200],
      ['orgmaster-sso-start', 303], ['orgmaster-sso-authorize', 303], ['orgmaster-sso-callback', 303],
      ['session-reload', 200], ['authenticated-probe', 200], ['governance-session', 200],
      ['managed-identity-read', 200], ['governance-unauthenticated', 401],
      ['managed-identity-unauthenticated', 401], ['unauthenticated-probe', 401],
      ['session-revoked', 401],
    ] : null
    if (
      result?.schemaVersion !== (profile.application.id === 'orgmaster' ? 'jenfu.dev015.internal-candidate-principal-smoke.v2' : 'jenfu.dev012.internal-candidate-smoke.v1') ||
      result.ownerApplicationId !== profile.application.id ||
      result.candidateRevision !== candidateRevision ||
      result.artifactDigest !== artifactDigest ||
      result.tokenSource !== 'SECRET_MANAGER_EXACT_VERSION' ||
      result.status !== 'PASS' ||
      !Array.isArray(result.observations) ||
      (orgmasterObservations
        ? (result.observations.length !== orgmasterObservations.length ||
          result.observations.some((row, index) => row?.id !== orgmasterObservations[index][0] || row.status !== orgmasterObservations[index][1]))
        : (result.observations.length !== 6 ||
          result.observations.some((row) => !row?.id || !Number.isInteger(Number(row.status))))) ||
      /refreshToken|idToken|sessionCookie|firebaseApiKey/iu.test(JSON.stringify(result))
    ) fail('INTERNAL_CANDIDATE_SMOKE_RESULT_INVALID')
    return { ...result, origin: base.origin, executionName: execution.name, observedAt: now() }
  }

  async function publishIncident(profile, event) {
    const topic = `${profile.application.id === 'ai-pdm' ? 'aipdm' : profile.application.id}-prod-release-incident`
    return request(`https://pubsub.googleapis.com/v1/projects/${profile.target.projectId}/topics/${topic}:publish`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ data: Buffer.from(canonicalize(event)).toString('base64'), attributes: { ownerApplicationId: profile.application.id } }] }) })
  }

  const verifyDbFreeCapacityAdmission=input=>verifySixSystemCapacityAdmission({...input,transport:{request,readJson,getRevision},now:new Date(now())})
  return { verifyDbFreeCapacityAdmission, request, readControllerImageResolution, readOwnerRun, readBytes, readJson, putBytes, putJson, waitBuild, getService, assertServiceSettled, getRevision, assertRevisionReady, patchService, createCandidate, candidateOrigin, entrypointSnapshot, assertCanonicalEntrypoint, configureEntrypoint, restoreEntrypoint, effectiveRevision, setTraffic, activatePrincipalOnly, quiescePrincipalOnly, restorePrincipalOnlyMaintenance, removeCandidateTag, runMigrationJob, createBuild, readArtifactImage, listOccurrences, exportSbom, waitArtifactEvidence, runHttpSuite, runAuthenticatedSmoke, runInternalCandidateSmoke, publishIncident, now }
}

export function stageReceipt({ profile, intent, stage, previousReceiptRef = null, facts, observedAt }) {
  const core = {
    schemaVersion: 'jenfu.dev012.stage-receipt.v1',
    ownerApplicationId: profile.application.id,
    releaseId: intent.releaseId,
    sourceRevision: intent.sourceRevision,
    stage,
    previousReceiptRef,
    facts,
    observedAt,
    status: 'PASS',
  }
  return { ...core, receiptSha256: sha256(canonicalize(core)) }
}

export function assertPassReceipt(value, ownerApplicationId, sourceRevision) {
  if (value?.status !== 'PASS' || value.ownerApplicationId !== ownerApplicationId || value.sourceRevision !== sourceRevision) fail('RECEIPT_JOIN_INVALID')
  return value
}

export { canonicalize, sha256 }
