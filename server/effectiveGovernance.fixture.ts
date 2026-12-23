import { GOVERNANCE_PUBLICATION_HASH_FORMAT, publicationSnapshotHash } from '../src/governance/commands'
import type { GovernanceDocumentV3 } from '../src/governance/types'
import { appendGovernanceAudit } from './orgmasterGovernanceStore'

export function bindActiveFixture(document: GovernanceDocumentV3) {
  const version = document.publishedVersions.find(row => row.id === document.activePolicyVersionId)
  if (version?.kind !== 'assignment-governance-v3') throw Error('missing active fixture')
  const {kind, policy, organizationSnapshot, externalRoleCatalogs, effectState} = version
  version.hashFormat = GOVERNANCE_PUBLICATION_HASH_FORMAT
  version.snapshotHash = publicationSnapshotHash({kind, policy, organizationSnapshot, externalRoleCatalogs, effectState})
  document.auditEvents = appendGovernanceAudit(document, {commandId: 'fixture-' + document.auditEvents.length, reason: 'fixture'},
    {principalId: version.publishedByPrincipalId ?? 'owner', employeeId: null, issuer:'fixture', subject:'fixture', bootstrap: true},
    {action:'PUBLISH_ASSIGNMENTS', entityType:'assignmentVersion', entityId:version.id, beforeHash:null, afterHash:version.snapshotHash},
    version.publishedAt).auditEvents
  return document
}
