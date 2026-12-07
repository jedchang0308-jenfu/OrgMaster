const repository = 'jedchang0308-jenfu/OrgMaster'
const branch = 'master'

export const DEV012_OFFICIAL_SOURCE_REVIEW_WORKFLOW_REFS = Object.freeze([
  `${repository}/.github/workflows/deploy-orgmaster-independent-production.yml@refs/heads/${branch}`,
  `${repository}/.github/workflows/recover-orgmaster-failed-release.yml@refs/heads/${branch}`,
])

export function isOfficialSourceReviewWorkflow(environment = process.env) {
  return environment.GITHUB_ACTIONS === 'true' &&
    environment.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    environment.GITHUB_REPOSITORY === repository &&
    environment.GITHUB_REF === `refs/heads/${branch}` &&
    DEV012_OFFICIAL_SOURCE_REVIEW_WORKFLOW_REFS.includes(environment.GITHUB_WORKFLOW_REF)
}
