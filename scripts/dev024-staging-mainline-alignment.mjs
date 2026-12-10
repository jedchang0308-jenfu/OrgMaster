import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'

const migration = Object.freeze({
  "version": "dev024-staging-mainline-006",
  "name": "006_dev024_mainline_20261210.sql",
  "path": "db/migrations/staging/006_dev024_mainline_20261210.sql",
  "sha256": "26df786da07eb8a49cd8f2c2ae63ecc4a2abaf7bc38d444c42882ea746232fe6",
  "erpVersion": "dev057-orgmaster-090",
  "erpChecksum": "0bb5c8def4531544af6ff23ea6175340c66e4ddba1cdf48da8ad0847686cdd65",
  "login": "dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam"
})
const hash = value => createHash('sha256').update(value).digest('hex')
const fail = code => { throw Object.assign(new Error(code), {code}) }

export async function alignStagingMainline({client, projectId, sourceRevision, sourceRoot, action = 'plan'}) {
  if (projectId !== 'jenfu-platform-nonprod' || !/^[a-f0-9]{40}$/u.test(sourceRevision ?? '') ||
      !['plan', 'apply'].includes(action)) fail('STAGING_ALIGNMENT_INPUT_INVALID')
  const bytes = Buffer.from((await readFile(new URL(migration.path, sourceRoot))).toString('utf8').replace(/\r\n/gu, '\n'))
  if (hash(bytes) !== migration.sha256) fail('STAGING_ALIGNMENT_SOURCE_CHANGED')
  await client.query(action === 'plan' ? 'BEGIN READ ONLY' : 'BEGIN ISOLATION LEVEL SERIALIZABLE')
  try {
    const {rows:[target]} = await client.query(`SELECT current_database() AS database, SESSION_USER::text AS login,
      current_setting('server_version_num')::integer AS version,
      shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') AS marker`)
    if (target?.database !== 'jenfu_stg' || target.login !== migration.login || target.version !== 170010 ||
        target.marker !== 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C') fail('STAGING_ALIGNMENT_TARGET_INVALID')
    await client.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    const before = (await client.query('SELECT version,name,trim(checksum_sha256) AS checksum_sha256,source_revision FROM orgmaster_core.schema_migrations ORDER BY version')).rows
    const erp = before.filter(row => row.version === migration.erpVersion)
    if (erp.length !== 1 || erp[0].checksum_sha256 !== migration.erpChecksum) fail('STAGING_ALIGNMENT_ERP_HISTORY_INVALID')
    const query = 'SELECT version,name,trim(source_sha256) AS checksum,trim(source_revision) AS source_revision FROM orgmaster_core.staging_schema_migrations WHERE version=$1'
    const prior = (await client.query(query, [migration.version])).rows
    if (prior.length && (prior.length !== 1 || prior[0].name !== migration.name || prior[0].checksum !== migration.sha256)) {
      fail('STAGING_ALIGNMENT_RECEIPT_DRIFT')
    }
    const result = {status: prior.length ? 'PRESENT' : 'PENDING', version: migration.version, sourceSha256: migration.sha256,
      historyPreserved: true, applied: 0}
    if (!prior.length && action === 'apply') {
      await client.query(bytes.toString('utf8'))
      await client.query('INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision) VALUES($1,$2,$3,$4)',
        [migration.version, migration.name, migration.sha256, sourceRevision])
      const {rows:after} = await client.query(query, [migration.version])
      if (after.length !== 1 || after[0].checksum !== migration.sha256 || after[0].name !== migration.name) fail('STAGING_ALIGNMENT_READBACK_FAILED')
      result.status = 'APPLIED'
      result.applied = 1
    }
    const after = (await client.query('SELECT version,name,trim(checksum_sha256) AS checksum_sha256,source_revision FROM orgmaster_core.schema_migrations ORDER BY version')).rows
    const preserved = after.filter(row => row.version !== migration.version)
    if (JSON.stringify(preserved) !== JSON.stringify(before.filter(row => row.version !== migration.version))) fail('STAGING_ALIGNMENT_HISTORY_CHANGED')
    await client.query(action === 'plan' ? 'ROLLBACK' : 'COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  }
}
