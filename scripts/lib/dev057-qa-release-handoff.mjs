import { identityPairHash, sha256 } from './dev057-smoke-credential-reauth.mjs'

const LEGACY = Object.freeze({ principalId: 'principal-firebase-b71682bf0d7cc5596b48dfad991e4096', employeeId: 'employee-shijie' })
const QA = Object.freeze({ issuer: 'https://securetoken.google.com/jenfu-platform-prod', subject: 'tshwQqjEIAPUqGtRDPVfh7aa3tH2',
  principalId: 'principal-managed:c6243d36-acca-4d62-9ddd-ed663633f19f', employeeId: '01a29b79-49f5-77d5-ad7d-2fbaf3dbbb1e' })
const keys = value => Object.keys(value ?? {}).sort().join(',')

export function unwrapQaReleaseHandoff(value) {
  if (value?.schemaVersion !== 'jenfu.dev015.qa-release-handoff.v1') {
    const version = Number(value?.secret?.newVersion)
    if (version === 22 && (value.secret.previousVersion !== '21' || value.secret.newVersion !== '22' ||
        value.principalId !== LEGACY.principalId || value.employeeId !== LEGACY.employeeId ||
        value.identityPairSha256 === identityPairHash(QA.issuer, QA.subject))) throw Error('LEGACY_BRIDGE_INVALID')
    if (version < 23) return { receipt: value, actor: LEGACY }
    if (!Number.isSafeInteger(version) || version === 23 ||
        value?.identityPairSha256 !== identityPairHash(QA.issuer, QA.subject) ||
        value?.principalId !== QA.principalId || value?.employeeId !== QA.employeeId) throw Error('QA_HANDOFF_INVALID')
    return { receipt: value, actor: QA }
  }
  const { receiptSha256, ...core } = value
  const { legacy, receipt } = value
  if (keys(value) !== ['schemaVersion','legacy','receipt','releaseAuthority','credentialMaterialPresent','receiptSha256'].sort().join(',') ||
      value.releaseAuthority !== false || value.credentialMaterialPresent !== false || receiptSha256 !== sha256(core) ||
      keys(legacy) !== ['identityPairSha256','principalId','employeeId','localLogout'].sort().join(',') ||
      legacy.principalId !== LEGACY.principalId || legacy.employeeId !== LEGACY.employeeId || legacy.localLogout !== true ||
      !/^[a-f0-9]{64}$/u.test(legacy.identityPairSha256 ?? '') ||
      legacy.identityPairSha256 === identityPairHash(QA.issuer, QA.subject) ||
      receipt?.secret?.previousVersion !== '22' || receipt?.secret?.newVersion !== '23' ||
      receipt?.principalId !== QA.principalId || receipt?.employeeId !== QA.employeeId ||
      receipt?.identityPairSha256 !== identityPairHash(QA.issuer, QA.subject)) throw Error('QA_HANDOFF_INVALID')
  return { receipt, actor: QA }
}
