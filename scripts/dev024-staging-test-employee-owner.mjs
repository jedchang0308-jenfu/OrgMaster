#!/usr/bin/env node
import { resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { GoogleAuth } from 'google-auth-library'
import pg from 'pg'
import { createStagingTestEmployeeOwner, STAGING_TEST_EMPLOYEE_TARGET } from '../server/orgmasterStagingTestEmployeeOwner.ts'
import { createFirebaseIdentityProvider } from '../server/orgmasterFirebaseIdentityProvider.ts'
import { createGoogleDirectoryAuthPort, createGoogleDirectoryReadOnlyPort, readGoogleDirectoryRuntimeConfig } from '../server/orgmasterManagedDirectoryPort.ts'
import { loadStagingTestEmployeeMigration } from './dev024-staging-test-employee-migration.mjs'

function parseArgs(argv) {
  const args = [...argv], allowed = new Set(['--action', '--command-id', '--execute']), values = {}
  while (args.length) {
    const key = args.shift()
    if (!allowed.has(key) || key === '--execute' && values.execute || key !== '--execute' && (!args.length || values[key])) throw new Error('STAGING_TEST_EMPLOYEE_ARGUMENT_INVALID')
    values[key === '--execute' ? 'execute' : key.slice(2)] = key === '--execute' ? true : args.shift()
  }
  if (!['plan', 'stage', 'status'].includes(values.action) || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(values['command-id'] ?? '') ||
      (values.action === 'stage') !== Boolean(values.execute)) throw new Error('STAGING_TEST_EMPLOYEE_ARGUMENT_INVALID')
  return { action: values.action, commandId: values['command-id'], execute: Boolean(values.execute) }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const env = process.env
  if (env.GOOGLE_CLOUD_PROJECT !== STAGING_TEST_EMPLOYEE_TARGET.projectId ||
      env.ORGMASTER_DEPLOYMENT_ENV !== 'staging' || env.ORGMASTER_POSTGRES_DATABASE !== STAGING_TEST_EMPLOYEE_TARGET.database ||
      env.ORGMASTER_POSTGRES_IAM_LOGIN !== STAGING_TEST_EMPLOYEE_TARGET.sessionUser ||
      env.ORGMASTER_DATABASE_ENVIRONMENT_MARKER !== STAGING_TEST_EMPLOYEE_TARGET.marker ||
      Number(env.ORGMASTER_EXPECTED_POSTGRES_VERSION_NUM) !== STAGING_TEST_EMPLOYEE_TARGET.postgresVersionNum ||
      !env.DEV024_STAGING_TEST_EMPLOYEE_POSTGRES_URL) throw new Error('STAGING_TEST_EMPLOYEE_TARGET_INVALID')
  const issuer = env.JENFU_IDENTITY_ISSUER, audience = env.JENFU_IDENTITY_AUDIENCE
  if (issuer !== 'https://securetoken.google.com/jenfu-platform-nonprod' || audience !== STAGING_TEST_EMPLOYEE_TARGET.projectId) throw new Error('STAGING_TEST_EMPLOYEE_IDENTITY_PROVIDER_INVALID')
  const directoryConfig = readGoogleDirectoryRuntimeConfig(env)
  if (!directoryConfig.enabled || directoryConfig.customerId !== STAGING_TEST_EMPLOYEE_TARGET.customerId ||
      !directoryConfig.serviceAccountEmail.endsWith('@jenfu-platform-nonprod.iam.gserviceaccount.com')) throw new Error('STAGING_TEST_EMPLOYEE_DIRECTORY_UNAVAILABLE')

  const database = new pg.Client({ connectionString: env.DEV024_STAGING_TEST_EMPLOYEE_POSTGRES_URL,
    application_name: 'orgmaster-dev024-staging-test-employee-owner', connectionTimeoutMillis: 5000,
    statement_timeout: 15_000, query_timeout: 20_000 })
  try {
    await database.connect()
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] })
    const directory = createGoogleDirectoryReadOnlyPort({ customerId: directoryConfig.customerId,
      domain: directoryConfig.domain, auth: createGoogleDirectoryAuthPort({ ...directoryConfig, sourceAuth: auth }) })
    const { sourceSha256 } = await loadStagingTestEmployeeMigration()
    const identityProvider = createFirebaseIdentityProvider(issuer, audience)
    const owner = createStagingTestEmployeeOwner({ database, directory, identityProvider,
      googleCloudProject: env.GOOGLE_CLOUD_PROJECT, expectedIssuer: issuer, migrationSourceSha256: sourceSha256 })
    const result = options.action === 'plan' ? await owner.plan(options.commandId)
      : options.action === 'status' ? await owner.readReceipt(options.commandId)
        : await owner.stage(options.commandId)
    if (!result) throw new Error('STAGING_TEST_EMPLOYEE_RECEIPT_NOT_FOUND')
    process.stdout.write(JSON.stringify(result) + '\n')
  } finally { await database.end().catch(() => {}) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.execArgv.includes('--experimental-transform-types')) {
    const { spawnSync } = await import('node:child_process')
    const child = spawnSync(process.execPath, ['--experimental-transform-types', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true })
    process.exit(child.status ?? 1)
  }
  main().catch(error => { process.stderr.write(`${error?.code ?? error?.message ?? 'STAGING_TEST_EMPLOYEE_FAILED'}\n`); process.exitCode = 1 })
}

export { parseArgs }
