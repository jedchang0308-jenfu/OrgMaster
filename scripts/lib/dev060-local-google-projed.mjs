import path from 'node:path'
import fs from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'

export const GOOGLE_PROJED_LOCAL_SOURCE = 'db/migrations/local/059_dev021_google_projed_preauthorization.sql'
export const GOOGLE_PROJED_TASK_DIRECTORY = 'C:/Users/user/.codex/worktrees/eab6/OrgMaster/.codex-tmp/dev021-pg'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const fail = code => { throw Object.assign(new Error(code), { code }) }


export const GOOGLE_R4_TASK_DIRECTORY='C:/Users/user/AppData/Local/Temp/dev021-persistent-combined-20261210-r4/postgres/data'
// Explicit owner reference binding for this R4 only; the legacy target stays exact.
export function readR4GoogleTarget(config) {
  const binding=config.r4ProviderBinding
  if(binding===undefined)return null
  if(!binding||typeof binding!=='object'||Object.keys(binding).sort().join(',')!=='generation,referenceFile,referenceSha256'
    ||!path.isAbsolute(binding.referenceFile??'')||!/^[a-f0-9]{64}$/.test(binding.referenceSha256??'')||!uuid.test(binding.generation??''))fail('LOCAL_GOOGLE_PROJED_R4_BINDING_INVALID')
  const bytes=fs.readFileSync(binding.referenceFile)
  if(createHash('sha256').update(bytes).digest('hex')!==binding.referenceSha256)fail('LOCAL_GOOGLE_PROJED_R4_BINDING_INVALID')
  const reference=JSON.parse(bytes),target=reference.target
  if(reference.kind!=='provider-metadata-only-for-local-preauthorization'||reference.status!=='PASS'||reference.project!=='jenfu-platform-nonprod'
    ||reference.writes!==0||reference.realGoogleLogin!=='NOT_RUN'||!target||target.host!=='127.0.0.1'||target.port!==53461
    ||target.database!=='jenfu_local_shared_daily'||target.generation!==binding.generation||target.sandboxId!=='shared-daily'
    ||path.resolve(target.dataDirectory??'').toLowerCase()!==path.resolve(GOOGLE_R4_TASK_DIRECTORY).toLowerCase()
    ||path.resolve(config.disposableDataDirectory??'').toLowerCase()!==path.resolve(GOOGLE_R4_TASK_DIRECTORY).toLowerCase())fail('LOCAL_GOOGLE_PROJED_R4_BINDING_INVALID')
  return target
}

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
  const r4=readR4GoogleTarget(config)
  let owner, runtime
  try { owner = new URL(config.migratorUrl); runtime = new URL(config.databaseUrl) }
  catch { fail('LOCAL_GOOGLE_PROJED_TARGET_FORBIDDEN') }
  if (config.format !== 'orgmaster.local-host.v1' || config.mode !== 'integrated'
    || !(r4?['http://localhost:13010','http://127.0.0.1:13010']:['http://localhost:12010', 'http://127.0.0.1:12010']).includes(config.origin)
    || owner.hostname !== '127.0.0.1' || owner.port !== '53461' || owner.pathname !== '/jenfu_local_shared_daily'
    || !['postgres:', 'postgresql:'].includes(owner.protocol) || owner.search || owner.hash
    || runtime.host !== owner.host || runtime.pathname !== owner.pathname || !runtime.username
    || path.resolve(config.disposableDataDirectory ?? '').toLowerCase() !== path.resolve(r4?.dataDirectory??GOOGLE_PROJED_TASK_DIRECTORY).toLowerCase()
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
