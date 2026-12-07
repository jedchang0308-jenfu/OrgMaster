#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { verifyOfficialMergedSource } from './lib/dev012-official-source-review.mjs'
import { isOfficialSourceReviewWorkflow } from './lib/dev012-official-source-workflow.mjs'

const repository = 'jedchang0308-jenfu/OrgMaster'
const branch = 'master'
async function main(environment = process.env) {
  if (!isOfficialSourceReviewWorkflow(environment)) {
    throw new Error('DEV012_OFFICIAL_SOURCE_REVIEW_WORKFLOW_INVALID')
  }
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const sourceTree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'],
    { encoding: 'utf8' }).trim()
  if (revision !== environment.GITHUB_SHA) {
    throw new Error('DEV012_OFFICIAL_SOURCE_REVIEW_CHECKOUT_MISMATCH')
  }
  const result = await verifyOfficialMergedSource({ repository, branch,
    revision, sourceTree, token: environment.GITHUB_TOKEN, rulesetId: 24077876, requireSourceQc: true })
  process.stdout.write(`${JSON.stringify(result)}\n`)
}

main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1 })
