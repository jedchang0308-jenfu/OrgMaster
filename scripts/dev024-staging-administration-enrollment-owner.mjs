#!/usr/bin/env node
import { resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import pg from 'pg'
import {
  assertStagingAdministrationEnrollmentAction,
  createStagingAdministrationEnrollmentOwner,
  DEV024_STAGING_ENROLLMENT_TARGET as TARGET,
  parseStagingAdministrationEnrollmentOperation,
  parseStagingAdministrationProviderReadback,
} from './lib/dev024-staging-administration-enrollment.mjs'

const IDENTITY_AUDIENCE = 'https://run.googleapis.com/dev024-staging-administration-enrollment'
const OWNER_EMAIL = 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam.gserviceaccount.com'

export function parseArgs(argv) {
  const allowed = new Set(['--action', '--operation-base64', '--operation-sha256',
    '--provider-readback-base64', '--provider-readback-sha256'])
  const values = {}
  while (argv.length) {
    const key = argv.shift()
    if (!allowed.has(key) || values[key] || !argv.length) throw new Error('DEV024_STAGING_ENROLLMENT_ARGUMENT_INVALID')
    values[key] = argv.shift()
  }
  if (!['--action', '--operation-base64', '--operation-sha256'].every(key => values[key]) ||
      !['plan', 'admit', 'status', 'revoke'].includes(values['--action'])) throw new Error('DEV024_STAGING_ENROLLMENT_ARGUMENT_INVALID')
  const requiresProviderReadback = ['plan', 'admit'].includes(values['--action'])
  const hasProviderReadback = Boolean(values['--provider-readback-base64'] && values['--provider-readback-sha256'])
  if (Boolean(values['--provider-readback-base64']) !== Boolean(values['--provider-readback-sha256']) ||
      requiresProviderReadback !== hasProviderReadback) throw new Error('DEV024_STAGING_ENROLLMENT_ARGUMENT_INVALID')
  return { action: values['--action'], operationBase64: values['--operation-base64'], operationSha256: values['--operation-sha256'],
    providerReadbackBase64: values['--provider-readback-base64'], providerReadbackSha256: values['--provider-readback-sha256'] }
}

export function readOwnerSubjectFromMetadataToken(token, { now = Date.now(), audience = IDENTITY_AUDIENCE } = {}) {
  const parts = typeof token === 'string' ? token.split('.') : []
  if (parts.length !== 3) throw new Error('DEV024_STAGING_ENROLLMENT_OWNER_IDENTITY_INVALID')
  let claims
  try { claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) } catch { throw new Error('DEV024_STAGING_ENROLLMENT_OWNER_IDENTITY_INVALID') }
  if (claims.iss !== 'https://accounts.google.com' || claims.aud !== audience || claims.email !== OWNER_EMAIL ||
      claims.email_verified !== true || claims.sub !== TARGET.ownerProviderSubject ||
      !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= now ||
      !Number.isSafeInteger(claims.iat) || claims.iat * 1000 > now + 30_000) throw new Error('DEV024_STAGING_ENROLLMENT_OWNER_IDENTITY_INVALID')
  return claims.sub
}

async function readOwnerSubject() {
  const url = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(IDENTITY_AUDIENCE)}&format=full`
  const response = await fetch(url, { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error('DEV024_STAGING_ENROLLMENT_OWNER_IDENTITY_UNAVAILABLE')
  return readOwnerSubjectFromMetadataToken(await response.text())
}

function assertEnvironment(env, sourceRevision) {
  if (env.GOOGLE_CLOUD_PROJECT !== TARGET.projectId || env.ORGMASTER_DEPLOYMENT_ENV !== 'staging' ||
      env.ORGMASTER_POSTGRES_DATABASE !== TARGET.database || env.ORGMASTER_POSTGRES_IAM_LOGIN !== TARGET.sessionUser ||
      env.ORGMASTER_DATABASE_ENVIRONMENT_MARKER !== TARGET.marker ||
      Number(env.ORGMASTER_EXPECTED_POSTGRES_VERSION_NUM) !== TARGET.postgresVersionNum ||
      env.JENFU_IDENTITY_ISSUER !== TARGET.identityIssuer || env.JENFU_IDENTITY_AUDIENCE !== TARGET.projectId ||
      !env.DEV024_STAGING_ADMIN_ENROLLMENT_POSTGRES_URL || !/^[a-f0-9]{40}$/u.test(sourceRevision ?? '')) {
    throw new Error('DEV024_STAGING_ENROLLMENT_TARGET_INVALID')
  }
}

async function executeAction(owner, operation) {
  const { action, commandId, intent, reason } = operation
  if (action === 'plan') return owner.plan({ commandId, reason })
  if (action === 'admit') return owner.admit(intent)
  if (action === 'status') return owner.status(commandId)
  return owner.revoke(commandId)
}

async function main() {
  const options = parseArgs(process.argv.slice(2)), env = process.env
  const sealed = parseStagingAdministrationEnrollmentOperation(options.operationBase64, options.operationSha256)
  assertStagingAdministrationEnrollmentAction(sealed.operation, options.action)
  assertEnvironment(env, env.DEV024_STAGING_SOURCE_REVISION)
  if (sealed.operation.sourceRevision !== env.DEV024_STAGING_SOURCE_REVISION) throw new Error('DEV024_STAGING_ENROLLMENT_SOURCE_REVISION_MISMATCH')
  const providerReadback = ['plan', 'admit'].includes(options.action)
    ? parseStagingAdministrationProviderReadback(options.providerReadbackBase64, options.providerReadbackSha256).readback
    : undefined
  const providerSubject = await readOwnerSubject()
  const database = new pg.Client({ connectionString: env.DEV024_STAGING_ADMIN_ENROLLMENT_POSTGRES_URL,
    application_name: 'orgmaster-dev024-staging-administration-enrollment-owner', connectionTimeoutMillis: 5000,
    statement_timeout: 15_000, query_timeout: 20_000 })
  try {
    await database.connect()
    const owner = createStagingAdministrationEnrollmentOwner({ database, providerReadback,
      providerSubject, sourceRevision: sealed.operation.sourceRevision })
    const result = await executeAction(owner, sealed.operation)
    process.stdout.write(JSON.stringify({ schemaVersion: 'orgmaster.dev024-staging-administration-enrollment-result.v1',
      action: sealed.operation.action, sourceRevision: sealed.operation.sourceRevision,
      sourceRef: sealed.sourceRef, operationSha256: sealed.inputSha256, result,
      providerReadbackSha256: options.providerReadbackSha256 ?? null,
      humanLoginProven: false }) + '\n')
  } finally { await database.end().catch(() => {}) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.execArgv.includes('--experimental-transform-types')) {
    const { spawnSync } = await import('node:child_process')
    const child = spawnSync(process.execPath, ['--experimental-transform-types', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true })
    process.exit(child.status ?? 1)
  }
  main().catch(error => {
    const code = typeof error?.code === 'string' && /^DEV024_[A-Z0-9_]+$/u.test(error.code) ? error.code :
      typeof error?.message === 'string' && /^DEV024_[A-Z0-9_]+$/u.test(error.message) ? error.message : 'DEV024_STAGING_ENROLLMENT_FAILED'
    process.stderr.write(`${code}\n`)
    process.exitCode = 1
  })
}
