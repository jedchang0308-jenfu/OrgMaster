const REVISION = /^[a-f0-9]{40}$/u
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u
const BRANCH = /^[A-Za-z0-9._/-]+$/u

function fail(code) { throw new Error(`DEV012_OFFICIAL_SOURCE_REVIEW_${code}`) }

export function latestSuccessfulProductionSourceQc(checks, revision) {
  const runs = checks?.check_runs
  if (!Array.isArray(runs) || checks.total_count > runs.length) return null
  const latest = runs.filter(check => check.name === 'Production Source QC' &&
    check.app?.id === 15368 && check.head_sha === revision).sort((a, b) => b.id - a.id)[0]
  return Number.isSafeInteger(latest?.id) && latest.id > 0 &&
    latest.status === 'completed' && latest.conclusion === 'success' ? latest : null
}

/** Provider readback for the owner workflow's exact official merge commit and reviewed PR head. */
export async function verifyOfficialMergedSource({ repository, branch, revision,
  sourceTree, token, rulesetId = null, requireSourceQc = false, fetchImpl = fetch }) {
  if (!REPOSITORY.test(repository ?? '') || !BRANCH.test(branch ?? '') ||
      !REVISION.test(revision ?? '') || !REVISION.test(sourceTree ?? '') ||
      typeof token !== 'string' || token.length < 20) fail('INPUT_INVALID')
  const read = async (path) => {
    let response
    try {
      response = await fetchImpl(`https://api.github.com/repos/${repository}/${path}`, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' },
      })
    } catch { fail('PROVIDER_READ_FAILED') }
    if (!response?.ok) fail('PROVIDER_READ_FAILED')
    try { return await response.json() } catch { fail('PROVIDER_JSON_INVALID') }
  }
  const encodedBranch = branch.split('/').map(encodeURIComponent).join('/')
  const [official, commit, pulls] = await Promise.all([
    read(`branches/${encodedBranch}`),
    read(`git/commits/${revision}`),
    read(`commits/${revision}/pulls?per_page=100`),
  ])
  if (official?.name !== branch || official?.commit?.sha !== revision ||
      commit?.sha !== revision || commit?.tree?.sha !== sourceTree) {
    fail('OFFICIAL_REF_MISMATCH')
  }
  if (official.protected !== true) fail('BRANCH_UNPROTECTED')
  const requiredChecks = ['Production Source QC']
  const expectedRulesetId = rulesetId
  const rules = await read(`rules/branches/${encodedBranch}?per_page=100`)
  if (!Array.isArray(rules)) fail('SMALL_TEAM_PROTECTION_INVALID')
  const sameRuleset = rules.filter((rule) => rule?.ruleset_id === expectedRulesetId)
  const byType = new Map(sameRuleset.map((rule) => [rule.type, rule]))
  const pr = byType.get('pull_request')?.parameters
  const checks = byType.get('required_status_checks')?.parameters?.required_status_checks
  if (!Number.isInteger(expectedRulesetId) ||
      !byType.has('deletion') || !byType.has('non_fast_forward') ||
      pr?.required_approving_review_count !== 0 ||
      pr?.require_code_owner_review !== false ||
      pr?.require_last_push_approval !== false ||
      pr?.require_extra_approval_for_unattributed_changes !== false ||
      !pr?.allowed_merge_methods?.includes('merge') ||
      !Array.isArray(checks) ||
      requiredChecks.some((name) => !checks.some((check) =>
        check.context === name && check.integration_id === 15368))) {
    fail('SMALL_TEAM_PROTECTION_INVALID')
  }
  if (!Array.isArray(pulls)) fail('PULLS_INVALID')
  const matches = pulls.filter((pull) => pull?.state === 'closed' &&
    pull?.base?.repo?.full_name === repository && pull?.base?.ref === branch &&
    pull?.merge_commit_sha === revision &&
    Number.isInteger(pull?.number) && pull.number > 0 &&
    Number.isFinite(Date.parse(pull?.merged_at)))
  if (matches.length !== 1) fail('MERGED_PR_NOT_UNIQUE')
  const parents = commit.parents
  const baseParent = parents?.[0]?.sha
  const reviewedHead = parents?.[1]?.sha
  if (!Array.isArray(parents) || parents.length !== 2 ||
      !REVISION.test(baseParent ?? '') || !REVISION.test(reviewedHead ?? '') ||
      matches[0].base?.sha !== baseParent || matches[0].head?.sha !== reviewedHead) {
    fail('MERGED_PR_PARENT_MISMATCH')
  }
  let sourceQc = null
  if (requireSourceQc) {
    sourceQc = latestSuccessfulProductionSourceQc(await read(`commits/${reviewedHead}/check-runs?filter=all&per_page=100`), reviewedHead)
    if (!sourceQc) fail('REQUIRED_SOURCE_QC_MISSING')
  }
  return { schemaVersion: 'jenfu.dev012.official-merged-source.v1',
    repository, branch, sourceRevision: revision, sourceTree,
    branchProtected: true,
    reviewMode: 'SOLO_MAINTAINER_NO_HUMAN_APPROVAL_REQUIRED',
    rulesetId: expectedRulesetId,
    requiredChecks,
    reviewedSourceRevision: reviewedHead,
    pullRequestNumber: matches[0].number,
    pullRequestUrl: matches[0].html_url,
    mergedAt: matches[0].merged_at,
    ...(sourceQc ? { requiredSourceQc: 'SUCCESS', requiredSourceQcCheckId: sourceQc.id } : {}),
    status: 'OFFICIAL_MERGED_PR_VERIFIED' }
}
