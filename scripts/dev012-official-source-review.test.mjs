import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyOfficialMergedSource } from './lib/dev012-official-source-review.mjs'
import { DEV012_OFFICIAL_SOURCE_REVIEW_WORKFLOW_REFS, isOfficialSourceReviewWorkflow } from './lib/dev012-official-source-workflow.mjs'

const repository = 'jedchang0308-jenfu/OrgMaster'
const branch = 'master'
const revision = 'a'.repeat(40)
const sourceTree = 'b'.repeat(40)
const baseRevision = 'd'.repeat(40)
const reviewedHeadRevision = 'c'.repeat(40)
const input = { repository, branch, revision, sourceTree, token: 'x'.repeat(25),
  rulesetId: 24077876 }

test('official source review accepts only the production owner or rollback-only recovery workflow on master', () => {
  const base = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REPOSITORY: repository, GITHUB_REF: 'refs/heads/master' }
  assert.equal(DEV012_OFFICIAL_SOURCE_REVIEW_WORKFLOW_REFS.length, 2)
  for (const GITHUB_WORKFLOW_REF of DEV012_OFFICIAL_SOURCE_REVIEW_WORKFLOW_REFS) {
    assert.equal(isOfficialSourceReviewWorkflow({ ...base, GITHUB_WORKFLOW_REF }), true)
  }
  for (const change of [
    { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_REPOSITORY: 'fork/OrgMaster' },
    { GITHUB_REF: 'refs/heads/feature' },
    { GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/foreign.yml@refs/heads/master` },
  ]) assert.equal(isOfficialSourceReviewWorkflow({ ...base, ...change }), false)
})

function provider({ officialChange = {}, rulesChange = null, commitChange = {}, pullsChange = null, checks = {},
  status = 200 } = {}) {
  let requests = 0
  const fetchImpl = async (url, options) => {
    requests += 1
    assert.equal(options.headers.authorization, `Bearer ${input.token}`)
    if (status !== 200) return new Response('', { status })
    if (url.endsWith(`/branches/${branch}`)) return new Response(JSON.stringify({
      name: branch, protected: true, commit: { sha: revision }, ...officialChange,
    }))
    if (url.includes(`/rules/branches/${branch}?`)) return new Response(JSON.stringify(
      rulesChange ?? [
        { ruleset_id: 24077876, type: 'deletion' },
        { ruleset_id: 24077876, type: 'non_fast_forward' },
        { ruleset_id: 24077876, type: 'pull_request', parameters: {
          required_approving_review_count: 0,
          require_code_owner_review: false, require_last_push_approval: false,
          require_extra_approval_for_unattributed_changes: false,
          allowed_merge_methods: ['merge'],
        } },
        { ruleset_id: 24077876, type: 'required_status_checks', parameters: {
          required_status_checks: ['Production Source QC'].map((context) => ({
            context, integration_id: 15368,
          })),
        } },
      ]))
    if (url.endsWith(`/git/commits/${revision}`)) return new Response(JSON.stringify({
      sha: revision, tree: { sha: sourceTree }, parents: [{ sha: baseRevision }, { sha: reviewedHeadRevision }], ...commitChange,
    }))
    if (url.includes(`/commits/${revision}/pulls?`)) return new Response(JSON.stringify(
      pullsChange ?? [{ number: 64, state: 'closed',
        base: { repo: { full_name: repository }, ref: branch, sha: baseRevision },
        head: { sha: reviewedHeadRevision },
        merge_commit_sha: revision, merged_at: '2026-09-27T11:38:10Z',
        html_url: 'https://github.com/jedchang0308-jenfu/OrgMaster/pull/64' }] ))
    if (url.endsWith(`/commits/${reviewedHeadRevision}/check-runs?filter=all&per_page=100`)) return new Response(JSON.stringify(checks))
    throw new Error('UNEXPECTED_PROVIDER_URL')
  }
  return { fetchImpl, requests: () => requests }
}

test('accepts an exact merged PR on the protected official branch', async () => {
  const fake = provider()
  const result = await verifyOfficialMergedSource({ ...input, fetchImpl: fake.fetchImpl })
  assert.equal(result.status, 'OFFICIAL_MERGED_PR_VERIFIED')
  assert.equal(result.branchProtected, true)
  assert.equal(result.pullRequestNumber, 64)
  assert.equal(result.reviewedSourceRevision, reviewedHeadRevision)
  assert.equal(result.reviewMode, 'SOLO_MAINTAINER_NO_HUMAN_APPROVAL_REQUIRED')
  assert.equal(fake.requests(), 4)
})

test('prepare reuses only the latest successful required check for the exact merged PR head', async () => {
  const required = { id: 101, name: 'Production Source QC', app: { id: 15368 }, head_sha: reviewedHeadRevision,
    status: 'completed', conclusion: 'success' }
  const fake = provider({ checks: { total_count: 1, check_runs: [required] } })
  const accepted = await verifyOfficialMergedSource({ ...input, requireSourceQc: true, fetchImpl: fake.fetchImpl })
  assert.equal(accepted.requiredSourceQc, 'SUCCESS')
  assert.equal(accepted.requiredSourceQcCheckId, required.id)
  assert.equal(accepted.reviewedSourceRevision, reviewedHeadRevision)
  assert.equal(fake.requests(), 5)
  for (const checks of [
    { check_runs: [] },
    { total_count: 2, check_runs: [required] },
    { check_runs: [{ ...required, head_sha: revision }] },
    { check_runs: [{ ...required, app: { id: 1 } }] },
    { check_runs: [required, { ...required, id: 102, conclusion: 'failure' }] },
    { check_runs: [required, { ...required, id: 102, status: 'queued', conclusion: null }] },
  ]) await assert.rejects(verifyOfficialMergedSource({ ...input, requireSourceQc: true,
    fetchImpl: provider({ checks }).fetchImpl }), /REQUIRED_SOURCE_QC_MISSING/u)
})

test('rejects incomplete or wrong ruleset', async () => {
  for (const rulesChange of [[], [{ ruleset_id: 24077876, type: 'pull_request',
    parameters: { required_approving_review_count: 1 } }]]) {
    await assert.rejects(verifyOfficialMergedSource({ ...input,
      fetchImpl: provider({ rulesChange }).fetchImpl }), /SMALL_TEAM_PROTECTION_INVALID/u)
  }
})

test('rejects an unprotected official branch before release', async () => {
  await assert.rejects(verifyOfficialMergedSource({ ...input,
    fetchImpl: provider({ officialChange: { protected: false } }).fetchImpl }),
  /BRANCH_UNPROTECTED/u)
})

test('rejects direct push, wrong base, ambiguous PR and source drift', async () => {
  for (const fake of [
    provider({ pullsChange: [] }),
    provider({ pullsChange: [{ number: 1, state: 'closed',
      base: { repo: { full_name: repository }, ref: 'feature' },
      merge_commit_sha: revision, merged_at: '2026-09-27T11:38:10Z' }] }),
    provider({ pullsChange: [1, 2].map((number) => ({ number, state: 'closed',
      base: { repo: { full_name: repository }, ref: branch },
      merge_commit_sha: revision, merged_at: '2026-09-27T11:38:10Z' })) }),
  ]) await assert.rejects(verifyOfficialMergedSource({ ...input,
    fetchImpl: fake.fetchImpl }), /MERGED_PR_NOT_UNIQUE/u)
  await assert.rejects(verifyOfficialMergedSource({ ...input,
    fetchImpl: provider({ officialChange: { commit: { sha: 'c'.repeat(40) } } }).fetchImpl }),
  /OFFICIAL_REF_MISMATCH/u)
  await assert.rejects(verifyOfficialMergedSource({ ...input,
    fetchImpl: provider({ commitChange: { tree: { sha: 'c'.repeat(40) } } }).fetchImpl }),
  /OFFICIAL_REF_MISMATCH/u)
  await assert.rejects(verifyOfficialMergedSource({ ...input,
    fetchImpl: provider({ commitChange: { parents: [{ sha: baseRevision }, { sha: 'f'.repeat(40) }] } }).fetchImpl }),
  /MERGED_PR_PARENT_MISMATCH/u)
})

test('provider denial fails closed and malformed input makes no request', async () => {
  await assert.rejects(verifyOfficialMergedSource({ ...input,
    fetchImpl: provider({ status: 403 }).fetchImpl }), /PROVIDER_READ_FAILED/u)
  const fake = provider()
  await assert.rejects(verifyOfficialMergedSource({ ...input, token: '',
    fetchImpl: fake.fetchImpl }), /INPUT_INVALID/u)
  assert.equal(fake.requests(), 0)
})
