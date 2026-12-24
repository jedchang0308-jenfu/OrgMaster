#!/usr/bin/env node
import { AI_ACCESS_ENTRIES, EFFECTIVE_ENTRY, RELEASE_NOTICE_ENTRY } from './lib/dev025-release-notice-contract.mjs'
import { GOVERNANCE_READ_ENTRIES } from './lib/dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_ENTRIES, ERP_EXPENSE_MODE } from './lib/dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_ENTRY, UNIFIED_ROOT_ENTRIES, UNIFIED_ROOT_MODE } from './lib/dev070-unified-root-migration.mjs'
import { PROJET_NAME_ENTRY, PROJET_NAME_MODE } from './lib/dev057-projet-name-migration.mjs'
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { assertDev040ReleaseIntent, assertDev040V3Profile, buildDev040OwnerMigrationBundle, buildDev040MigrationBundleForIntent } from './lib/dev040-orgmaster-independent-release.mjs'
import { ownerFailureContext, createOwnerTransport } from './lib/dev012-owner-release-runtime.mjs'
import { verifyRoutineRelease } from './lib/dev040-routine-release.mjs'
import { assertToolJobLiveReadback } from './lib/dev040-tool-image-rotation.mjs'
import { createGitArchive, createGitSourceIdentity, executeOwnerStage, parseOwnerStageArgs, readGitBlob } from './lib/dev012-owner-stage-executor.mjs'
import { reuseAppArtifactBuild } from './lib/dev040-app-artifact-reuse.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profilePath = 'config/release/dev040-orgmaster-independent-production-v3.json'

async function main() {
  const [profileBytes, n1c] = await Promise.all([fs.readFile(path.join(root, profilePath)), fs.readFile(path.join(root, 'config/dev-010/n1c-orgmaster.json'), 'utf8').then(JSON.parse)])
  const profile = JSON.parse(profileBytes.toString('utf8'))
  assertDev040V3Profile(profile, n1c)
  const args = parseOwnerStageArgs(process.argv.slice(2), profile.artifact.releaseBucket)
  const transport = createOwnerTransport({ token: process.env.GOOGLE_OAUTH_ACCESS_TOKEN ?? '' })
  const sourceFiles = sourceRevision => new Map([...profile.migrations.entries,...ERP_EXPENSE_ENTRIES,...(revisionHasNameReader(root,sourceRevision)?[PROJET_NAME_ENTRY]:[]),...(revisionHasNameReader(root,sourceRevision,UNIFIED_ROOT_ENTRY)?UNIFIED_ROOT_ENTRIES:[]),...(revisionHasNameReader(root,sourceRevision,RELEASE_NOTICE_ENTRY)?[RELEASE_NOTICE_ENTRY]:[]),...(revisionHasNameReader(root,sourceRevision,EFFECTIVE_ENTRY)?[EFFECTIVE_ENTRY]:[]),...AI_ACCESS_ENTRIES.filter(entry=>revisionHasNameReader(root,sourceRevision,entry)),...GOVERNANCE_READ_ENTRIES].map(entry => [entry.path, readGitBlob(root, entry.path, sourceRevision)]))
  const buildMigrationBundle = (sourceRevision, context = {}) => {
    const files = sourceFiles(sourceRevision)
    return buildDev040OwnerMigrationBundle(profile, buildOrgmasterPackage(n1c), files, sourceRevision, context)
  }
  const result = await executeOwnerStage({
    ...args, profile, profileSha256: createHash('sha256').update(readGitBlob(root, profilePath)).digest('hex'), transport,
    validateIntent: (intent, ownerProfile) => {
      assertDev040ReleaseIntent(intent, ownerProfile)
      if (args.stage !== 'rollback') buildDev040MigrationBundleForIntent(profile, buildOrgmasterPackage(n1c),
        sourceFiles(intent.sourceRevision), intent, process.env.OWNER_EXECUTION_MODE ?? 'full_release')
      return intent
    },
    createSourceIdentity: async (sourceRevision) => createGitSourceIdentity(root, sourceRevision),
    createSourceArchive: async (sourceRevision) => createGitArchive(root, sourceRevision),
    buildMigrationBundle,
    verifyRoutineRelease: (input) => verifyRoutineRelease({ ...input, root, profile, transport, buildMigrationBundle,
      executionMode: process.env.OWNER_EXECUTION_MODE ?? 'full_release', readLiveToolJob: false }),
    verifyToolJobReadback: (receipt) => assertToolJobLiveReadback({ profile, transport, receipt }),
    reuseAppArtifact: reuseAppArtifactBuild,
  })
  const migrationOnly = process.env.OWNER_EXECUTION_MODE === 'migration_only'
  process.stdout.write(`${JSON.stringify({ stage: args.stage, ref: result.ref, generation: String(result.metadata.generation), status: 'PASS',
    ...(migrationOnly ? { executionMode: 'migration_only', applicationReleased: false,
      ...(args.stage === 'migrate' ? { result: 'MIGRATION_APPLIED' } : {}) } : {}) })}\n`)
}

main().catch((error) => { process.stderr.write(`${error.code ?? error.message}${ownerFailureContext(error)}\n`); process.exitCode = 1 })

import { execFileSync as inspectSource } from 'node:child_process'
function revisionHasNameReader(root,revision,entry=PROJET_NAME_ENTRY) {
  return inspectSource('git',['ls-tree','--name-only',revision,'--',entry.path],{cwd:root,encoding:'utf8'}).trim() === entry.path
}
