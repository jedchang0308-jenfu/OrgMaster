import { createHash, randomBytes } from 'node:crypto'

const H40 = /^[a-f0-9]{40}$/u
const H64 = /^[a-f0-9]{64}$/u
const JOB = /^dev012-capacity-[a-f0-9]{12}$/u
const DB = /^dev012_capacity_[a-f0-9]{12}$/u

export class Dev012CapacityError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}:${detail}` : code)
    this.code = code
  }
}

function fail(code, detail = '') { throw new Dev012CapacityError(code, detail) }

export function canonicalize(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}

export function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex') }

function exactKeys(value, keys, code, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || canonicalize(Object.keys(value).sort()) !== canonicalize([...keys].sort())) fail(code, label)
}

export function assertCapacityConfig(value) {
  const code = 'DEV012_CAPACITY_CONFIG_INVALID'
  const scoped = value?.schemaVersion === 'jenfu.dev038.six-system-capacity-rehearsal.v1'
  exactKeys(value, ['schemaVersion', 'contractSha256', 'target', 'denominator', 'runProfile', 'thresholds', 'execution'], code, 'root')
  if ((!scoped && value.schemaVersion !== 'jenfu.dev012.production-capacity-rehearsal.v1') || !H64.test(value.contractSha256 ?? '')) fail(code, 'identity')
  exactKeys(value.target, ['projectId', 'region', 'instance', 'connectionName', 'maintenanceDatabase', 'productionDatabase', 'iamLogin', 'network', 'subnet', 'maxConnections'], code, 'target')
  const expectedTarget = scoped
    ? { projectId: 'jenfu-platform-nonprod', region: 'asia-east1', instance: 'jenfu-dev038-capacity-pg', connectionName: 'jenfu-platform-nonprod:asia-east1:jenfu-dev038-capacity-pg', maintenanceDatabase: 'postgres', productionDatabase: 'jenfu_prod', iamLogin: 'dev010-n1b-iac@jenfu-platform-nonprod.iam', network: 'jenfu-platform-nonprod-vpc', subnet: 'jenfu-platform-nonprod-qc', maxConnections: 100 }
    : { projectId: 'jenfu-platform-prod', region: 'asia-east1', instance: 'jenfu-platform-prod-pg', connectionName: 'jenfu-platform-prod:asia-east1:jenfu-platform-prod-pg', maintenanceDatabase: 'postgres', productionDatabase: 'jenfu_prod', iamLogin: 'dev010-prod-iac@jenfu-platform-prod.iam', network: 'jenfu-platform-prod-vpc', subnet: 'jenfu-platform-prod-runtime', maxConnections: 100 }
  if (canonicalize(value.target) !== canonicalize(expectedTarget)) fail(code, 'target')
  exactKeys(value.denominator, ['serving', 'candidate', 'migration', 'verifier', 'operator', 'reserve', 'demand', 'total', 'releaseGate', 'maxConcurrentCandidates'], code, 'denominator')
  const d = value.denominator
  if (d.serving !== (scoped ? 33 : 18) || d.candidate !== (scoped ? 0 : 8) || d.migration !== 2 || d.verifier !== 2 || d.operator !== 1 || d.reserve !== 30 || d.demand !== (scoped ? 38 : 31) || d.total !== (scoped ? 68 : 61) || d.releaseGate !== 70 || d.maxConcurrentCandidates !== 1 || d.serving + d.candidate + d.migration + d.verifier + d.operator !== d.demand || d.demand + d.reserve !== d.total || d.total >= d.releaseGate) fail(code, 'denominator')
  exactKeys(value.runProfile, ['consecutiveRuns', 'steadySeconds', 'steadyActiveConnections', 'spikeSeconds', 'spikeActiveConnections', 'queryIntervalMs', 'readPercent', 'writePercent', 'minimumRequestsPerRun'], code, 'runProfile')
  const p = value.runProfile
  if (p.consecutiveRuns !== 2 || p.steadySeconds !== 900 || p.steadyActiveConnections !== 16 || p.spikeSeconds !== 300 || p.spikeActiveConnections !== d.demand - (scoped ? 1 : 0) || p.queryIntervalMs !== 1000 || p.readPercent !== 80 || p.writePercent !== 20 || p.minimumRequestsPerRun !== 10000) fail(code, 'runProfile')
  exactKeys(value.thresholds, ['connectionTimeouts', 'queryErrors', 'latencyP95Ms', 'latencyP99Ms', 'minimumProviderSamples', 'dbCpuP95Pct', 'dbCpuPeakPctExclusive', 'memoryP95Pct', 'memoryPeakPctExclusive'], code, 'thresholds')
  if (value.thresholds.minimumProviderSamples !== 30) fail(code, 'thresholds')
  exactKeys(value.execution, ['jobPrefix', 'imageRepository', 'runtimeServiceAccount', 'vpcEgress', 'releaseBucket', 'receiptPrefix', 'acknowledgement', 'cleanupRequired'], code, 'execution')
  if (value.execution.jobPrefix !== 'dev012-capacity-' || value.execution.imageRepository !== 'asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform-migration-runner' || value.execution.runtimeServiceAccount !== (scoped ? 'dev010-n1b-iac@jenfu-platform-nonprod.iam.gserviceaccount.com' : 'dev010-prod-iac@jenfu-platform-prod.iam.gserviceaccount.com') || value.execution.vpcEgress !== 'private-ranges-only' || value.execution.releaseBucket !== 'jenfu-platform-prod-platform-release' || value.execution.receiptPrefix !== (scoped ? 'receipts/dev-038/capacity' : 'receipts/dev-012/capacity') || value.execution.acknowledgement !== (scoped ? 'DEV-038-ISOLATED-SIX-SYSTEM-CAPACITY-APPROVED' : 'DEV-012-PRODUCTION-CAPACITY-REHEARSAL-APPROVED') || value.execution.cleanupRequired !== true) fail(code, 'execution')
  return value
}

export function assertRunnerEnvironment(environment, configInput) {
  const config = assertCapacityConfig(structuredClone(configInput))
  const observed = {
    projectId: environment.GOOGLE_CLOUD_PROJECT,
    region: environment.GOOGLE_CLOUD_REGION,
    instance: environment.CLOUD_SQL_INSTANCE,
    connectionName: environment.CLOUD_SQL_INSTANCE_CONNECTION_NAME,
    maintenanceDatabase: environment.POSTGRES_DATABASE,
    productionDatabase: environment.PRODUCTION_DATABASE,
    iamLogin: environment.POSTGRES_IAM_LOGIN,
    socket: environment.POSTGRES_SOCKET,
    job: environment.CLOUD_RUN_JOB,
    sourcePlatform: environment.SOURCE_REVISION_PLATFORM,
    sourceAiPdm: environment.SOURCE_REVISION_AI_PDM,
    sourceOrgMaster: environment.SOURCE_REVISION_ORGMASTER,
    contractSha256: environment.CONTRACT_SHA256,
  }
  if (config.schemaVersion === 'jenfu.dev038.six-system-capacity-rehearsal.v1') {
    observed.sourceFms = environment.SOURCE_REVISION_FMS
    observed.sourceProjed = environment.SOURCE_REVISION_PROJED
    observed.sourceGreaseTrap = environment.SOURCE_REVISION_GREASE_TRAP
    if (![observed.sourceFms, observed.sourceProjed, observed.sourceGreaseTrap].every(value => H40.test(value ?? ''))) fail('DEV038_CAPACITY_SIX_SOURCES_REQUIRED')
  }
  if (observed.projectId !== config.target.projectId || observed.region !== config.target.region || observed.instance !== config.target.instance || observed.connectionName !== config.target.connectionName || observed.maintenanceDatabase !== config.target.maintenanceDatabase || observed.productionDatabase !== config.target.productionDatabase || observed.iamLogin !== config.target.iamLogin || observed.socket !== `/cloudsql/${config.target.connectionName}` || !JOB.test(observed.job ?? '') || !H40.test(observed.sourcePlatform ?? '') || !H40.test(observed.sourceAiPdm ?? '') || !H40.test(observed.sourceOrgMaster ?? '') || observed.contractSha256 !== config.contractSha256) fail('DEV012_CAPACITY_TARGET_MISMATCH')
  return observed
}

export function buildNames(entropy = randomBytes(6).toString('hex')) {
  if (!/^[a-f0-9]{12}$/u.test(entropy)) fail('DEV012_CAPACITY_ENTROPY_INVALID')
  return { job: `dev012-capacity-${entropy}`, database: `dev012_capacity_${entropy}` }
}

/** Only an acknowledged CREATE grants this invocation cleanup authority. A
 * rejected/unknown CREATE must be read back separately, never followed by DROP. */
export async function runCapacityDatabase({ maintenance, databaseName, createSeedClient, createWorkloadClients, seed, run }) {
  if (typeof databaseName !== 'string' || !DB.test(databaseName)) fail('DEV012_CAPACITY_DATABASE_NAME_INVALID')
  const identifier = `"${databaseName}"`
  const clients = new Set()
  let ownsDatabase = false
  let result, failure, failed = false
  try {
    const created = await maintenance.query(`CREATE DATABASE ${identifier}`)
    if (created?.command !== 'CREATE') fail('DEV012_CAPACITY_CREATE_UNCONFIRMED_REQUIRES_READBACK')
    ownsDatabase = true
    const seedClient = createSeedClient()
    clients.add(seedClient)
    await seedClient.connect()
    await seed(seedClient)
    await seedClient.end()
    clients.delete(seedClient)
    const workers = createWorkloadClients()
    for (const client of workers) clients.add(client)
    // Settle every own connection attempt before closing a partially connected set.
    const connections = await Promise.allSettled(workers.map(async (client) => client.connect()))
    const rejected = connections.find((connection) => connection.status === 'rejected')
    if (rejected) throw rejected.reason
    result = await run(workers)
  } catch (error) {
    failed = true
    failure = error
  }
  const cleanupErrors = (await Promise.allSettled([...clients].map(async (client) => client.end())))
    .filter((closed) => closed.status === 'rejected').map((closed) => closed.reason)
  if (ownsDatabase) {
    try {
      const dropped = await maintenance.query(`DROP DATABASE IF EXISTS ${identifier} WITH (FORCE)`)
      if (dropped?.command !== 'DROP') fail('DEV012_CAPACITY_CLEANUP_UNCONFIRMED_REQUIRES_READBACK')
    } catch (error) { cleanupErrors.push(error) }
  }
  if (failed) {
    if (!cleanupErrors.length) throw failure
    const error = new AggregateError([failure, ...cleanupErrors], failure?.message ?? 'DEV012_CAPACITY_RUN_AND_CLEANUP_FAILED', { cause: failure })
    if (failure?.code) error.code = failure.code
    throw error
  }
  if (cleanupErrors.length === 1) throw cleanupErrors[0]
  if (cleanupErrors.length) throw new AggregateError(cleanupErrors, 'DEV012_CAPACITY_CLEANUP_FAILED')
  return result
}

function percentile(values, q) {
  if (!Array.isArray(values) || values.length === 0) fail('DEV012_CAPACITY_METRIC_EMPTY')
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)]
}

export function summarizePercentSeries(series) {
  const values = (series ?? []).flatMap((item) => item?.points ?? []).map((point) => Number(point?.value?.doubleValue ?? point?.value?.int64Value) * 100).filter(Number.isFinite)
  if (!values.length) fail('DEV012_CAPACITY_METRIC_EMPTY')
  if (values.some((value) => value < 0 || value > 100)) fail('DEV012_CAPACITY_METRIC_INVALID')
  return { p95Pct: percentile(values, 0.95), peakPct: Math.max(...values), sampleCount: values.length }
}

export function buildCapacityReceipt({ config: configInput, environment, instance, runs, metrics, startedAt, completedAt, databaseName }) {
  const config = assertCapacityConfig(structuredClone(configInput))
  const scoped = config.schemaVersion === 'jenfu.dev038.six-system-capacity-rehearsal.v1'
  const target = assertRunnerEnvironment(environment, config)
  if (!DB.test(databaseName ?? '') || databaseName === config.target.productionDatabase || instance?.name !== config.target.instance || instance?.project !== config.target.projectId || instance?.region !== config.target.region || instance?.databaseVersion !== 'POSTGRES_17' || instance?.settings?.tier !== 'db-custom-1-3840' || instance?.settings?.availabilityType !== 'ZONAL') fail('DEV012_CAPACITY_INSTANCE_MISMATCH')
  const flags = Object.fromEntries((instance.settings.databaseFlags ?? []).map((item) => [item.name, String(item.value)]))
  if (flags['cloudsql.iam_authentication'] !== 'on' || flags.max_connections !== String(config.target.maxConnections)
    || scoped && (String(instance.settings.dataDiskSizeGb) !== '20' || instance.settings.dataDiskType !== 'PD_SSD'
      || instance.settings.ipConfiguration?.ipv4Enabled !== false || !instance.settings.ipConfiguration?.privateNetwork?.endsWith('/jenfu-platform-nonprod-vpc'))) fail('DEV012_CAPACITY_INSTANCE_MISMATCH')
  if (!Array.isArray(runs) || runs.length !== config.runProfile.consecutiveRuns) fail('DEV012_CAPACITY_RUNS_INVALID')
  for (const run of runs) {
    if (run.heldConnections !== config.denominator.demand || run.connectionPeak < config.denominator.demand || run.steadySeconds < config.runProfile.steadySeconds || run.spikeSeconds < config.runProfile.spikeSeconds || run.requests < config.runProfile.minimumRequestsPerRun || run.readPercent !== config.runProfile.readPercent || run.writePercent !== config.runProfile.writePercent || run.connectionTimeouts !== config.thresholds.connectionTimeouts || run.queryErrors !== config.thresholds.queryErrors || run.latencyP95Ms > config.thresholds.latencyP95Ms || run.latencyP99Ms > config.thresholds.latencyP99Ms) fail('DEV012_CAPACITY_RUN_THRESHOLD_FAILED')
    if (scoped && (run.connectionPeak !== 38 || run.workloadConnections !== 37 || run.operatorConnections !== 1 || run.unexpectedClientConnections !== 0)) fail('DEV038_CAPACITY_CONNECTION_BOUND_INVALID')
  }
  if (metrics.cpu.sampleCount < config.thresholds.minimumProviderSamples || metrics.memory.sampleCount < config.thresholds.minimumProviderSamples || metrics.cpu.p95Pct > config.thresholds.dbCpuP95Pct || metrics.cpu.peakPct >= config.thresholds.dbCpuPeakPctExclusive || metrics.memory.p95Pct > config.thresholds.memoryP95Pct || metrics.memory.peakPct >= config.thresholds.memoryPeakPctExclusive) fail('DEV012_CAPACITY_PROVIDER_THRESHOLD_FAILED')
  const core = {
    schemaVersion: scoped ? 'jenfu.dev038.six-system-capacity-receipt.v1' : 'jenfu.dev012.production-capacity-receipt.v1',
    contractSha256: config.contractSha256,
    sourceRevisions: { platform: target.sourcePlatform, aiPdm: target.sourceAiPdm, orgMaster: target.sourceOrgMaster,
      ...(scoped ? { fms: target.sourceFms, projed: target.sourceProjed, greaseTrap: target.sourceGreaseTrap } : {}) },
    target: { projectId: config.target.projectId, region: config.target.region, instance: config.target.instance, databaseVersion: instance.databaseVersion, tier: instance.settings.tier, availability: instance.settings.availabilityType, maxConnections: config.target.maxConnections },
    denominator: config.denominator,
    runProfile: config.runProfile,
    runs,
    metrics,
    syntheticDatabase: { name: databaseName, productionDatabaseWrites: false, cleanupStatus: 'PASS', remainingDatabaseCount: 0 },
    startedAt,
    completedAt,
    releaseAuthority: !scoped,
    ...(scoped ? { qualificationScope: 'SIX_SYSTEM_38_SAME_SIZE_ISOLATED_SYNTHETIC_ONLY', productionAdmissionRequired: true } : {}),
    credentialMaterialPresent: false,
  }
  return { ...core, receiptSha256: sha256(canonicalize(core)) }
}

export function assertCapacityReceipt(receipt, configInput) {
  const config = assertCapacityConfig(structuredClone(configInput))
  const scoped = config.schemaVersion === 'jenfu.dev038.six-system-capacity-rehearsal.v1'
  const { receiptSha256, ...core } = receipt ?? {}
  if (!H64.test(receiptSha256 ?? '') || sha256(canonicalize(core)) !== receiptSha256 || receipt.schemaVersion !== (scoped ? 'jenfu.dev038.six-system-capacity-receipt.v1' : 'jenfu.dev012.production-capacity-receipt.v1') || receipt.contractSha256 !== config.contractSha256 || receipt.denominator?.total !== (scoped ? 68 : 61) || receipt.syntheticDatabase?.cleanupStatus !== 'PASS' || receipt.syntheticDatabase?.remainingDatabaseCount !== 0 || receipt.syntheticDatabase?.productionDatabaseWrites !== false || receipt.releaseAuthority !== !scoped || receipt.credentialMaterialPresent !== false
    || scoped && (receipt.productionAdmissionRequired !== true || receipt.qualificationScope !== 'SIX_SYSTEM_38_SAME_SIZE_ISOLATED_SYNTHETIC_ONLY' || Object.keys(receipt.sourceRevisions ?? {}).length !== 6)) fail('DEV012_CAPACITY_RECEIPT_INVALID')
  return receipt
}
