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
  return verifyPairedAuthority(values, intent, assertProjetNameReleaseAuthority)
}

function verifyPairedAuthority({ readiness, authorization, infra }, intent, checkAuthority) {
  if (infra?.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION') {
    return checkAuthority(readiness, authorization, intent)
  }
  const proof = infra.smokeRotation
  const ref = intent.infraReceiptRef
  if (proof?.schemaVersion !== 'orgmaster.smoke-credential-rotation.v1' || infra.toolRotation ||
      infra.sourceRevision !== intent.sourceRevision || !/^[a-f0-9]{40}$/u.test(intent.sourceRevision) ||
      !/^[1-9][0-9]*$/u.test(proof.nextVersion) || proof.nextVersion !== infra.candidateSmokeRefreshTokenSecretVersion ||
      ref?.uri !== `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-SMOKE-V${proof.nextVersion}-${intent.sourceRevision.slice(0,12).toUpperCase()}/app-infra.json` ||
      !/^[a-f0-9]{64}$/u.test(ref.sha256) || !same(proof.baselineIntentRef, intent.baselineIntentRef) ||
      !same(proof.platformCredentialRef, infra.platformCredentialRef) || !same(proof.credentialEvidenceRef, infra.credentialEvidenceRef) ||
      !same(proof.toolRotationRef, readiness.toolRotationRef)) deny()
  return checkAuthority(readiness, authorization, { ...intent, infraReceiptRef: proof.toolRotationRef })
}

export const verifyAiPredecessorJob = input => verifyPredecessorJob(input, AI_CONNECTION_MODE)
export const verifyProjetNamePredecessorJob = input => verifyPredecessorJob(input, PROJET_NAME_MODE)

async function verifyPredecessorJob({ profile, transport, intent, infra, routine, verifyToolJobReadback }, requiredMode) {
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
