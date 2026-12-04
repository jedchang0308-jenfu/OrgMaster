import path from 'node:path'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'

export const GOOGLE_PROJED_LOCAL_SOURCE = 'db/migrations/local/059_dev021_google_projed_preauthorization.sql'
export const GOOGLE_PROJED_TASK_DIRECTORY = 'C:/Users/user/.codex/worktrees/eab6/OrgMaster/.codex-tmp/dev021-pg'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const fail = code => { throw Object.assign(new Error(code), { code }) }

export function parseGoogleProjedSetupArgs(args, environment = process.env) {
  const result = {}
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]
    if (['--prepare', '--status'].includes(flag)) {
      if (result[flag.slice(2)]) fail('LOCAL_GOOGLE_PROJED_ARGUMENTS_FORBIDDEN')
      result[flag.slice(2)] = true
    } else if (['--config', '--command-id', '--person-command-id', '--source-ref-sha256'].includes(flag)) {
      if (result[flag] !== undefined || !args[i + 1] || args[i + 1].startsWith('--')) fail('LOCAL_GOOGLE_PROJED_ARGUMENTS_FORBIDDEN')
      result[flag] = args[++i]
    } else fail('LOCAL_GOOGLE_PROJED_ARGUMENTS_FORBIDDEN')
  }
  if (!path.isAbsolute(result['--config'] ?? '') || !uuid.test(result['--command-id'] ?? '')
    || !uuid.test(result['--person-command-id'] ?? '') || !/^[a-f0-9]{64}$/u.test(result['--source-ref-sha256'] ?? '')
    || result.prepare && result.status || environment.NODE_ENV === 'production' || environment.K_SERVICE || environment.K_REVISION) {
    fail('LOCAL_GOOGLE_PROJED_ARGUMENTS_FORBIDDEN')
  }
  return result
}

export function validateGoogleProjedSetupConfig(config) {
  let owner, runtime
  try { owner = new URL(config.migratorUrl); runtime = new URL(config.databaseUrl) }
  catch { fail('LOCAL_GOOGLE_PROJED_TARGET_FORBIDDEN') }
  if (config.format !== 'orgmaster.local-host.v1' || config.mode !== 'integrated'
    || !['http://localhost:12010', 'http://127.0.0.1:12010'].includes(config.origin)
    || owner.hostname !== '127.0.0.1' || owner.port !== '53461' || owner.pathname !== '/jenfu_local_shared_daily'
    || !['postgres:', 'postgresql:'].includes(owner.protocol) || owner.search || owner.hash
    || runtime.host !== owner.host || runtime.pathname !== owner.pathname || !runtime.username
    || path.resolve(config.disposableDataDirectory ?? '').toLowerCase() !== path.resolve(GOOGLE_PROJED_TASK_DIRECTORY).toLowerCase()
    || config.environment?.JENFU_FIREBASE_PROJECT_ID !== 'jenfu-platform-nonprod'
    || config.environment?.JENFU_IDENTITY_ISSUER !== 'https://securetoken.google.com/jenfu-platform-nonprod') {
    fail('LOCAL_GOOGLE_PROJED_TARGET_FORBIDDEN')
  }
  return { host: owner.hostname, port: Number(owner.port), database: owner.pathname.slice(1) }
}

// Command identity stays stable across recovery; each observation is immutable.
export function writeGoogleProjedAttemptReport(directory, report, {status = false} = {}) {
  const attemptId = randomUUID()
  const filename = path.join(directory, 'google-projed-preauthorization-' + report.commandId + (status ? '-status-' : '-') + attemptId + '.json')
  const value = {...report, attemptId, outputFile: filename}
  fs.mkdirSync(directory, {recursive: true})
  fs.writeFileSync(filename, JSON.stringify(value, null, 2) + '\n', {flag: 'wx'})
  return value
}
