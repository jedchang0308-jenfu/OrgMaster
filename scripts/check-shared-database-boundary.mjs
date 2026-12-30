import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const RULESET = 'DEV010_DB_RULESET_V1'
const ALL_CORE_SCHEMAS = ['platform_core', 'orgmaster_core', 'ai_pdm_core']

const PROJECTS = {
  'jenfu-management-system': {
    app: 'platform',
    migrationDir: 'db/migrations',
    firstGovernedVersion: 5,
    ownedSchemas: ['platform_core', 'platform_contract'],
  },
  'orgmaster-canvas': {
    app: 'orgmaster',
    migrationDir: 'db/migrations',
    firstGovernedVersion: 11,
    stagingMigrationDir: 'db/migrations/staging',
    firstStagingVersion: 1,
    ownedSchemas: ['orgmaster_core', 'orgmaster_contract'],
    // DEV-070: exact local owner and compatibility steps.
    neutralBootstrapPaths: ['db/dev-010/070_local_orgmaster_administration_owner_bootstrap_v1.sql', 'db/dev-010/071_local_orgmaster_administration_owner_bootstrap_v2.sql', 'db/dev-010/072_local_orgmaster_persistence_compatibility.sql'],
  },
  'ai-pdm': {
    app: 'ai-pdm',
    migrationDir: 'db/postgres',
    firstGovernedVersion: 63,
    ownedSchemas: ['ai_pdm_core', 'ai_pdm_contract'],
  },
}

function fail(message) {
  process.stderr.write(`${message}\n`)
  process.exitCode = 1
}

function readProjectConfig(root) {
  const packagePath = path.join(root, 'package.json')
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'))
  const config = PROJECTS[packageJson.name]
  if (!config) throw new Error(`${RULESET}: unsupported package ${packageJson.name ?? '<missing>'}`)
  if (config.app === 'orgmaster') {
    const declarations = JSON.parse(fs.readFileSync(path.join(root, 'config/dev-010/applied-local-migration-schemas.json'), 'utf8'))
    for (const [filePath, declaration] of Object.entries(declarations)) {
      if (!/^db\/migrations\/local\/\d{3}_[\w-]+\.sql$/u.test(filePath) || !fs.existsSync(path.join(root, filePath))
        || !/^[a-f0-9]{64}$/u.test(declaration.sha256Lf) || !Array.isArray(declaration.additionalSchemas)
        || !declaration.additionalSchemas.length || !declaration.additionalSchemas.every(schema => config.ownedSchemas.includes(schema))
        || (declaration.compatibility !== undefined && !['backward-compatible', 'additive', 'new-version'].includes(declaration.compatibility))) {
        throw new Error(`${RULESET}: invalid applied migration schema declaration for ${filePath}`)
      }
    }
    return { ...config, declarations }
  }
  return config
}

function normalizeRepoPath(value) {
  return value.replaceAll('\\', '/').replace(/^\.\//u, '')
}

function migrationVersion(filePath) {
  const match = path.basename(filePath).match(/^(\d{3})_.+\.sql$/u)
  return match ? Number(match[1]) : null
}

function isStagingMigrationPath(filePath, config) {
  return Boolean(config.stagingMigrationDir && normalizeRepoPath(filePath).startsWith(`${config.stagingMigrationDir}/`))
}

function validateGovernedMigration(sql, filePath, config) {
  const result = validateSql(sql, filePath, config)
  const label = normalizeRepoPath(filePath)
  const version = migrationVersion(label)
  const staging = isStagingMigrationPath(label, config)

  if (staging) {
    if (!new RegExp(`^${config.stagingMigrationDir}/\\d{3}_[\\w-]+\\.sql$`, 'u').test(label)) {
      result.errors.push(`${label}: staging migrations must be direct numbered files under ${config.stagingMigrationDir}`)
    }
    if (version !== null && version < config.firstStagingVersion) {
      result.errors.push(`${label}: version is below the independent staging ledger floor ${String(config.firstStagingVersion).padStart(3, '0')}`)
    }

    const executableSql = stripSqlComments(sql)
    const dev023Staging = ['009_dev023_staging_app_readers.sql','010_dev023_staging_ai_login.sql','011_dev023_staging_session.sql','012_dev023_staging_workspace.sql','013_dev023_staging_notification.sql','014_dev023_staging_fms_projection.sql','015_dev023_staging_withdrawal_receipt.sql','016_dev023_staging_release_jfs9001.sql','017_dev023_staging_scoped_login.sql','018_dev075_staging_login_plans.sql','019_dev075_staging_current_governance.sql','020_dev075_staging_portal_readers.sql','021_dev075_staging_pdm_readers.sql','022_dev075_staging_relationship_fence.sql','023_dev075_staging_user_directory.sql','024_dev075_staging_portal_admin.sql','025_dev075_staging_admin_reader.sql','026_dev075_staging_erp_readers.sql']
      .some(file => label === config.stagingMigrationDir + '/' + file)
    const stagingTargetChecks = [
      [/\bcurrent_database\s*\(\s*\)[\s\S]{0,120}'jenfu_stg'/iu, 'current_database() must be pinned to jenfu_stg'],
      [/\bSESSION_USER\b[\s\S]{0,160}'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod\.iam'/iu, 'SESSION_USER must be the exact staging migrator'],
      dev023Staging
        ? [/\bcurrent_setting\s*\(\s*'server_version_num'\s*\)\s*::integer\s*<>\s*170012\b/iu, 'PostgreSQL 17.12 must be pinned']
        : [/\bcurrent_setting\s*\(\s*'server_version_num'\s*\)[\s\S]{0,120}170010/iu, 'PostgreSQL 17.10 must be pinned'],
      [/JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C/u, 'staging database marker must be pinned'],
      [/\borgmaster_core\s*\.\s*staging_schema_migrations\b/iu, 'the separate OrgMaster staging ledger must be used'],
    ]
    for (const [pattern, message] of stagingTargetChecks) {
      if (!pattern.test(executableSql)) result.errors.push(`${label}: ${message}`)
    }
    if (/\borgmaster_core\s*\.\s*schema_migrations\b/iu.test(executableSql)) {
      result.errors.push(`${label}: staging migrations must not use the main migration ledger`)
    }
  } else if (version !== null && version < config.firstGovernedVersion) {
    result.errors.push(`${label}: version is below the first available governed version ${String(config.firstGovernedVersion).padStart(3, '0')}`)
  }

  return result
}

function parseHeader(sql) {
  const header = sql.split(/\r?\n/u).slice(0, 20).join('\n')
  const field = (name) => header.match(new RegExp(`^-- ${name}:\\s*(.+?)\\s*$`, 'mu'))?.[1] ?? null
  return {
    marker: /^-- DB-CHANGE\s*$/mu.test(header),
    owner: field('owner'),
    schemas: field('schemas')?.split(',').map((value) => value.trim()).filter(Boolean) ?? [],
    contractImpact: field('contract-impact'),
    // Compatibility is the declared category; whitespace may introduce an explanation.
    compatibility: field('compatibility')?.match(/^(backward-compatible|additive|new-version)(?:[ \t]+.*)?$/u)?.[1] ?? null,
    governanceReview: field('governance-review'),
  }
}

function stripSqlComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//gu, ' ')
    .replace(/--[^\r\n]*/gu, ' ')
}

function validateSql(sql, filePath, config) {
  const errors = []
  const warnings = []
  const header = parseHeader(sql)
  const label = normalizeRepoPath(filePath)

  if (!header.marker) errors.push(`${label}: missing -- DB-CHANGE marker in the first 20 lines`)
  if (header.owner !== config.app) errors.push(`${label}: owner must be ${config.app}`)
  if (header.schemas.length === 0) errors.push(`${label}: schemas must list at least one owned schema`)

  // Preserve the executed SQL and bind the supplementary declaration to its Git text.
  const declaration = config.declarations?.[label]
  if (declaration) {
    const digest = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex')
    if (digest === declaration.sha256Lf) {
      header.schemas.push(...declaration.additionalSchemas)
      if (declaration.compatibility !== undefined) {
        if (header.compatibility !== null && header.compatibility !== declaration.compatibility) errors.push(`${label}: supplementary compatibility conflicts with SQL header`)
        else header.compatibility = declaration.compatibility
      }
    }
    else errors.push(`${label}: applied migration hash differs from its schema declaration`)
  }

  for (const schema of header.schemas) {
    if (!config.ownedSchemas.includes(schema)) {
      errors.push(`${label}: schema ${schema} is outside this repository's ownership boundary`)
    }
  }

  if (!header.contractImpact) errors.push(`${label}: contract-impact is required`)
  if (!['backward-compatible', 'additive', 'new-version'].includes(header.compatibility)) {
    errors.push(`${label}: compatibility must be backward-compatible, additive, or new-version`)
  }

  const executableSql = stripSqlComments(sql)
  const foreignCoreSchemas = ALL_CORE_SCHEMAS.filter((schema) => !config.ownedSchemas.includes(schema))

  for (const schema of config.ownedSchemas) {
    const referenced = new RegExp(`(?:"${schema}"|${schema})\\s*\\.`, 'iu').test(executableSql)
    if (referenced && !header.schemas.includes(schema)) {
      errors.push(`${label}: header schemas must include referenced schema ${schema}`)
    }
  }

  const ownedContract = config.ownedSchemas.find((schema) => schema.endsWith('_contract'))
  const touchesOwnedContract = ownedContract
    ? new RegExp(`(?:"${ownedContract}"|${ownedContract})\\s*\\.`, 'iu').test(executableSql)
    : false
  if (touchesOwnedContract && header.contractImpact === 'none') {
    errors.push(`${label}: contract-impact cannot be none when ${ownedContract} is referenced`)
  }

  for (const schema of foreignCoreSchemas) {
    if (new RegExp(`(?:"${schema}"|${schema})\\s*\\.`, 'iu').test(executableSql)) {
      errors.push(`${label}: direct reference to private schema ${schema} is forbidden; use a versioned contract`)
    }
  }

  if (/\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|MATERIALIZED\s+VIEW|FUNCTION|PROCEDURE|SEQUENCE|TYPE)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"public"|public)\s*\./iu.test(executableSql)) {
    errors.push(`${label}: application-owned objects must not be created in public`)
  }

  if (/\bGRANT\s+(?:ALL(?:\s+PRIVILEGES)?|CREATE)\b[\s\S]{0,500}?\bTO\s+(?:GROUP\s+)?(?:"?[\w@.-]*runtime[\w@.-]*"?|jenfu_(?:platform|orgmaster|ai_pdm)_runtime)\b/iu.test(executableSql)) {
    errors.push(`${label}: runtime identities must not receive ALL or CREATE privileges`)
  }

  if (/\bOWNER\s+TO\s+"?(?:jenfu_(?:platform|orgmaster|ai_pdm)_runtime|[\w@.-]*runtime[\w@.-]*)"?/iu.test(executableSql)) {
    errors.push(`${label}: runtime identities must not own database objects`)
  }

  if (/\bGRANT\s+jenfu_(?:platform|orgmaster|ai_pdm)_migrator\s+TO\s+"?[\w@.-]*runtime[\w@.-]*"?/iu.test(executableSql)) {
    errors.push(`${label}: runtime identities must not receive migrator membership`)
  }

  const statements = executableSql.split(';').map((value) => value.trim()).filter(Boolean)
  const destructiveContract = statements.some((statement) => {
    const touchesContract = /(?:"(?:platform|orgmaster|ai_pdm)_contract"|(?:platform|orgmaster|ai_pdm)_contract)(?:\s*\.|\s|$)/iu.test(statement)
    const dropsObject = /\bDROP\s+(?:TABLE|VIEW|MATERIALIZED\s+VIEW|FUNCTION|PROCEDURE|TYPE|SCHEMA)\b/iu.test(statement)
    const destructiveAlter = /\bALTER\s+(?:TABLE|VIEW|MATERIALIZED\s+VIEW)\b[\s\S]*?\b(?:DROP\s+COLUMN|RENAME\s+(?:COLUMN|TO)|ALTER\s+COLUMN)\b/iu.test(statement)
    return touchesContract && (dropsObject || destructiveAlter)
  })

  const reviewRecorded = /^(?:DEV|ADR)-\d{3}$/u.test(header.governanceReview ?? '')
  if (destructiveContract && !reviewRecorded) {
    errors.push(`${label}: destructive contract change requires a new version or governance-review: DEV-NNN / ADR-NNN`)
  } else if (destructiveContract) {
    warnings.push(`${label}: destructive contract change references ${header.governanceReview}`)
  }

  if (/\b(?:DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE\s+TABLE)\b/iu.test(executableSql)) {
    warnings.push(`${label}: destructive DDL detected; confirm data disposition and recovery evidence`)
  }

  return { errors, warnings }
}

function gitChangedPaths(root, migrationDir, diffFilter, baseRef) {
  const args = baseRef
    ? ['diff', '--name-only', `--diff-filter=${diffFilter}`, `${baseRef}...HEAD`, '--', migrationDir]
    : ['diff', '--cached', '--name-only', `--diff-filter=${diffFilter}`, '--', migrationDir]
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(`${RULESET}: git diff failed${baseRef ? ` for base ${baseRef}` : ''}: ${result.stderr.trim()}`)
  }
  return result.stdout.split(/\r?\n/u).map(normalizeRepoPath).filter(Boolean)
}

function runSelfTest(config) {
  let additionalCaseCount = 0
  const ownCore = config.ownedSchemas[0]
  const ownContract = config.ownedSchemas[1]
  const foreignCore = ALL_CORE_SCHEMAS.find((schema) => !config.ownedSchemas.includes(schema))
  const header = `-- DB-CHANGE\n-- owner: ${config.app}\n-- schemas: ${ownCore}\n-- contract-impact: none\n-- compatibility: backward-compatible\n`
  const appliedFile = 'db/migrations/local/999_schema_declaration_test.sql'
  const appliedSql = header.replace('-- contract-impact: none', '-- contract-impact: additive')
    + `SELECT * FROM ${ownContract}.example;\n`
  const declarations = { [appliedFile]: {
    sha256Lf: createHash('sha256').update(appliedSql).digest('hex'), additionalSchemas: [ownContract],
  } }
  const appliedMetadataSql = appliedSql.replace('-- compatibility: backward-compatible', '-- compatibility: additive; no production entrypoint')
  const metadataDeclarations = { [appliedFile]: { sha256Lf: createHash('sha256').update(appliedMetadataSql).digest('hex'),
    additionalSchemas: [ownContract], compatibility: 'additive' } }
  const cases = [
    { name: 'unlisted schema needs a declaration', sql: appliedSql, errors: true },
    { name: 'matching applied SQL and declared schema', sql: appliedSql.replaceAll('\n', '\r\n'), file: appliedFile, declarations, errors: false },
    { name: 'applied SQL drift', sql: appliedSql + 'SELECT 1;', file: appliedFile, declarations, errors: true },
    { name: 'declaration cannot cover another file', sql: appliedSql, declarations, errors: true },
    { name: 'valid own-core migration', sql: `${header}CREATE TABLE ${ownCore}.future_example(id text PRIMARY KEY);`, errors: false },
    { name: 'exact applied metadata supplement', sql: appliedMetadataSql, file: appliedFile, declarations: metadataDeclarations, errors: false },
    { name: 'applied metadata byte drift rejected', sql: appliedMetadataSql + 'SELECT 1;', file: appliedFile, declarations: metadataDeclarations, errors: true },
    { name: 'applied metadata supplement cannot authorize another file', sql: appliedMetadataSql, declarations: metadataDeclarations, errors: true },
    ...['backward-compatible', 'additive', 'new-version'].flatMap((value) => [
      { name: `exact compatibility ${value}`, sql: header.replace('-- compatibility: backward-compatible', `-- compatibility: ${value}`), errors: false },
      { name: `explained compatibility ${value}`, sql: header.replace('-- compatibility: backward-compatible', `-- compatibility: ${value} local-only provider binding; excluded from production`), errors: false },
    ]),
    { name: 'tab-separated compatibility explanation', sql: header.replace('-- compatibility: backward-compatible', '-- compatibility: additive\tlocal-only provider binding'), errors: false },
    ...['breaking release', 'additive-breaking', 'additive; explanation'].map((value) => ({
      name: `reject unknown compatibility ${value}`, sql: header.replace('-- compatibility: backward-compatible', `-- compatibility: ${value}`), errors: true,
    })),
    { name: 'explanation preserves schema boundary', sql: `${header.replace('-- compatibility: backward-compatible', '-- compatibility: additive local-only')}SELECT * FROM ${foreignCore}.private_table;`, errors: true },
    { name: 'missing header', sql: `CREATE TABLE ${ownCore}.future_example(id text PRIMARY KEY);`, errors: true },
    { name: 'foreign core reference', sql: `${header}SELECT * FROM ${foreignCore}.private_table;`, errors: true },
    { name: 'public object', sql: `${header}CREATE TABLE public.future_example(id text);`, errors: true },
    { name: 'runtime privilege escalation', sql: `${header}GRANT ALL ON TABLE ${ownCore}.future_example TO jenfu_platform_runtime;`, errors: true },
    { name: 'undeclared contract impact', sql: `${header.replace(`-- schemas: ${ownCore}`, `-- schemas: ${ownContract}`)}CREATE VIEW ${ownContract}.v_example_v2 AS SELECT 1 AS id;`, errors: true },
    { name: 'unreviewed contract break', sql: `${header.replace(`-- schemas: ${ownCore}`, `-- schemas: ${ownContract}`)}DROP VIEW ${ownContract}.v_example_v1;`, errors: true },
    { name: 'reviewed contract retirement', sql: `${header.replace(`-- schemas: ${ownCore}`, `-- schemas: ${ownContract}`).replace('-- contract-impact: none', `-- contract-impact: ${config.app}.example.v2`).replace('-- compatibility: backward-compatible', '-- compatibility: new-version')}-- governance-review: DEV-010\nDROP VIEW ${ownContract}.v_example_v1;`, errors: false },
  ]

  if (config.app === 'orgmaster') {
    const stagingHeader = '-- DB-CHANGE\n-- owner: orgmaster\n-- schemas: orgmaster_core\n-- contract-impact: none\n-- compatibility: backward-compatible\n'
    const stagingGuard = `DO $$ BEGIN
      IF current_database() <> 'jenfu_stg'
        OR SESSION_USER::text <> 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
        OR current_setting('server_version_num')::integer <> 170010
        OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database')
          IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
      THEN RAISE EXCEPTION 'target'; END IF;
    END $$;
    SELECT * FROM orgmaster_core.staging_schema_migrations;\n`
    const stagingSql = stagingHeader + stagingGuard
    const stagingCases = [
      { name: '015 refuses former STG 17.10', sql: stagingSql, file: 'db/migrations/staging/015_dev023_staging_withdrawal_receipt.sql', errors: true },
      { name: '015 accepts STG 17.12', sql: stagingSql.replace('170010','170012'), file: 'db/migrations/staging/015_dev023_staging_withdrawal_receipt.sql', errors: false },
      { name: '014 refuses former STG 17.10', sql: stagingSql, file: 'db/migrations/staging/014_dev023_staging_fms_projection.sql', errors: true },
      { name: '013 refuses former STG 17.10', sql: stagingSql, file: 'db/migrations/staging/013_dev023_staging_notification.sql', errors: true },
      { name: '012 refuses former STG 17.10', sql: stagingSql, file: 'db/migrations/staging/012_dev023_staging_workspace.sql', errors: true },
      { name: '011 refuses former STG 17.10', sql: stagingSql, file: 'db/migrations/staging/011_dev023_staging_session.sql', errors: true },
      { name: '009 uses STG 17.12', sql: stagingSql.replace('170010','170012'), file: 'db/migrations/staging/009_dev023_staging_app_readers.sql', errors: false },
      { name: '010 refuses former STG 17.10', sql: stagingSql, file: 'db/migrations/staging/010_dev023_staging_ai_login.sql', errors: true },
      { name: 'existing STG guards remain exact', sql: stagingSql.replace('170010','170012'), file: 'db/migrations/staging/001_test.sql', errors: true },
      { name: 'staging 001 uses its independent ledger and exact target', sql: stagingSql, file: 'db/migrations/staging/001_test.sql', errors: false },
      { name: 'main 001 remains below governed floor', sql: stagingSql, file: 'db/migrations/001_test.sql', errors: true },
      { name: 'staging migration rejects another owner', sql: stagingSql.replace('-- owner: orgmaster', '-- owner: platform'), file: 'db/migrations/staging/001_test.sql', errors: true },
      { name: 'staging migration rejects another application core', sql: stagingSql.replaceAll('orgmaster_core', 'platform_core'), file: 'db/migrations/staging/001_test.sql', errors: true },
      { name: 'staging migration rejects missing exact target fence', sql: stagingSql.replace("current_database() <> 'jenfu_stg'", 'true'), file: 'db/migrations/staging/001_test.sql', errors: true },
      { name: 'staging migration rejects missing separate ledger', sql: stagingSql.replaceAll('orgmaster_core.staging_schema_migrations', 'orgmaster_core.schema_migrations'), file: 'db/migrations/staging/001_test.sql', errors: true },
    ]
    additionalCaseCount = stagingCases.length
    for (const testCase of stagingCases) {
      const result = validateGovernedMigration(testCase.sql, testCase.file, config)
      if ((result.errors.length > 0) !== testCase.errors) {
        throw new Error(`${RULESET}: self-test failed: ${testCase.name}${result.errors.length ? `: ${result.errors.join('; ')}` : ''}`)
      }
    }
  }

  const failures = cases.filter((testCase, index) => {
    const result = validateSql(testCase.sql, testCase.file ?? `self-test-${index + 1}.sql`,
      testCase.declarations ? { ...config, declarations: testCase.declarations } : config)
    return (result.errors.length > 0) !== testCase.errors
  })

  if (failures.length > 0) {
    throw new Error(`${RULESET}: self-test failed: ${failures.map((item) => item.name).join(', ')}`)
  }

  process.stdout.write(`${RULESET} self-test PASS (${cases.length + additionalCaseCount}/${cases.length + additionalCaseCount})\n`)
}

function main() {
  const root = process.cwd()
  const config = readProjectConfig(root)
  if (process.argv.includes('--self-test')) {
    runSelfTest(config)
    return
  }

  const baseArg = process.argv.find((value) => value.startsWith('--base='))
  const baseRef = baseArg?.slice('--base='.length) || process.env.DB_BOUNDARY_BASE_REF || null
  const migrationRoot = path.join(root, ...config.migrationDir.split('/'))
  const files = fs.readdirSync(migrationRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile() && migrationVersion(entry.name) !== null)
    .map((entry) => normalizeRepoPath(path.posix.join(config.migrationDir, entry.name)))
  const stagingFiles = config.stagingMigrationDir && fs.existsSync(path.join(root, ...config.stagingMigrationDir.split('/')))
    ? fs.readdirSync(path.join(root, ...config.stagingMigrationDir.split('/')), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
      .map((entry) => normalizeRepoPath(path.posix.join(config.stagingMigrationDir, entry.name)))
    : []

  const governedRoots = [config.migrationDir, ...(config.neutralBootstrapPaths ?? [])]
  const added = [...new Set(governedRoots.flatMap(directory => gitChangedPaths(root, directory, 'A', baseRef)))]
  const rewritten = [...new Set(governedRoots.flatMap(directory => gitChangedPaths(root, directory, 'MDR', baseRef)))]
  const errors = []
  const warnings = []

  for (const filePath of rewritten) {
    if (migrationVersion(filePath) !== null) {
      errors.push(`${filePath}: committed migration files are immutable; add a forward migration instead`)
    }
  }

  for (const filePath of added) {
    const version = migrationVersion(filePath)
    if (isStagingMigrationPath(filePath, config) && !new RegExp(`^${config.stagingMigrationDir}/\\d{3}_[\\w-]+\\.sql$`, 'u').test(filePath)) {
      errors.push(`${filePath}: staging migrations must be direct numbered files under ${config.stagingMigrationDir}`)
    } else if (!isStagingMigrationPath(filePath, config) && version !== null && version < config.firstGovernedVersion) {
      errors.push(`${filePath}: version is below the first available governed version ${String(config.firstGovernedVersion).padStart(3, '0')}`)
    }
  }

  if (stagingFiles.length > 0) {
    const stagedVersions = stagingFiles.map(filePath => ({ filePath, version: migrationVersion(filePath) }))
      .sort((left, right) => (left.version ?? 0) - (right.version ?? 0))
    for (const entry of stagedVersions) {
      if (entry.version === null) errors.push(`${entry.filePath}: staging migration filename must have a three-digit version`)
      else if (entry.version !== stagedVersions.indexOf(entry) + config.firstStagingVersion) {
        errors.push(`${entry.filePath}: staging migration sequence must be contiguous from ${String(config.firstStagingVersion).padStart(3, '0')}`)
      }
    }
  }

  // Explicit inclusion allows checking an untracked local migration without staging it.
  const included = process.argv.filter(value => value.startsWith('--include=')).map(value => normalizeRepoPath(value.slice('--include='.length)))
  for (const filePath of included) {
    if (!filePath.startsWith(config.migrationDir + '/') || filePath.split('/').some(part => part === '..' || part === '.') || !filePath.endsWith('.sql') || !fs.existsSync(path.join(root, ...filePath.split('/')))) {
      throw new Error(`${RULESET}: --include must name an existing SQL migration within ${config.migrationDir}`)
    }
  }
  const governedFiles = [...new Set([...files.filter((filePath) => migrationVersion(filePath) >= config.firstGovernedVersion), ...stagingFiles, ...(config.neutralBootstrapPaths ?? []), ...Object.keys(config.declarations ?? {}), ...added, ...included])]
    .filter((filePath) => fs.existsSync(path.join(root, ...filePath.split('/'))))
    .sort()

  for (const filePath of governedFiles) {
    const result = validateGovernedMigration(fs.readFileSync(path.join(root, ...filePath.split('/')), 'utf8'), filePath, config)
    errors.push(...result.errors)
    warnings.push(...result.warnings)
  }

  for (const warning of [...new Set(warnings)]) process.stderr.write(`WARN ${warning}\n`)
  if (process.argv.includes('--strict-warnings')) errors.push(...warnings.map((warning) => `strict warning: ${warning}`))

  if (errors.length > 0) {
    for (const error of [...new Set(errors)]) fail(`ERROR ${error}`)
    return
  }

  process.stdout.write(`${RULESET} PASS app=${config.app} governedFiles=${governedFiles.length} diffMode=${baseRef ? `base:${baseRef}` : 'staged'}\n`)
}

try {
  main()
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
