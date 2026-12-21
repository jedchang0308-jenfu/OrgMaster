import { assertUnifiedRootReleaseAuthority } from './dev070-unified-root-migration.mjs'
import { canonicalize } from './dev012-production-migration-runner.mjs'
import { AI_CONNECTION_MODE, assertAiConnectionReleaseAuthority } from './dev074-ai-connection-migration.mjs'

import { PROJET_NAME_MODE, assertProjetNameReleaseAuthority } from './dev057-projet-name-migration.mjs'

const same = (a, b) => a != null && b != null && canonicalize(a) === canonicalize(b)
function deny(code = 'AI_CONNECTION_AUTHORITY_INVALID') { throw Object.assign(new Error(code), { code }) }

// The runner's existing authority contract covers the tool leg only. The
// executor also verifies the sealed smoke plan and live job before migration.
export function assertAiDeploymentAuthority(values, intent) {
  return verifyPairedAuthority(values, intent, assertAiConnectionReleaseAuthority)
}

export function assertProjetNameDeploymentAuthority(values, intent) {
  const { infra } = values
  // Only the applied V25 pair is eligible for a successor. The routine
  // verifier also compares both tool trees, ancestry and live Job receipts.
  if (infra?.mutationProfile === 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION' && infra.sourceRevision !== intent.sourceRevision) {
    const sealed = '73ab0186c6fc7d58437901c8e19a6a5d7838fa89'
    if (!/^[a-f0-9]{40}$/u.test(intent.sourceRevision) || infra.sourceRevision !== sealed ||
        intent.infraReceiptRef?.sha256 !== 'cb77dd001f6c3ed7365d1152cbf618ae11e458b2611a3565f791d3782ea649a2' ||
        infra.smokeRotation?.nextVersion !== '25' ||
        infra.smokeRotation?.toolRotationRef?.sha256 !== '0da73348b708e5c78b6e14fb2759bcf4e03cb8358d7ab9fc139f157595ae0f71' ||
        infra.smokeRotation.toolRotationRef.uri !== 'gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/'+sealed+'/app-infra.json') deny('PROJET_NAME_AUTHORITY_INVALID')
    return verifyPairedAuthority(values, intent, assertProjetNameReleaseAuthority, sealed)
  }
  return verifyPairedAuthority(values, intent, assertProjetNameReleaseAuthority)
}

export function verifyPairedAuthority({ readiness, authorization, infra }, intent, checkAuthority, receiptSource = intent?.sourceRevision) {
  if (infra?.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION') {
    return checkAuthority(readiness, authorization, intent)
  }
  const proof = infra.smokeRotation
  const ref = intent.infraReceiptRef
  const unified = checkAuthority === assertUnifiedRootReleaseAuthority
  if (unified && (proof?.previousVersion !== '25' || proof.nextVersion !== '26' || proof.toolRotationRef?.sha256 !== '48eeb2ea1f1c6563f63311cf5d6678d406e4684f72ad2c498ba4d6f694443cf9' || proof.platformCredentialRef !== undefined || infra.platformCredentialRef !== undefined)) deny('UNIFIED_ROOT_AUTHORITY_INVALID')
  if (proof?.schemaVersion !== 'orgmaster.smoke-credential-rotation.v1' || infra.toolRotation ||
      infra.sourceRevision !== receiptSource || !/^[a-f0-9]{40}$/u.test(intent.sourceRevision) ||
      !/^[1-9][0-9]*$/u.test(proof.nextVersion) || proof.nextVersion !== infra.candidateSmokeRefreshTokenSecretVersion ||
      ref?.uri !== `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-SMOKE-V${proof.nextVersion}-${receiptSource.slice(0,12).toUpperCase()}/app-infra.json` ||
      !/^[a-f0-9]{64}$/u.test(ref.sha256) || !same(proof.baselineIntentRef, intent.baselineIntentRef) ||
      (!unified && !same(proof.platformCredentialRef, infra.platformCredentialRef)) || !same(proof.credentialEvidenceRef, infra.credentialEvidenceRef) ||
      !same(proof.toolRotationRef, readiness.toolRotationRef)) deny()
  return checkAuthority(readiness, authorization, { ...intent, infraReceiptRef: proof.toolRotationRef })
}

export const verifyAiPredecessorJob = input => verifyPredecessorJob(input, AI_CONNECTION_MODE)
export const verifyProjetNamePredecessorJob = input => verifyPredecessorJob(input, PROJET_NAME_MODE)

export async function verifyPredecessorJob({ profile, transport, intent, infra, routine, verifyToolJobReadback }, requiredMode) {
  const evidence = routine.toolImageRotationPredecessor
  const ref = routine.smokeRotationContinuation?.toolRotationRef
  if (!verifyToolJobReadback || routine.controlledTransition?.releaseMode !== requiredMode ||
      !same(routine.smokeRotationContinuation?.infraReceiptRef, intent.infraReceiptRef) ||
      !same(ref, infra.smokeRotation?.toolRotationRef) || evidence?.migrationRunnerDigest !== infra.migrationRunnerDigest ||
      evidence?.evidenceScope !== 'OWNER_SEALED_TOOL_IMAGE_ROTATION' || evidence.ddlExecuted !== 0) deny('TOOL_JOB_READBACK_REQUIRED')
  const tool = await transport.readJson(ref, profile.artifact.releaseBucket, ['receipts/tool-rotations'])
  if (!same(tool.ref, ref) || tool.value.sourceRevision !== evidence.sourceRevision ||
      tool.value.migrationRunnerDigest !== infra.migrationRunnerDigest ||
      (await verifyToolJobReadback(tool.value))?.migrationRunnerDigest !== infra.migrationRunnerDigest) deny('TOOL_JOB_READBACK_REQUIRED')
}
