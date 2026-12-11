#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const npmCli = process.env.npm_execpath
if (!npmCli) throw new Error('NPM_EXEC_PATH_REQUIRED')
// package.json owns the Node contract-test selection.
const run = spawnSync(process.execPath, [npmCli, 'run', 'test:dev-040:r2'], { cwd: root, stdio: 'inherit', windowsHide: true })


// The runner's exit status owns failure; do not reparse its presentation text.
if (run.error) throw run.error
if (run.status !== 0) process.exit(run.status ?? 1)

async function prepareSyntheticRegressionData() {
  const dataRoot = path.join(root, 'data')
  const manifestPath = path.join(dataRoot, 'orgmaster-workspace.v1.json')
  if (fs.existsSync(dataRoot)) {
    if (!fs.existsSync(manifestPath)) throw new Error('ORGMASTER_EXISTING_DATA_INCOMPLETE')
    return { created: false, dataRoot }
  }

  fs.mkdirSync(dataRoot, { recursive: false })
  let loader
  try {
    const { createServer } = await import('vite')
    loader = await createServer({
      root,
      configFile: false,
      appType: 'custom',
      logLevel: 'silent',
      server: { middlewareMode: true },
    })
    const [{ screenshotOrganizationState }, { createOrgDocumentFile }, workspace, governance] = await Promise.all([
      loader.ssrLoadModule('/src/screenshotData.ts'),
      loader.ssrLoadModule('/src/documentStorage.ts'),
      loader.ssrLoadModule('/server/orgmasterWorkspaceStore.ts'),
      loader.ssrLoadModule('/server/orgmasterGovernanceStore.ts'),
    ])
    const targetEmployeeId = '14466657-006e-4538-aade-5877c166b038'
    const state = structuredClone(screenshotOrganizationState)
    if (!state.employees.some((employee) => employee.id === targetEmployeeId)) {
      state.employees.push({
        id: targetEmployeeId,
        name: 'Synthetic Release Target',
        status: 'active',
        departmentIds: [state.departments[0].id],
        primaryAssignmentId: null,
        administrativeApproverOverrideEmployeeId: null,
      })
    }
    const legacyPath = workspace.getWorkspacePaths(root).manifest.replace('orgmaster-workspace.v1.json', 'orgmaster-document.v4.json')
    fs.writeFileSync(legacyPath, `${JSON.stringify(createOrgDocumentFile(state, 'document', '2026-09-08T00:00:00.000Z'), null, 2)}\n`, { flag: 'wx' })
    const index = await workspace.getWorkspaceIndex(root)
    const expectedCurrentId = 'current-c9ad8769d8d1d4319e29'
    if (index.currentVersionId !== expectedCurrentId) {
      const currentPath = workspace.getWorkspaceVersionPath(root, index.currentVersionId)
      const expectedPath = workspace.getWorkspaceVersionPath(root, expectedCurrentId)
      fs.copyFileSync(currentPath, expectedPath, fs.constants.COPYFILE_EXCL)
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
      manifest.currentVersionId = expectedCurrentId
      manifest.entries = manifest.entries.map((entry) => entry.id === index.currentVersionId ? { ...entry, id: expectedCurrentId } : entry)
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
      fs.unlinkSync(currentPath)
    }
    await governance.ensureGovernanceStore(root)
    fs.writeFileSync(path.join(dataRoot, '.dev040-synthetic-regression.json'), `${JSON.stringify({
      schemaVersion: 'orgmaster.dev040.synthetic-regression.v1',
      evidenceScope: 'LOCAL_SYNTHETIC',
      releaseAuthority: false,
    })}\n`, { flag: 'wx' })
    process.stdout.write(`${JSON.stringify({
      runtimeDeclaration: {
        project: root,
        purpose: 'DEV-040 clean-checkout synthetic regression seed',
        port: 'none',
        owningProcessTree: `QC ${process.pid} / Vite middleware loader (not listening)`,
        cleanupCondition: 'owner regression exits; remove only task-created data directory',
      },
    })}\n`)
    return { created: true, dataRoot }
  } catch (error) {
    fs.rmSync(dataRoot, { recursive: true, force: true })
    throw error
  } finally {
    await loader?.close()
  }
}

const syntheticRegressionData = await prepareSyntheticRegressionData()
let ownerExitCommands
try {
  ownerExitCommands = [
  ['npm run test:dev-040:tool-rotation', ['run', 'test:dev-040:tool-rotation']],
  ['npm run test:production-tools', ['run', 'test:production-tools']],
  ['npm run test:dev-040:abort', ['run', 'test:dev-040:abort']],
  ['npm run check:db-boundary', ['run', 'check:db-boundary']],
  ['npm test -- --testTimeout=30000', ['test', '--', '--testTimeout=30000']],
  ['npm run build', ['run', 'build']],
  ].map(([command, args]) => {
    const result = spawnSync(process.execPath, [npmCli, ...args], { cwd: root, encoding: 'utf8' })
    process.stdout.write(result.stdout ?? ''); process.stderr.write(result.stderr ?? '')
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(`OWNER_EXIT_COMMAND_FAILED:${command}:${result.status || 1}`)
    return { command, result: 'PASS' }
  })
} finally {
  if (syntheticRegressionData.created) fs.rmSync(syntheticRegressionData.dataRoot, { recursive: true, force: true })
}
const runId = `DEV040-R2-S1B-${new Date().toISOString().replace(/[-:.]/g, '')}-${randomBytes(4).toString('hex').toUpperCase()}`
const dir = path.join(root, 'output', 'dev-040-r2', 's1b', runId)
fs.mkdirSync(dir, { recursive: true })
const files = [
  'Dockerfile',
  'ai-doc/specs/DEV-040-jenfu-platform-entitlement-user-integration.md',
  'ai-doc/specs/DEV-040-release-recovery-reference.md',
  'ai-doc/specs/DEV-060-app-scoped-frontend-permission-projection.md',
  'ai-doc/specs/DEV-052-managed-identity-lifecycle-producer-contract.md',
  'ai-doc/qa/DEV-040-R2-independent-production-release-validation-plan.md',
  'ai-doc/dev_task.md', 'ai-doc/documentation_map.md',
  'config/release/dev040-orgmaster-independent-production-v3.json', 'config/release/dev040-production-release-infra-plan.json',
  'scripts/lib/dev040-orgmaster-independent-release.mjs', 'scripts/dev040-orgmaster-independent-release.mjs',
  'scripts/lib/dev058-role-policy-migration.mjs', 'scripts/lib/dev059-fms-authority-migration.mjs',
  'scripts/lib/dev057-erp-expense-migration.mjs', 'scripts/dev057-erp-expense-migration.test.mjs',
  'scripts/lib/dev060-fms-catalog-activation-migration.mjs',
  'scripts/lib/dev057-projed-external-migration.mjs', 'scripts/lib/dev057-projed-external-migration.test.mjs',
  'server/orgmasterProjedExternal.ts', 'server/orgmasterProjedExternalApi.ts', 'server/orgmasterProjedExternal.test.ts',
  'src/governance/projedExternal.ts', 'src/components/GovernanceProjedExternal.tsx', 'src/components/GovernanceProjedExternal.test.tsx',
  'scripts/test-dev057-projed-external-postgres.mjs', 'scripts/lib/dev057-projed-external-http-fixture.mjs',
  'scripts/lib/dev057-projed-principal-migration.mjs', 'scripts/lib/dev057-projed-principal-migration.test.mjs',
  'scripts/dev057-projed-principal-postgres.mjs', 'contracts/projed-principal/v1/publication.schema.json',
  'server/orgmasterProjedPrincipalApi.ts', 'server/orgmasterProjedPrincipalApi.test.ts',
  'server/orgmasterProjedPrincipalRepository.ts', 'server/orgmasterProjedPrincipalRepository.test.ts',
  'server/orgmasterProjedPrincipalService.ts', 'server/orgmasterProjedPrincipalService.test.ts',
  'scripts/lib/dev070-administration-migration.mjs', 'scripts/dev070-administration-migration.test.mjs',
  'scripts/dev070-administration-contracts.mjs', 'scripts/lib/dev070-administration-contracts.mjs',
  'scripts/dev070-bootstrap-seed.mjs', 'scripts/dev070-fms-administration-initialization-contract.mjs',
  'scripts/dev070-initialize-platform-administrator.mjs', 'scripts/lib/dev070-administration-owner.mjs',
  'scripts/dev070-initialize-platform-administrator.test.mjs', 'scripts/qc-dev070-administration-postgres.test.mjs',
  'scripts/qc-dev070-fms-display-postgres.mjs', 'scripts/qc-dev070-administration-postgres.mjs', 'scripts/lib/dev070-administration-postgres-fixture.mjs',
  'scripts/dev070-enrollment-contract.mjs', 'scripts/dev070-administration-lifecycle-contract.mjs', 'scripts/dev070-fms-catalog-initialization-activation-contract.mjs',
  'scripts/dev070-enrollment-owner-operation.mjs', 'scripts/dev070-production-enrollment-intent-runner.mjs', 'scripts/dev070-enrollment-owner-operation.test.mjs', 'scripts/qc-dev070-enrollment-postgres.mjs',
  'server/orgmasterAdministrationEnrollment.ts', 'server/orgmasterAdministrationEnrollmentApi.ts', 'server/orgmasterAdministrationEnrollment.test.ts',
  'server/orgmasterAdministrationLifecycle.ts', 'server/orgmasterAdministrationLifecycleApi.ts', 'server/orgmasterAuthApi.ts', 'server/orgmasterServer.ts', 'server/orgmasterAdministrationApi.ts',
  'scripts/check-shared-database-boundary.mjs', 'scripts/dev070-local-administration-owner.mjs', 'scripts/lib/dev070-local-administration-owner.mjs', 'scripts/dev070-local-administration-owner.test.mjs', 'scripts/qc-dev070-local-administration-owner-postgres.mjs',
  'db/migrations/local/046_dev070_local_administration_bridge_v1.sql', 'db/dev-010/070_local_orgmaster_administration_owner_bootstrap_v1.sql',
  'server/orgmasterLocalAdministrationRuntime.ts', 'server/orgmasterLocalAdministrationRuntime.test.ts', 'server/orgmasterLocalAdministrationComposition.test.ts',
  'server/orgmasterPrincipalLifecycleClient.ts', 'server/orgmasterFirebaseIdentityProvider.ts', 'server/orgmasterManagedDirectoryPort.ts', 'vite.config.ts',
  'server/financialCatalogInitializationAdoption.ts', 'server/financialCatalogInitializationOwnerHttp.ts', 'server/financialCatalogActivationStore.ts',
  'server/governanceReduction.ts', 'server/orgmasterGovernanceStore.ts',
  'src/components/GovernanceAdministrators.tsx', 'src/components/GovernanceCenter.tsx', 'src/components/FmsCatalogActivationWorkspace.tsx',

  'ai-doc/specs/DEV-070-platform-super-admin-authority-contract.md',
  ...['contracts/orgmaster-administration/v1', 'contracts/orgmaster-administration/v5', 'contracts/orgmaster-administration-bootstrap/v1', 'contracts/orgmaster-fms-authority/v3', 'contracts/orgmaster-fms-administration-initialization/v1', 'contracts/ai-pdm-role-policy-catalog/v3', 'contracts/orgmaster-administration-enrollment/v1', 'contracts/orgmaster-administration-lifecycle/v1', 'contracts/orgmaster-fms-catalog-initialization-activation/v1', 'contracts/fms-catalog-initialization-handoff/v1'].flatMap(directory => fs.readdirSync(path.join(root, directory)).filter(name => name.endsWith('.json')).map(name => `${directory}/${name}`)),
  'scripts/dev040-orgmaster-independent-release.test.mjs', 'scripts/dev040-production-migration-runner.mjs',
  'scripts/dev040-production-migration-runner.test.mjs', 'scripts/qc-dev-040-r2-independent-release.mjs',
  'scripts/lib/orgmaster-production-database.mjs', 'scripts/lib/orgmaster-production-database.test.mjs',
  'scripts/dev040-tool-image-rotation.mjs', 'scripts/dev040-tool-image-rotation.test.mjs',
  'scripts/lib/dev040-git-archive.mjs', 'scripts/lib/dev040-git-archive.test.mjs',
  'scripts/lib/dev040-tool-image-build.mjs', 'scripts/lib/dev040-tool-image-build.test.mjs',
  'scripts/lib/dev040-tool-image-rotation.mjs', 'scripts/lib/dev040-tool-image-rotation.test.mjs',
  'scripts/lib/dev040-tool-terraform.mjs', 'scripts/lib/dev040-tool-terraform.test.mjs',
  'scripts/production-tool-packaging.test.mjs', 'scripts/dev057-production-v4-catalog-readback-runner.mjs',
  'scripts/lib/dev040-tool-inputs.test.mjs',
  'scripts/lib/dev070-catalog-packaging-inputs.mjs',
  'scripts/dev057-production-v4-catalog-readback-runner.test.mjs',
  'scripts/dev014-production-lifecycle-readback.mjs', 'scripts/dev014-production-lifecycle-readback.test.mjs',
  'scripts/lib/dev014-lifecycle-v2-readback.mjs',
  'scripts/dev057-production-principal-pair-diagnostic-runner.mjs', 'scripts/dev057-production-principal-pair-diagnostic-runner.test.mjs',
  'server/aiPdmRoleCatalogRepository.ts', 'server/aiPdmDynamicRoleCatalog.ts', 'src/governance/aiPdmRoleSchema.ts',
  'src/governance/aiPdmStaticV8Catalog.ts', 'scripts/dev070-catalog-runtime-smoke.mjs', 'scripts/dev015-runtime-security-smoke.mjs',
  'config/catalogs/.gitattributes', '.github/workflows/production-source-qc.yml',
  ...['v5', 'v6', 'v7', 'v8'].map(version => `config/catalogs/ai-pdm-role-catalog.${version}.json`),
  'contracts/jenfu-platform-entitlement/v1/fixtures/application-role-catalog.sample.json',
  'scripts/qc-dev-047-postgres.mjs', 'scripts/qc-dev-052-contract.mjs',
  'scripts/lib/dev049-production-admission.mjs', 'scripts/dev049-production-admission-runner.mjs', 'scripts/dev049-production-admission.test.mjs',
  'scripts/dev014-production-managed-link-runner.mjs', 'scripts/dev014-production-managed-link-runner.test.mjs',
  'scripts/lib/dev012-owner-release-runtime.mjs', 'scripts/lib/dev012-owner-stage-executor.mjs', 'scripts/lib/dev015-gcc-applicability.mjs', 'scripts/lib/dev015-gcc-aligned-new-applicability.mjs', 'scripts/dev015-aligned-new-loader-inspection.cjs', 'scripts/dev015-aligned-new-loader-inspection.test.mjs', 'scripts/dev015-gcc-aligned-new-applicability.test.mjs', 'config/release/dev015-gcc-aligned-new-applicability.json', 'scripts/dev015-native-image-inventory.cjs', 'scripts/dev015-gcc-applicability.test.mjs', 'config/release/dev015-gcc-pbds-applicability.json', 'scripts/lib/dev012-production-migration-runner.mjs',
  'scripts/dev012-owner-release-runtime.test.mjs', 'scripts/dev012-owner-stage-executor.test.mjs', 'scripts/dev057-principal-activation-transport.test.mjs',
  'scripts/lib/dev040-routine-release.mjs', 'scripts/dev040-routine-release.test.mjs', 'scripts/dev040-deploy-production.mjs',
  'scripts/lib/dev040-app-artifact-reuse.mjs', 'scripts/dev057-smoke-credential-rotation.mjs', 'scripts/lib/dev057-smoke-rotation-continuation.mjs',
  'scripts/dev014-lifecycle-scheduler.mjs', 'scripts/lib/dev014-lifecycle-scheduler-contract.mjs',
  'scripts/lib/dev014-lifecycle-activation-prerequisites.mjs', 'scripts/lib/dev014-lifecycle-activation-prerequisites.test.mjs',
  'scripts/lib/dev014-platform-011-consumer-entry.fixture.json', 'scripts/lib/dev014-principal-lifecycle-release.mjs',
  'scripts/dev014-managed-lifecycle-plan-gate.mjs', 'scripts/lib/dev014-managed-lifecycle-plan-gate.mjs',
  'scripts/lib/dev014-managed-lifecycle-plan-gate.test.mjs', 'config/release/dev014-managed-lifecycle-production-plan.json',
  ...fs.readdirSync(path.join(root, 'infra/google-cloud/dev014-managed-lifecycle')).filter(name => name.endsWith('.tf') || name === '.terraform.lock.hcl').map(name => `infra/google-cloud/dev014-managed-lifecycle/${name}`),
  'scripts/lib/dev057-principal-contract-release.mjs',
  'scripts/lib/dev012-owner-prerequisite-producer.mjs', 'scripts/dev012-owner-prerequisite-producer.test.mjs',
  'src/auth/AuthGate.tsx', 'src/auth/AuthGate.test.tsx', 'src/App.tsx', 'src/components/DirectoryDetailPanel.tsx', 'src/components/DirectoryDetailPanel.test.tsx',
  '.github/workflows/deploy-orgmaster-independent-production.yml',
  'server/orgmasterDatabase.ts', 'server/dev010DatabaseBoundary.test.ts', 'AGENTS.md', 'package.json',
  ...['tools/dev-040/abort-controller', 'infra/google-cloud/dev-040-production-release'].flatMap((directory) => fs.readdirSync(path.join(root, directory)).filter((name) => fs.statSync(path.join(root, directory, name)).isFile()).map((name) => `${directory}/${name}`)),
  ...fs.readdirSync(path.join(root, 'db/migrations')).filter((name) => name.endsWith('.sql')).map((name) => `db/migrations/${name}`),
].sort()
const sourceSnapshotSha256 = createHash('sha256').update(files.map((file) => `${file}\0${createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')}`).join('\n')).digest('hex')
const currentProfile = JSON.parse(fs.readFileSync(path.join(root, 'config/release/dev040-orgmaster-independent-production-v3.json'), 'utf8'))
const report = { schemaVersion: 'jenfu.dev040.r2.s1b-owner-report.v2', runId, ownerApplicationId: 'orgmaster', caseId: 'S1B-21', result: 'PASS', sourceFiles: files, sourceSnapshotAlgorithm: 'sha256(file-null-sha256-bytes)', sourceSnapshotSha256, contractSha256: currentProfile.contractSha256, contractVersion: currentProfile.profileVersion, evidenceScope: 'LOCAL_CONTRACT', releaseAuthority: false, ownerExitCommands: [{ command: 'npm run test:dev-040:r2', result: 'PASS' }, { command: 'npm run qc:dev-040:r2', result: 'SELF' }, ...ownerExitCommands], providerMutationSummary: { cloud: 0, database: 0, traffic: 0, credentials: 0, sibling: 0 }, cleanup: { runtime: 0, ports: 0, containers: 0, temporaryFiles: 0 }, createdAt: new Date().toISOString() }
report.evidenceSha256 = createHash('sha256').update(JSON.stringify(report)).digest('hex')
fs.writeFileSync(path.join(dir, 'owner-report.json'), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' })
process.stdout.write(`DEV-040 R2 continuous QC PASS ${path.relative(root, dir)}\n`)
