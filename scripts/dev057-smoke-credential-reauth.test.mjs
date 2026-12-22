import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { canonicalize } from './lib/dev012-owner-release-runtime.mjs'
import { assertOwnerProfile, assertOwnerSourceFence, createdSecretVersion, firebaseApi, githubSecretMetadataCurrent, secretVersion, verifyOldPair } from './dev057-smoke-credential-reauth.mjs'
import { assertSmokeToolSuccessor, assertReleasedSmokeRotationBaseline, assertSharedSmokeWorkflowBaseline, smokeRotationBaselineVersion, smokeRotationToolAdmissionIntent, validateSmokeCredentialChain } from './dev057-smoke-credential-rotation.mjs'
import { validateSharedSmokeCredentialEvidence } from './lib/dev057-shared-smoke-credential-evidence.mjs'
import { unwrapQaReleaseHandoff } from './lib/dev057-qa-release-handoff.mjs'
import { expectedSmokeWorkflowSource } from './lib/dev057-smoke-rotation-continuation.mjs'
import {
  EXPECTED, REAUTH_SCHEMA, ReauthError, admitLocalRequest, assertResumeReceipt, parseResumeReceiptRef, assertFreshAuthTime, assertPlatformMe, buildReauthReceipt,
  identityPairHash, localPageSecurityHeaders, localRequestDenial, parseReauthArguments, resolveVersionBinding,
  runReauthentication, sha256, validateReauthReceipt, verifyFirebaseIdToken,
} from './lib/dev057-smoke-credential-reauth.mjs'

const NOW = 1800000000000
const SUBJECT = 'firebase-test-subject-0123456789'
const expected = { issuer: EXPECTED.issuer, subject: SUBJECT }
const claims = (overrides = {}) => ({
  iss: EXPECTED.issuer, aud: EXPECTED.projectId, sub: SUBJECT, exp: Math.floor(NOW / 1000) + 3600,
  iat: Math.floor(NOW / 1000) - 20, auth_time: Math.floor(NOW / 1000) - 15,
  email_verified: true, firebase: { sign_in_provider: 'password' }, ...overrides,
})
const principal = { principalId: 'principal-firebase-0123456789abcdef0123456789abcdef', employeeId: 'employee-0123456789' }
const meValue = { user: principal, assuranceLevel: 'aal1', session: { expiresAt: '2030-01-01T00:00:00Z' } }

function adapter(overrides = {}) {
  let meCount = 0
  let latestCount = 0
  const defaults = {
    signIn: async () => ({ idToken: 'id-token-test-only', refreshToken: 'refresh-token-test-only-value', localId: SUBJECT, emailVerified: true }),
    verifyIdToken: async () => claims(),
    lookupAccount: async () => ({ localId: SUBJECT, disabled: false, emailVerified: true }),
    createPlatformSession: async () => ({ status: 200, cookie: 'jenfu_portal_session=test-cookie-value' }),
    me: async () => {
      meCount += 1
      return meCount <= 2 ? { status: 200, value: meValue } : { status: 401 }
    },
    logout: async () => ({ status: 200 }),
    latestSecretVersion: async () => ({ version: ++latestCount === 1 ? '7' : '8', state: 'ENABLED' }),
    addSecretVersion: async () => ({ version: '8' }),
    readSecretVersion: async () => ({ state: 'ENABLED', bytes: Buffer.from('refresh-token-test-only-value') }),
    refreshSecret: async () => ({ idToken: 'rotated-id-token-test-only' }),
    setGithubSecret: async () => undefined,
    githubSecretPresent: async () => true,
    writeReceipt: async () => ({ uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/credential-reauth/test.json', sha256: 'a'.repeat(64) }),
    writePartialReceipt: async () => undefined,
  }
  return { ...defaults, ...overrides }
}

test('fresh password token needs a recent auth_time', () => {
  assert.equal(assertFreshAuthTime(claims(), NOW), true)
  assert.throws(() => assertFreshAuthTime(claims({ auth_time: Math.floor(NOW / 1000) - 301 }), NOW), /PASSWORD_AUTH_TIME_STALE/u)
})

function sharedCredentialFixture() {
  const platformCore = {
    schemaVersion: 'jenfu.dev015.smoke-credential-reauth.v1', ownerApplicationId: 'platform',
    projectId: 'jenfu-platform-prod', sourceRevision: 'a'.repeat(40), identityIssuer: EXPECTED.issuer,
    identityPairSha256: identityPairHash(EXPECTED.issuer, SUBJECT),
    principalId: 'principal-firebase-b71682bf0d7cc5596b48dfad991e4096', employeeId: 'employee-shijie',
    passwordAuthenticated: true, emailVerified: true, assuranceLevel: 'aal1', authTime: Math.floor((NOW - 40000) / 1000),
    authenticatedAt: new Date(NOW - 40000).toISOString(), sessionReloaded: true, logoutRevoked: true,
    results: { providerPairVerified: true, accountEnabled: true, sessionCreated: true, principalReloaded: true, logoutRevoked: true },
    secret: { id: 'platform-prod-smoke-firebase-refresh-token', previousVersion: '11', newVersion: '12', state: 'ENABLED' },
    github: { repository: 'jedchang0308-jenfu/Jenfu-Platform', environment: 'production',
      secretName: 'DEV012_PLATFORM_FIREBASE_REFRESH_TOKEN', configured: true },
    status: 'PASS', releaseAuthority: false, evidenceScope: 'APP_SMOKE_CREDENTIAL_REAUTH',
    credentialMaterialPresent: false, observedAt: new Date(NOW - 30000).toISOString(),
  }
  const identityCore = {
    schemaVersion: 'jenfu.dev012.firebase-identity-readback.v1', status: 'PASS', releaseAuthority: true,
    evidenceScope: 'PRODUCTION_PROVIDER', projectId: 'jenfu-platform-prod', issuer: EXPECTED.issuer, uid: SUBJECT,
    emailSha256: 'e'.repeat(64), emailVerified: true, firstFactor: 'password', mfaEnrolled: false, mfaFactor: null,
    assuranceLevel: 'aal1', assuranceEvidence: 'SIGNED_ID_TOKEN_AFTER_PASSWORD_SIGNIN', firebaseUserCount: 1,
    smokeRefreshTokenSecretVersions: { platform: '12', 'ai-pdm': '15', orgmaster: '19' },
    githubProductionEnvironmentSecrets: { platform: true, 'ai-pdm': true, orgmaster: true },
    credentialMaterialPresent: false, observedAt: new Date(NOW - 20000).toISOString(),
  }
  return {
    platformCredential: { ...platformCore, receiptSha256: sha256(platformCore) },
    identity: { ...identityCore, receiptSha256: sha256(JSON.stringify(identityCore)) },
  }
}

test('QA handoff accepts only the exact new actor and legacy revocation proof', () => {
  const fixture = sharedCredentialFixture()
  const uid = 'tshwQqjEIAPUqGtRDPVfh7aa3tH2'
  const { receiptSha256: oldHash, ...platformCore } = fixture.platformCredential
  Object.assign(platformCore, { identityPairSha256: identityPairHash(EXPECTED.issuer, uid),
    principalId: 'principal-managed:c6243d36-acca-4d62-9ddd-ed663633f19f', employeeId: '01a29b79-49f5-77d5-ad7d-2fbaf3dbbb1e' })
  Object.assign(platformCore.secret, { previousVersion: '22', newVersion: '23' })
  const receipt = { ...platformCore, receiptSha256: sha256(platformCore) }
  const legacy = { identityPairSha256: 'a'.repeat(64), principalId: 'principal-firebase-b71682bf0d7cc5596b48dfad991e4096',
    employeeId: 'employee-shijie', localLogout: true }
  const core = { schemaVersion: 'jenfu.dev015.qa-release-handoff.v1', legacy, receipt, releaseAuthority: false, credentialMaterialPresent: false }
  const handoff = { ...core, receiptSha256: sha256(core) }
  const { receiptSha256: ignored, ...identityCore } = fixture.identity
  identityCore.uid = uid
  identityCore.smokeRefreshTokenSecretVersions.platform = '23'
  const bridge = { ...fixture.platformCredential, secret: { ...fixture.platformCredential.secret, previousVersion: '21', newVersion: '22' } }
  assert.equal(unwrapQaReleaseHandoff(bridge).actor.employeeId, 'employee-shijie')
  assert.throws(() => unwrapQaReleaseHandoff({...bridge, employeeId: 'different'}))
  assert.throws(() => unwrapQaReleaseHandoff({...bridge, secret: {...bridge.secret,previousVersion:'20'}}))
  assert.throws(() => unwrapQaReleaseHandoff({...receipt, secret:bridge.secret}))
  assert.throws(() => unwrapQaReleaseHandoff(receipt))
  const renewal = { ...receipt, secret: { ...receipt.secret, previousVersion: '23', newVersion: '24' } }
  assert.equal(unwrapQaReleaseHandoff(renewal).actor.subject, uid)
  assert.throws(() => unwrapQaReleaseHandoff({ ...renewal, employeeId: 'employee-shijie' }))
  const identity = { ...identityCore, receiptSha256: sha256(JSON.stringify(identityCore)) }
  assert.equal(unwrapQaReleaseHandoff(handoff).receipt.principalId, platformCore.principalId)
  assert.equal(validateSharedSmokeCredentialEvidence({ identity, platformCredential: handoff, nowMs: NOW }).employeeId, platformCore.employeeId)
  for (const change of [{ ...core, legacy: { ...legacy, localLogout: false } },
    { ...core, receipt: fixture.platformCredential }, { ...core, releaseAuthority: true }]) {
    assert.throws(() => unwrapQaReleaseHandoff({ ...change, receiptSha256: sha256(change) }))
  }
})
test('single Platform reauthentication evidence authorizes the already-synced OrgMaster version without another password', () => {
  const fixture = sharedCredentialFixture()
  assert.deepEqual(validateSharedSmokeCredentialEvidence({ ...fixture, nowMs: NOW }), {
    previousVersion: '18', nextVersion: '19', versionChain: ['18', '19'],
    principalId: 'principal-firebase-b71682bf0d7cc5596b48dfad991e4096', employeeId: 'employee-shijie', assuranceLevel: 'aal1',
  })
  for (const change of [
    { identity: { ...fixture.identity, smokeRefreshTokenSecretVersions: { ...fixture.identity.smokeRefreshTokenSecretVersions, orgmaster: '20' } } },
    { platformCredential: { ...fixture.platformCredential, principalId: 'principal-other' } },
    { identity: { ...fixture.identity, uid: 'foreign-subject-0123456789' } },
  ]) assert.throws(() => validateSharedSmokeCredentialEvidence({ ...fixture, ...change, nowMs: NOW }))
})

test('explicit Platform and OrgMaster shared scope needs no AI-PDM claim or repeated password proof', () => {
  const fixture = sharedCredentialFixture()
  const { receiptSha256: _, ...core } = fixture.identity
  core.smokeRefreshTokenSecretVersions = { platform: '12', orgmaster: '19' }
  core.githubProductionEnvironmentSecrets = { platform: true, orgmaster: true }
  core.platformCredentialBinding = {
    receiptSha256: fixture.platformCredential.receiptSha256, authTime: fixture.platformCredential.authTime,
  }
  const identity = { ...core, receiptSha256: sha256(JSON.stringify(core)) }
  assert.deepEqual(validateSharedSmokeCredentialEvidence({ ...fixture, identity, nowMs: NOW + 86400000 }), {
    previousVersion: '18', nextVersion: '19', versionChain: ['18', '19'],
    principalId: 'principal-firebase-b71682bf0d7cc5596b48dfad991e4096', employeeId: 'employee-shijie', assuranceLevel: 'aal1',
  })
  assert.deepEqual(Object.keys(identity.smokeRefreshTokenSecretVersions), ['platform', 'orgmaster'])
})

test('shared scope rejects mismatched, missing or unknown owner sets and invalid versions', () => {
  const fixture = sharedCredentialFixture()
  const { receiptSha256: _, ...original } = fixture.identity
  const versions = { platform: '12', orgmaster: '19' }
  const github = { platform: true, orgmaster: true }
  for (const [smokeRefreshTokenSecretVersions, githubProductionEnvironmentSecrets] of [
    [{ platform: '12' }, { platform: true }],
    [{ 'ai-pdm': '15' }, { 'ai-pdm': true }],
    [{ orgmaster: '19' }, { orgmaster: true }],
    [versions, { ...github, 'ai-pdm': true }],
    [{ ...versions, 'ai-pdm': '15' }, github],
    [{ ...versions, other: '1' }, { ...github, other: true }],
    [{ ...versions, orgmaster: '0' }, github],
    [{ ...versions, platform: '13' }, github],
    [versions, { ...github, orgmaster: false }],
  ]) {
    const core = { ...original, smokeRefreshTokenSecretVersions, githubProductionEnvironmentSecrets }
    const identity = { ...core, receiptSha256: sha256(JSON.stringify(core)) }
    assert.throws(() => validateSharedSmokeCredentialEvidence({ ...fixture, identity, nowMs: NOW }),
      /SHARED_SMOKE_IDENTITY_EVIDENCE_INVALID/u)
  }
})

test('two-owner scope preserves owner, source, hash and original authentication checks', () => {
  const fixture = sharedCredentialFixture()
  const { receiptSha256: _, ...original } = fixture.identity
  const core = { ...original, smokeRefreshTokenSecretVersions: { platform: '12', orgmaster: '19' },
    githubProductionEnvironmentSecrets: { platform: true, orgmaster: true } }
  const sealIdentity = value => ({ ...value, receiptSha256: sha256(JSON.stringify(value)) })
  const identity = sealIdentity(core)
  for (const change of [
    { identity: { ...identity, receiptSha256: '0'.repeat(64) } },
    { identity: sealIdentity({ ...core, uid: 'foreign-subject-0123456789' }) },
    ...[
      { ownerApplicationId: 'orgmaster' }, { sourceRevision: 'unknown' },
      { authenticatedAt: new Date(NOW + 1).toISOString() },
      { authTime: fixture.platformCredential.authTime - 301 },
    ].map(change => {
      const { receiptSha256: _hash, ...platformCore } = fixture.platformCredential
      Object.assign(platformCore, change)
      return { platformCredential: { ...platformCore, receiptSha256: sha256(platformCore) } }
    }),
  ]) assert.throws(() => validateSharedSmokeCredentialEvidence({ ...fixture, identity, ...change, nowMs: NOW }))
})

test('late shared readback needs the exact original Platform receipt and signed authentication time', () => {
  const { identity, platformCredential } = sharedCredentialFixture()
  const { receiptSha256: _, ...original } = identity
  const late = { ...original, observedAt: new Date(NOW + 240000).toISOString() }
  const seal = core => ({ ...core, receiptSha256: sha256(JSON.stringify(core)) })
  const nowMs = NOW + 250000
  assert.throws(() => validateSharedSmokeCredentialEvidence({ identity: seal(late), platformCredential, nowMs }),
    /SHARED_SMOKE_IDENTITY_EVIDENCE_INVALID/u)
  const binding = { receiptSha256: platformCredential.receiptSha256, authTime: platformCredential.authTime }
  const linked = seal({ ...late, platformCredentialBinding: binding })
  assert.equal(validateSharedSmokeCredentialEvidence({ identity: linked, platformCredential, nowMs }).nextVersion, '19')
  for (const platformCredentialBinding of [null, { ...binding, authTime: binding.authTime + 1 },
    { ...binding, receiptSha256: 'b'.repeat(64) }]) {
    assert.throws(() => validateSharedSmokeCredentialEvidence({
      identity: seal({ ...late, platformCredentialBinding }), platformCredential, nowMs,
    }), /SHARED_SMOKE_IDENTITY_EVIDENCE_INVALID/u)
  }
})

test('smoke credential chain accepts one immutable adjacent predecessor and rejects identity, source, or version discontinuity', () => {
  const predecessor = buildReauthReceipt({ sourceRevision: 'a'.repeat(40), expected,
    authTime: Math.floor((NOW - 30000) / 1000), authenticatedAt: new Date(NOW - 30000).toISOString(),
    observedAt: new Date(NOW - 20000).toISOString(), principal, previousVersion: '13', newVersion: '14' })
  const credential = buildReauthReceipt({ sourceRevision: 'b'.repeat(40), expected,
    authTime: Math.floor((NOW - 10000) / 1000), authenticatedAt: new Date(NOW - 10000).toISOString(),
    observedAt: new Date(NOW - 5000).toISOString(), principal, previousVersion: '14', newVersion: '15' })
  assert.deepEqual(validateSmokeCredentialChain({ root: process.cwd(), sourceRevision: 'b'.repeat(40),
    credential, predecessor, nowMs: NOW, isAncestor: () => true }),
  { previousVersion: '13', nextVersion: '15', versionChain: ['13', '14', '15'] })
  assert.throws(() => validateSmokeCredentialChain({ root: process.cwd(), sourceRevision: 'b'.repeat(40),
    credential, predecessor, nowMs: NOW, isAncestor: () => false }), /SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID/u)
  const wrongPrincipal = buildReauthReceipt({ sourceRevision: 'a'.repeat(40), expected,
    authTime: Math.floor((NOW - 30000) / 1000), authenticatedAt: new Date(NOW - 30000).toISOString(),
    observedAt: new Date(NOW - 20000).toISOString(),
    principal: { principalId: 'principal-firebase-fedcba9876543210fedcba9876543210', employeeId: principal.employeeId },
    previousVersion: '13', newVersion: '14' })
  assert.throws(() => validateSmokeCredentialChain({ root: process.cwd(), sourceRevision: 'b'.repeat(40),
    credential, predecessor: wrongPrincipal, nowMs: NOW, isAncestor: () => true }), /SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID/u)
  const wrongVersion = buildReauthReceipt({ sourceRevision: 'a'.repeat(40), expected,
    authTime: Math.floor((NOW - 30000) / 1000), authenticatedAt: new Date(NOW - 30000).toISOString(),
    observedAt: new Date(NOW - 20000).toISOString(), principal, previousVersion: '12', newVersion: '13' })
  assert.throws(() => validateSmokeCredentialChain({ root: process.cwd(), sourceRevision: 'b'.repeat(40),
    credential, predecessor: wrongVersion, nowMs: NOW, isAncestor: () => true }), /SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID/u)
})

test('released smoke rotation baseline supersedes older tool state only after sealed continuation verification', () => {
  const ref = { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-SMOKE-V13-TEST/app-infra.json',
    sha256: 'a'.repeat(64) }
  const baselineInfra = { schemaVersion: 'jenfu.dev012.app-infra-receipt.v1',
    mutationProfile: 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION', candidateSmokeRefreshTokenSecretVersion: '13', receiptRef: ref }
  assert.equal(smokeRotationBaselineVersion({ toolVersion: '12' }), '12')
  assert.equal(smokeRotationBaselineVersion({ toolVersion: '12', baselineInfra,
    continuation: { evidenceScope: 'OWNER_SEALED_RELEASED_ROTATION_BASELINE', infraReceiptRef: ref, newVersion: '13' } }), '13')
  assert.throws(() => smokeRotationBaselineVersion({ toolVersion: '12', baselineInfra,
    continuation: { evidenceScope: 'OWNER_SEALED_RELEASED_ROTATION_BASELINE', infraReceiptRef: ref, newVersion: '14' } }),
  /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
  assert.throws(() => smokeRotationBaselineVersion({ toolVersion: '12', baselineInfra,
    continuation: { evidenceScope: 'UNVERIFIED', infraReceiptRef: ref, newVersion: '13' } }),
  /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
})

test('shared smoke baseline accepts stale tool state only when provider workflow proves the adjacent prior version', () => {
  const root = process.cwd()
  const profile = JSON.parse(fs.readFileSync(new URL('../config/release/dev040-orgmaster-independent-production-v3.json', import.meta.url), 'utf8'))
  const sourceRevision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  const source = expectedSmokeWorkflowSource({ root, profile, sourceRevision, version: '18' })
  assert.deepEqual(assertSharedSmokeWorkflowBaseline({ root: process.cwd(), profile: {
    ...profile,
  }, sourceRevision, previousVersion: '18', workflow: { state: 'ACTIVE', revisionId: '000017-16b', sourceContents: source } }),
  { sourceRevision, previousVersion: '18', revisionId: '000017-16b' })
  assert.throws(() => assertSharedSmokeWorkflowBaseline({ root: process.cwd(), profile: {
    ...profile,
  }, sourceRevision, previousVersion: '18',
  workflow: { state: 'ACTIVE', revisionId: '000017-16b', sourceContents: 'workflow-source-v17' } }),
  /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
})

test('smoke rotation joins the resolved service baseline instead of its older predecessor', () => {
  const predecessor = { uri: 'gs://bucket/receipts/releases/PREV/release-intent.json', sha256: 'a'.repeat(64) }
  const resolved = { uri: 'gs://bucket/receipts/releases/ACTIVE/release-intent.json', sha256: 'b'.repeat(64) }
  const tool = { uri: 'gs://bucket/receipts/tool-rotations/source/app-infra.json', sha256: 'c'.repeat(64) }
  const intent = smokeRotationToolAdmissionIntent({
    baselineIntent: { baselineIntentRef: predecessor, infraReceiptRef: { uri: 'old', sha256: 'd'.repeat(64) } },
    baselineIntentRef: resolved,
    sourceRevision: 'e'.repeat(40),
    toolRotationRef: tool,
  })
  assert.deepEqual(intent.baselineIntentRef, resolved)
  assert.deepEqual(intent.infraReceiptRef, tool)
  assert.equal(intent.sourceRevision, 'e'.repeat(40))
})

test('replacement runner is pinned to the released smoke, state and adjacent shared credential pair', () => {
  const ref = id => ({ uri: 'gs://bucket/' + id, sha256: id.repeat(64) })
  const baselineInfraRef = ref('a'), baselineIntentRef = ref('b'), toolRotationRef = ref('c')
  const baselineInfra = { candidateSmokeRefreshTokenSecretVersion: '26', stateLineage: 'state', stateSerial: 202,
    sourceRevision: 'd'.repeat(40), migrationRunnerDigest: 'old', controllerImageDigest: 'controller', foundationManifestSha256: 'foundation' }
  const proof = { baselineIntentRef, baselineInfraRef, baselineSourceRevision: baselineInfra.sourceRevision,
    previousMigrationRunnerDigest: baselineInfra.migrationRunnerDigest }
  const tool = { toolRotation: proof, stateLineage: 'state', stateSerial: 203, controllerImageDigest: 'controller',
    foundationManifestSha256: 'foundation', imageRotation: { updates: [{ address: 'google_cloud_run_v2_job.migration[0]' }] } }
  const toolEvidence = { candidateSmokeRefreshTokenSecretVersion: '26', liveJobReadback: 'VERIFIED', ddlExecuted: 0 }
  const input = { baselineInfraRef, baselineIntentRef, baselineInfra, toolRotationRef, toolRead: { ref: toolRotationRef, value: tool },
    toolEvidence, previousVersion: '26', nextVersion: '27', versionChain: ['26','27'], sharedCredential: true,
    binding: { receiptSha256: 'e'.repeat(64), authTime: 1234567890 } }
  const adjacent = { ...input, previousVersion: '27', nextVersion: '28', versionChain: ['27', '28'] }
  assert.throws(() => assertSmokeToolSuccessor(adjacent), /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
  const abortedStep = { applied: { candidateSmokeRefreshTokenSecretVersion: '27' } }
  assert.doesNotThrow(() => assertSmokeToolSuccessor({ ...adjacent, abortedStep }))
  assert.throws(() => assertSmokeToolSuccessor({ ...adjacent, abortedStep, nextVersion: '29', versionChain: ['27', '29'] }),
    /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
  assert.doesNotThrow(() => assertSmokeToolSuccessor(input))
  for (const change of [
    { baselineInfraRef: ref('f') }, { baselineIntentRef: ref('f') }, { toolRotationRef: ref('f') },
    { sharedCredential: false }, { binding: null }, { nextVersion: '28', versionChain: ['26','28'] },
    { versionChain: ['25','26','27'] }, { previousVersion: '25', nextVersion: '26', versionChain: ['25','26'] },
    ...[{ liveJobReadback: 'REQUIRED_AT_DEPLOYER_MIGRATE' }, { ddlExecuted: 1 }, { candidateSmokeRefreshTokenSecretVersion: '25' }]
      .map(delta => ({ toolEvidence: { ...toolEvidence, ...delta } })),
    ...[{ stateLineage: 'other' }, { stateSerial: 202 }, { imageRotation: { updates: [] } },
      { controllerImageDigest: 'other' }, { foundationManifestSha256: 'other' },
      { toolRotation: { ...proof, previousMigrationRunnerDigest: 'other' } }, { toolRotation: { ...proof, baselineSourceRevision: 'other' } }]
      .map(delta => ({ toolRead: { ref: toolRotationRef, value: { ...tool, ...delta } } })),
  ]) assert.throws(() => assertSmokeToolSuccessor({ ...input, ...change }), /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
})

test('historical locally authenticated successor remains restricted to the original receipt pair', () => {
  const baselineIntentRef = { sha256: 'a'.repeat(64) }
  const toolRotationRef = { sha256: '48eeb2ea1f1c6563f63311cf5d6678d406e4684f72ad2c498ba4d6f694443cf9' }
  const input = { baselineInfraRef: { sha256: 'cb77dd001f6c3ed7365d1152cbf618ae11e458b2611a3565f791d3782ea649a2' },
    baselineIntentRef, previousVersion: '25', nextVersion: '26', toolRotationRef,
    toolRead: { ref: toolRotationRef, value: { toolRotation: { baselineIntentRef } } },
    baselineInfra: { candidateSmokeRefreshTokenSecretVersion: '25' },
    toolEvidence: { candidateSmokeRefreshTokenSecretVersion: '25' }, sharedCredential: false }
  assert.doesNotThrow(() => assertSmokeToolSuccessor(input))
  assert.throws(() => assertSmokeToolSuccessor({ ...input, nextVersion: '27' }), /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
})

test('released smoke baseline requires its released ref, original tool proof and official ancestor source', () => {
  const infraRef = { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-SMOKE-V13-TEST/app-infra.json',
    sha256: 'a'.repeat(64) }
  const toolRef = { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/' + 'b'.repeat(40) + '/app-infra.json',
    sha256: 'c'.repeat(64) }
  const toolReceipt = { foundationManifestSha256: 'd'.repeat(64), migrationRunnerDigest: 'runner@sha256:' + 'e'.repeat(64),
    controllerImageDigest: 'controller@sha256:' + 'f'.repeat(64) }
  const core = { schemaVersion: 'jenfu.dev012.app-infra-receipt.v1', ownerApplicationId: 'orgmaster',
    projectId: 'jenfu-platform-prod', region: 'asia-east1', sourceRevision: '1'.repeat(40),
    foundationManifestSha256: toolReceipt.foundationManifestSha256, migrationRunnerDigest: toolReceipt.migrationRunnerDigest,
    controllerImageDigest: toolReceipt.controllerImageDigest, mutationProfile: 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION',
    candidateSmokeRefreshTokenSecretVersion: '13', credentialEvidenceRef: { uri: 'credential', sha256: '2'.repeat(64) },
    smokeRotation: { schemaVersion: 'orgmaster.smoke-credential-rotation.v1', toolRotationRef: toolRef,
      credentialEvidenceRef: { uri: 'credential', sha256: '2'.repeat(64) }, previousVersion: '12', nextVersion: '13',
      sourceProof: { sourceRevision: '1'.repeat(40), status: 'OFFICIAL_MERGED_PR_VERIFIED', branchProtected: true,
        requiredSourceQc: 'SUCCESS' } },
    status: 'APPLIED', releaseAuthority: true, evidenceScope: 'PRODUCTION_PROVIDER' }
  const receipt = { ...core, receiptSha256: sha256(canonicalize(core)) }
  assert.deepEqual(assertReleasedSmokeRotationBaseline({ baselineInfra: receipt, baselineInfraRef: infraRef,
    baselineIntent: { infraReceiptRef: infraRef }, toolRotationRef: toolRef, toolReceipt,
    currentSourceRevision: '3'.repeat(40), isAncestor: () => true }),
  { evidenceScope: 'OWNER_SEALED_RELEASED_ROTATION_BASELINE', infraReceiptRef: infraRef, newVersion: '13' })
  assert.throws(() => assertReleasedSmokeRotationBaseline({ baselineInfra: receipt, baselineInfraRef: infraRef,
    baselineIntent: { infraReceiptRef: infraRef }, toolRotationRef: { ...toolRef, sha256: '0'.repeat(64) }, toolReceipt,
    currentSourceRevision: '3'.repeat(40), isAncestor: () => true }), /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
  assert.throws(() => assertReleasedSmokeRotationBaseline({ baselineInfra: receipt, baselineInfraRef: infraRef,
    baselineIntent: { infraReceiptRef: infraRef }, toolRotationRef: toolRef, toolReceipt,
    currentSourceRevision: '3'.repeat(40), isAncestor: () => false }), /SMOKE_ROTATION_VERSION_BASELINE_INVALID/u)
})

test('explicit version args are paired, canonical, safe and exactly consecutive while no-arg compatibility stays 7 to 8', () => {
  assert.deepEqual(parseReauthArguments([]), { commit: false, previousVersion: '7', newVersion: '8' })
  assert.deepEqual(parseReauthArguments(['--commit', '--previous-version', '8', '--new-version', '9']),
    { commit: true, previousVersion: '8', newVersion: '9' })
  assert.deepEqual(parseReauthArguments(['--new-version', '9', '--previous-version', '8']),
    { commit: false, previousVersion: '8', newVersion: '9' })
  for (const args of [
    ['--previous-version', '8'], ['--new-version', '9'], ['--unknown'],
    ['--commit', '--commit'], ['--previous-version', '8', '--previous-version', '8', '--new-version', '9'],
    ['--previous-version', '8', '--new-version'],
  ]) assert.throws(() => parseReauthArguments(args), /USAGE/u)
  for (const [previousVersion, newVersion] of [
    ['08', '9'], ['0', '1'], ['8', '8'], ['9', '8'], ['8', '10'],
    ['9007199254740991', '9007199254740992'], ['9007199254740992', '9007199254740993'],
  ]) assert.throws(() => resolveVersionBinding(previousVersion, newVersion), /SECRET_VERSION_BINDING_INVALID/u)
})

test('invalid run binding is rejected before password authentication or any adapter work', async () => {
  let calls = 0
  const guardedAdapter = adapter({ signIn: async () => { calls += 1; throw new Error('must not sign in') } })
  await assert.rejects(() => runReauthentication({
    adapter: guardedAdapter, email: 'private-test@example.invalid', password: 'pw', expected,
    sourceRevision: 'a'.repeat(40), commit: true, previousVersion: '8', newVersion: '10', now: () => NOW,
  }), /SECRET_VERSION_BINDING_INVALID/u)
  assert.equal(calls, 0)
})

test('Firebase ID token verifier checks RS256 signature and project claims', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(claims())).toString('base64url')
  const signed = header + '.' + body
  const token = signed + '.' + sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')
  const fetchImpl = async () => ({ ok: true, json: async () => ({ 'test-key': publicKey.export({ type: 'spki', format: 'pem' }) }) })
  assert.equal((await verifyFirebaseIdToken(token, { fetchImpl, nowMs: NOW })).sub, SUBJECT)
  const parts = token.split('.')
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1)
  const bad = parts.join('.')
  await assert.rejects(() => verifyFirebaseIdToken(bad, { fetchImpl, nowMs: NOW }), /FIREBASE_TOKEN_SIGNATURE_INVALID|FIREBASE_TOKEN_INVALID/u)
})

test('provider adapter accepts the documented sign-in response and requires exact account lookup state', async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), method: options.method, body: options.body })
    if (String(url).includes('accounts:signInWithPassword')) {
      return new Response(JSON.stringify({ idToken: 'id-token-test-only', refreshToken: 'refresh-token-test-only', localId: SUBJECT }), { status: 200 })
    }
    return new Response(JSON.stringify({ users: [{ localId: SUBJECT, disabled: false, emailVerified: true }] }), { status: 200 })
  }
  const provider = firebaseApi(fetchImpl, 'fake-api-key-for-test-only')
  const signed = await provider.signIn('private-test@example.invalid', 'never-log-this-password')
  assert.deepEqual(signed, { idToken: 'id-token-test-only', refreshToken: 'refresh-token-test-only', localId: SUBJECT })
  assert.equal(Object.hasOwn(signed, 'emailVerified'), false)
  assert.deepEqual(await provider.lookup(signed.idToken), { localId: SUBJECT, disabled: false, emailVerified: true })
  assert.equal(calls.length, 2)
  assert.match(calls[0].url, /accounts:signInWithPassword/u)
  assert.match(calls[1].url, /accounts:lookup/u)
  assert.doesNotMatch(JSON.stringify(signed), /private-test|never-log-this-password/u)
})

test('Secret Manager latest alias must resolve to this exact own Secret numeric version', async () => {
  const call = async (url) => {
    assert.match(url, /projects\/9536592944\/secrets\/orgmaster-prod-smoke-firebase-refresh-token\/versions\/(?:latest|8)$/u)
    return { name: 'projects/9536592944/secrets/orgmaster-prod-smoke-firebase-refresh-token/versions/7', state: 'ENABLED' }
  }
  const latest = await secretVersion(call, 'latest')
  assert.equal(latest.version, '7')
  await assert.rejects(() => secretVersion(call, '8'), /SECRET_VERSION_METADATA_INVALID/u)
})

test('verify-only follows password pair, enabled account, normal Platform session and logout without writing', async () => {
  const value = adapter()
  const result = await runReauthentication({ adapter: value, email: 'private-test@example.invalid', password: 'never-log-this-password', expected, sourceRevision: 'a'.repeat(40), now: () => NOW })
  assert.deepEqual(result, { status: 'VERIFIED_ONLY', evidenceScope: 'APP_SMOKE_CREDENTIAL_REAUTH' })
  assert.equal(JSON.stringify(result).includes('private-test@example.invalid'), false)
  assert.equal(JSON.stringify(result).includes('never-log-this-password'), false)
  assert.equal(assertPlatformMe({ status: 200, value: meValue }).principalId, principal.principalId)
})

test('rejects a password session for a different Firebase subject', async () => {
  await assert.rejects(() => runReauthentication({
    adapter: adapter({ verifyIdToken: async () => claims({ sub: 'another-subject-01234567890' }) }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), now: () => NOW,
  }), /PROVIDER_PAIR_OR_METHOD_MISMATCH/u)
})

test('rejects stale password auth_time and disabled account before creating a session', async () => {
  await assert.rejects(() => runReauthentication({
    adapter: adapter({ verifyIdToken: async () => claims({ auth_time: Math.floor(NOW / 1000) - 301 }) }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), now: () => NOW,
  }), /PASSWORD_AUTH_TIME_STALE/u)
  await assert.rejects(() => runReauthentication({
    adapter: adapter({ lookupAccount: async () => ({ localId: SUBJECT, disabled: true, emailVerified: true }) }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), now: () => NOW,
  }), /FIREBASE_ACCOUNT_STATE_INVALID/u)
})

test('rejects unequal Principal reads and Platform session denial', async () => {
  let count = 0
  const changedMe = async () => {
    count += 1
    return { status: 200, value: { ...meValue, user: { ...principal, principalId: count === 2 ? 'principal-firebase-ffffffffffffffffffffffffffffffff' : principal.principalId } } }
  }
  await assert.rejects(() => runReauthentication({
    adapter: adapter({ me: changedMe }), email: 'private-test@example.invalid', password: 'pw',
    expected, sourceRevision: 'a'.repeat(40), now: () => NOW,
  }), /PLATFORM_PRINCIPAL_CHANGED/u)
  await assert.rejects(() => runReauthentication({
    adapter: adapter({ createPlatformSession: async () => ({ status: 401 }) }), email: 'private-test@example.invalid',
    password: 'pw', expected, sourceRevision: 'a'.repeat(40), now: () => NOW,
  }), /PLATFORM_SESSION_CREATE_FAILED/u)
})

test('logout failure never enters credential mutation', async () => {
  let addCalled = false
  await assert.rejects(() => runReauthentication({
    adapter: adapter({ logout: async () => ({ status: 403 }), addSecretVersion: async () => { addCalled = true; return { version: '8' } } }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), commit: true, now: () => NOW,
  }), /PLATFORM_LOGOUT_FAILED/u)
  assert.equal(addCalled, false)
})

test('commit yields only a redacted source-bound receipt after exact version and GitHub readback', async () => {
  const secretBytes = Buffer.from('refresh-token-test-only-value')
  let signedInValue
  let refreshedValue
  const result = await runReauthentication({
    adapter: adapter({
      signIn: async () => { signedInValue = { idToken: 'id-token-test-only', refreshToken: 'refresh-token-test-only-value', localId: SUBJECT }; return signedInValue },
      readSecretVersion: async () => ({ state: 'ENABLED', bytes: secretBytes }),
      refreshSecret: async () => { refreshedValue = { idToken: 'rotated-id-token-test-only', refreshToken: 'rotated-refresh-test-only' }; return refreshedValue },
    }), email: 'private-test@example.invalid', password: 'never-log-this-password',
    expected, sourceRevision: 'a'.repeat(40), commit: true, now: () => NOW,
  })
  assert.equal(result.status, 'COMMITTED')
  assert.equal(result.ref.uri.startsWith('gs://jenfu-platform-prod-orgmaster-release/receipts/credential-reauth/'), true)
  assert.doesNotMatch(JSON.stringify(result), /private-test|never-log-this-password|refresh-token|id-token|jenfu_portal_session/u)
  assert.deepEqual([...secretBytes], new Array(secretBytes.length).fill(0))
  assert.equal(signedInValue.idToken, '')
  assert.equal(signedInValue.refreshToken, '')
  assert.equal(refreshedValue.idToken, '')
  assert.equal(refreshedValue.refreshToken, '')
})

test('explicit 8 to 9 commit binds prior read, new version, exact payload and receipt', async () => {
  let latestCalls = 0
  let addCalls = 0
  let githubPayload
  let receipt
  const result = await runReauthentication({
    adapter: adapter({
      latestSecretVersion: async () => ({ version: ++latestCalls === 1 ? '8' : '9', state: 'ENABLED' }),
      addSecretVersion: async (value) => { addCalls += 1; assert.equal(value, 'refresh-token-test-only-value'); return { version: '9' } },
      setGithubSecret: async (bytes) => { githubPayload = Buffer.from(bytes) },
      writeReceipt: async (value) => { receipt = value; return { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/credential-reauth/test.json', sha256: 'a'.repeat(64) } },
    }),
    email: 'private-test@example.invalid', password: 'never-log-this-password', expected,
    sourceRevision: 'a'.repeat(40), commit: true, previousVersion: '8', newVersion: '9', now: () => NOW,
  })
  assert.equal(result.status, 'COMMITTED')
  assert.equal(latestCalls, 4)
  assert.equal(addCalls, 1)
  assert.deepEqual(githubPayload, Buffer.from('refresh-token-test-only-value'))
  assert.equal(receipt.secret.previousVersion, '8')
  assert.equal(receipt.secret.newVersion, '9')
  assert.equal(validateReauthReceipt(receipt, {
    sourceRevision: 'a'.repeat(40), expectedPreviousVersion: '8', expectedNewVersion: '9', nowMs: NOW,
  }), true)
})

test('version drift and GitHub write failure produce partial evidence, never PASS or deletion', async () => {
  let partialCount = 0
  await assert.rejects(() => runReauthentication({
    adapter: adapter({ latestSecretVersion: async () => ({ version: '8', state: 'ENABLED' }), writePartialReceipt: async () => { partialCount += 1 } }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), commit: true, now: () => NOW,
  }), /SECRET_VERSION_CHANGED/u)
  assert.equal(partialCount, 0)
  const githubFailure = await runReauthentication({
    adapter: adapter({ setGithubSecret: async () => { throw new ReauthError('GITHUB_SECRET_WRITE_FAILED') },
      writePartialReceipt: async () => { partialCount += 1 } }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), commit: true, now: () => NOW,
  })
  assert.equal(githubFailure.status, 'PARTIAL')
  assert.equal(githubFailure.code, 'GITHUB_SECRET_WRITE_FAILED')
  assert.equal(partialCount, 1)
  assert.equal(githubFailure.status, 'PARTIAL')
  const versionRace = await runReauthentication({
    adapter: adapter({
      latestSecretVersion: (() => { let count = 0; return async () => ({ version: ++count === 1 ? '7' : '9', state: 'ENABLED' }) })(),
      writePartialReceipt: async () => { partialCount += 1 },
    }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), commit: true, now: () => NOW,
  })
  assert.equal(versionRace.status, 'PARTIAL')
  assert.equal(versionRace.code, 'SECRET_VERSION_RACE')
  assert.equal(partialCount, 2)
})

test('explicit prewrite drift and postwrite version race never update GitHub', async () => {
  let addCalls = 0
  let githubCalls = 0
  let partial
  const beforeRace = adapter({
    latestSecretVersion: async () => ({ version: '7', state: 'ENABLED' }),
    addSecretVersion: async () => { addCalls += 1; return { version: '9' } },
    setGithubSecret: async () => { githubCalls += 1 },
    writePartialReceipt: async (value) => { partial = value },
  })
  await assert.rejects(() => runReauthentication({
    adapter: beforeRace, email: 'private-test@example.invalid', password: 'pw', expected,
    sourceRevision: 'a'.repeat(40), commit: true, previousVersion: '8', newVersion: '9', now: () => NOW,
  }), /SECRET_VERSION_CHANGED/u)
  assert.equal(addCalls, 0)
  assert.equal(githubCalls, 0)
  assert.equal(partial, undefined)

  let latestCalls = 0
  const afterRace = adapter({
    latestSecretVersion: async () => ({ version: ++latestCalls === 1 ? '8' : '10', state: 'ENABLED' }),
    addSecretVersion: async () => { addCalls += 1; return { version: '9' } },
    setGithubSecret: async () => { githubCalls += 1 },
    writePartialReceipt: async (value) => { partial = value },
  })
  const result = await runReauthentication({
    adapter: afterRace, email: 'private-test@example.invalid', password: 'pw', expected,
    sourceRevision: 'a'.repeat(40), commit: true, previousVersion: '8', newVersion: '9', now: () => NOW,
  })
  assert.equal(result.status, 'PARTIAL')
  assert.equal(result.code, 'SECRET_VERSION_RACE')
  assert.equal(addCalls, 1)
  assert.equal(githubCalls, 0)
  assert.equal(partial.status, 'PARTIAL')
  assert.equal(partial.secret.previousVersion, '8')
  assert.equal(partial.secret.newVersion, '9')
  assert.deepEqual(partial.mutation, { secretVersionCreated: true, githubSecretConfigured: false })
})

test('receipt is exact, source-bound, fresh and hash-bound', () => {
  assert.equal(identityPairHash(expected.issuer, SUBJECT), sha256(expected.issuer + '\0' + SUBJECT))
  const receipt = buildReauthReceipt({
    sourceRevision: 'a'.repeat(40), expected, authTime: Math.floor(NOW / 1000) - 15,
    authenticatedAt: new Date(NOW).toISOString(), principal, previousVersion: '7', newVersion: '8',
    observedAt: new Date(NOW + 1000).toISOString(),
  })
  assert.equal(receipt.schemaVersion, REAUTH_SCHEMA)
  assert.equal(validateReauthReceipt(receipt, { sourceRevision: 'a'.repeat(40), nowMs: NOW }), true)
  assert.throws(() => validateReauthReceipt({ ...receipt, projectId: 'other' }, { sourceRevision: 'a'.repeat(40), nowMs: NOW }), /REAUTH_RECEIPT_INVALID/u)
  assert.throws(() => validateReauthReceipt(receipt, { sourceRevision: 'b'.repeat(40), nowMs: NOW }), /REAUTH_RECEIPT_INVALID/u)
  assert.throws(() => validateReauthReceipt(receipt, {
    sourceRevision: 'a'.repeat(40), expectedPreviousVersion: '8', expectedNewVersion: '9', nowMs: NOW,
  }), /REAUTH_RECEIPT_INVALID/u)
  const nonmonotonic = buildReauthReceipt({ sourceRevision: 'a'.repeat(40), expected, authTime: Math.floor(NOW / 1000) - 15,
    authenticatedAt: new Date(NOW).toISOString(), principal, previousVersion: '7', newVersion: '7', observedAt: new Date(NOW + 1000).toISOString() })
  assert.throws(() => validateReauthReceipt(nonmonotonic, {
    sourceRevision: 'a'.repeat(40), expectedPreviousVersion: '7', expectedNewVersion: '8', nowMs: NOW,
  }), /REAUTH_RECEIPT_INVALID/u)
})

test('the local handler request predicate enforces exact Host, Origin, CSRF, size and single-flight policy', () => {
  const base = {
    host: '127.0.0.1:43123', expectedHost: '127.0.0.1:43123', path: '/capability', expectedPath: '/capability',
    method: 'POST', origin: 'http://127.0.0.1:43123', expectedOrigin: 'http://127.0.0.1:43123',
    contentType: 'application/x-www-form-urlencoded', csrfToken: 'expected-csrf', expectedCsrf: 'expected-csrf',
    submitted: false, busy: false, lastSubmitAt: 0, nowMs: 5000, contentLength: 64,
  }
  assert.equal(localRequestDenial(base), null)
  assert.equal(localRequestDenial({ ...base, method: 'GET' }), null)
  assert.equal(localRequestDenial({ ...base, host: 'attacker.example' }), 400)
  assert.equal(localRequestDenial({ ...base, origin: 'http://localhost:43123' }), 403)
  assert.equal(localRequestDenial({ ...base, csrfToken: 'wrong' }), 403)
  assert.equal(localRequestDenial({ ...base, contentLength: 8193 }), 413)
  assert.equal(localRequestDenial({ ...base, contentLength: 0 }), 413)
  assert.equal(localRequestDenial({ ...base, busy: true }), 403)
  assert.equal(localRequestDenial({ ...base, submitted: true }), 403)
  assert.equal(localRequestDenial({ ...base, lastSubmitAt: 4500, nowMs: 5000 }), 403)
})

test('the request admission path reserves one POST before the first body finishes', () => {
  const base = {
    host: '127.0.0.1:43123', expectedHost: '127.0.0.1:43123', path: '/capability', expectedPath: '/capability',
    method: 'POST', origin: 'http://127.0.0.1:43123', expectedOrigin: 'http://127.0.0.1:43123',
    contentType: 'application/x-www-form-urlencoded', csrfToken: 'expected-csrf', expectedCsrf: 'expected-csrf',
    nowMs: 5000, contentLength: 64,
  }
  const state = { submitted: false, busy: false, lastSubmitAt: 0 }
  assert.equal(admitLocalRequest(base, state), null)
  assert.deepEqual(state, { submitted: false, busy: true, lastSubmitAt: 5000 })
  assert.equal(admitLocalRequest({ ...base, nowMs: 8000 }, state), 403)
  assert.equal(state.busy, true)
})

test('local page CSP keeps network requests on the loopback origin', () => {
  const headers = localPageSecurityHeaders('test-nonce')
  assert.equal(headers['cache-control'], 'no-store')
  assert.equal(headers['x-content-type-options'], 'nosniff')
  assert.match(headers['content-security-policy'], /default-src 'none'/u)
  assert.match(headers['content-security-policy'], /connect-src 'self'/u)
  assert.doesNotMatch(headers['content-security-policy'], /connect-src[^;]*https?:/u)
})


test('Org operator is fixed to its own current profile and clean official master source', () => {
  const profile = JSON.parse(fs.readFileSync(new URL('../config/release/dev040-orgmaster-independent-production-v3.json', import.meta.url), 'utf8'))
  assert.equal(assertOwnerProfile(profile), true)
  for (const value of [
    { ...profile, application: { ...profile.application, id: 'ai-pdm' } },
    { ...profile, target: { ...profile.target, canonicalOrigin: EXPECTED.canonicalOrigin } },
    { ...profile, artifact: { ...profile.artifact, releaseBucket: 'jenfu-platform-prod-aipdm-release' } },
    { ...profile, verification: { ...profile.verification, candidateRefreshTokenSecretId: 'aipdm-prod-smoke-firebase-refresh-token' } },
    { ...profile, verification: { ...profile.verification, sessionMode: 'LEGACY_FIREBASE' } },
  ]) assert.throws(() => assertOwnerProfile(value), /ORG_OWNER_PROFILE_MISMATCH/u)
  const source = { sourceRevision: 'a'.repeat(40), remoteHead: 'a'.repeat(40), status: '', branch: 'master', remote: 'https://github.com/jedchang0308-jenfu/OrgMaster.git' }
  assert.equal(assertOwnerSourceFence(source), true)
  for (const changed of [{ branch: 'codex/feature' }, { status: '?? private-file' }, { remoteHead: 'b'.repeat(40) }, { remote: 'https://github.com/jedchang0308-jenfu/AI-PDM.git' }]) {
    assert.throws(() => assertOwnerSourceFence({ ...source, ...changed }), /OWNER_SOURCE_NOT_FROZEN/u)
  }
})

test('GitHub readback requires exact own secret and timestamp of this write', () => {
  const own = { name: EXPECTED.githubSecretName, updatedAt: new Date(NOW).toISOString() }
  assert.equal(githubSecretMetadataCurrent([own], NOW + 999), true)
  assert.equal(githubSecretMetadataCurrent([{ ...own, name: 'DEV012_AIPDM_FIREBASE_REFRESH_TOKEN' }], NOW), false)
  assert.equal(githubSecretMetadataCurrent([{ ...own, updatedAt: new Date(NOW - 1000).toISOString() }], NOW), false)
})

test('post-refresh and post-GitHub latest-version drift remain PARTIAL, never PASS', async () => {
  for (const driftAt of [3, 4]) {
    let latestCalls = 0
    let githubCalls = 0
    let partial
    const result = await runReauthentication({ adapter: adapter({
      latestSecretVersion: async () => ({ version: ++latestCalls === 1 ? '7' : latestCalls === driftAt ? '9' : '8', state: 'ENABLED' }),
      setGithubSecret: async () => { githubCalls += 1 },
      writePartialReceipt: async (value) => { partial = value },
    }), email: 'private-test@example.invalid', password: 'pw', expected,
      sourceRevision: 'a'.repeat(40), commit: true, now: () => NOW })
    assert.equal(result.status, 'PARTIAL')
    assert.equal(result.code, 'SECRET_VERSION_RACE')
    assert.equal(githubCalls, driftAt === 3 ? 0 : 1)
    assert.equal(partial.status, 'PARTIAL')
    assert.throws(() => validateReauthReceipt(partial, { sourceRevision: 'a'.repeat(40), nowMs: NOW }), /REAUTH_RECEIPT_INVALID/u)
  }
})

test('expired loopback submission cannot start authentication or mutate after session verification', async () => {
  let signIns = 0
  let writes = 0
  await assert.rejects(() => runReauthentication({ adapter: adapter({ signIn: async () => { signIns += 1 } }),
    email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), expiresAt: NOW,
    commit: true, now: () => NOW }), /LOCAL_PAGE_EXPIRED/u)
  assert.equal(signIns, 0)
  let clock = NOW
  await assert.rejects(() => runReauthentication({ adapter: adapter({
    logout: async () => { clock += 1000; return { status: 200 } },
    addSecretVersion: async () => { writes += 1; return { version: '8' } },
  }), email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), expiresAt: NOW + 500,
    commit: true, now: () => clock }), /LOCAL_PAGE_EXPIRED/u)
  assert.equal(writes, 0)
})


test('the prior own credential fixes an RSA-verified password pair and exact enabled self account', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const fetchImpl = async () => ({ ok: true, json: async () => ({ 'test-key': publicKey.export({ type: 'spki', format: 'pem' }) }) })
  const token = (overrides = {}) => {
    const head = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key' })).toString('base64url')
    const body = Buffer.from(JSON.stringify(claims(overrides))).toString('base64url')
    const signed = head + '.' + body
    return signed + '.' + sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')
  }
  for (const [claimOverrides, accountOverrides, code] of [
    [{}, {}, null],
    [{ aud: 'another-project' }, {}, 'FIREBASE_TOKEN_CLAIMS_INVALID'],
    [{ iss: 'https://securetoken.google.com/another-project' }, {}, 'FIREBASE_TOKEN_CLAIMS_INVALID'],
    [{ firebase: { sign_in_provider: 'google.com' } }, {}, 'PRIOR_CREDENTIAL_IDENTITY_INVALID'],
    [{}, { disabled: true }, 'PRIOR_CREDENTIAL_ACCOUNT_INVALID'],
    [{}, { localId: 'another-subject-01234567890' }, 'PRIOR_CREDENTIAL_ACCOUNT_INVALID'],
  ]) {
    const refreshed = { idToken: token(claimOverrides), refreshToken: 'prior-token-test-only' }
    const firebase = { refresh: async () => refreshed, lookup: async () => ({ localId: SUBJECT, disabled: false, emailVerified: true, ...accountOverrides }) }
    const run = () => verifyOldPair({ firebase, oldBytes: Buffer.from('prior-token-test-only'), nowMs: NOW, fetchImpl })
    if (code) await assert.rejects(run, new RegExp(code, 'u'))
    else assert.deepEqual(await run(), expected)
    assert.equal(refreshed.idToken, '')
    assert.equal(refreshed.refreshToken, '')
  }
})

test('postwrite expiry preserves a partial receipt and prevents GitHub synchronization', async () => {
  let clock = NOW
  let githubCalls = 0
  let partial
  const result = await runReauthentication({ adapter: adapter({
    addSecretVersion: async () => { clock += 1000; return { version: '8' } },
    setGithubSecret: async () => { githubCalls += 1 },
    writePartialReceipt: async (value) => { partial = value },
  }), email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), expiresAt: NOW + 500,
    commit: true, now: () => clock })
  assert.equal(result.status, 'PARTIAL')
  assert.equal(result.code, 'LOCAL_PAGE_EXPIRED')
  assert.equal(githubCalls, 0)
  assert.deepEqual(partial.mutation, { secretVersionCreated: true, githubSecretConfigured: false })
})


test('new Secret version response is exact own enabled canonical metadata', () => {
  const valid = { name: 'projects/9536592944/secrets/orgmaster-prod-smoke-firebase-refresh-token/versions/8', state: 'ENABLED' }
  assert.deepEqual(createdSecretVersion(valid), { version: '8' })
  for (const patch of [
    { name: valid.name.replace('orgmaster-prod', 'aipdm-prod') },
    { name: valid.name.replace('9536592944', '1234567890') },
    { name: valid.name.replace('/versions/8', '/versions/x/versions/8') },
    { name: valid.name.replace('/versions/8', '/versions/08') },
    { state: 'DISABLED' },
  ]) assert.throws(() => createdSecretVersion({ ...valid, ...patch }), /SECRET_VERSION_CREATE_INVALID/u)
})

test('untyped adapter errors cannot expose raw provider fields or credential-like codes', async () => {
  let partial
  const result = await runReauthentication({ adapter: adapter({
    setGithubSecret: async () => { throw Object.assign(new Error('secret-test-only'), { code: 'raw-password-test-only' }) },
    writePartialReceipt: async (value) => { partial = value },
  }), email: 'private-test@example.invalid', password: 'pw', expected, sourceRevision: 'a'.repeat(40), commit: true, now: () => NOW })
  assert.equal(result.status, 'PARTIAL')
  assert.equal(result.code, 'REAUTH_FAILED')
  assert.doesNotMatch(JSON.stringify({ result, partial }), /secret-test-only|raw-password-test-only|private-test/u)
})

function continuationFixture() {
  const original = NOW - 600000
  const receipt = buildReauthReceipt({ sourceRevision: 'b'.repeat(40), expected, principal,
    authTime: Math.floor(original / 1000) - 15, authenticatedAt: new Date(original).toISOString(),
    observedAt: new Date(original + 1000).toISOString(), previousVersion: '9', newVersion: '10' })
  return { receipt, ref: { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/credential-reauth/synthetic.json', sha256: 'c'.repeat(64) } }
}
function resumeHarness(overrides = {}) {
  const events = []
  const bytes = Buffer.from('persisted-version-10-refresh-token')
  const resume = continuationFixture()
  let sessionReads = 0
  const value = adapter({
    createPlatformSession: async () => { sessionReads = 0; return { status: 200, cookie: 'jenfu_portal_session=synthetic-continuation' } },
    me: async () => ++sessionReads <= 2 ? { status: 200, value: meValue } : { status: 401 },
    latestSecretVersion: async () => ({ version: '10', state: 'ENABLED' }),
    readSecretVersion: async (version) => { assert.equal(version, '10'); return { state: 'ENABLED', bytes } },
    addSecretVersion: async () => { events.push('ADD'); throw new Error('must not add a Secret version') },
    setGithubSecret: async (payload) => { assert.deepEqual(payload, Buffer.from('persisted-version-10-refresh-token')); events.push('GITHUB') },
    writeReceipt: async (receipt) => { events.push(receipt); return { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/credential-reauth/fresh.json', sha256: 'd'.repeat(64) } },
    writeContinuationReceipt: async (link) => { events.push(link); return { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/credential-continuation/link.json', sha256: 'e'.repeat(64) } },
    ...overrides })
  const run = () => runReauthentication({ adapter: value, email: 'private-test@example.invalid', password: 'pw', expected,
    sourceRevision: 'a'.repeat(40), commit: true, previousVersion: '9', newVersion: '10', resume, now: () => NOW })
  return { run, events, bytes, resume }
}

test('continuation CLI requires own immutable ref, explicit adjacent pair and commit', () => {
  const raw = continuationFixture().ref.uri + '#sha256=' + 'c'.repeat(64)
  assert.deepEqual(parseResumeReceiptRef(raw), continuationFixture().ref)
  assert.deepEqual(parseReauthArguments(['--commit', '--previous-version', '9', '--new-version', '10', '--resume-receipt', raw]),
    { commit: true, previousVersion: '9', newVersion: '10', resumeRef: continuationFixture().ref })
  for (const bad of [raw.replace('orgmaster-release', 'aipdm-release'), raw.replace('synthetic.json', '../synthetic.json'), raw.replace('.json#', 'xjson#'), raw.replace('c'.repeat(64), 'bad')])
    assert.throws(() => parseResumeReceiptRef(bad), /RESUME_RECEIPT_REF_INVALID/u)
  assert.throws(() => parseReauthArguments(['--resume-receipt', raw]), /USAGE/u)
  assert.throws(() => parseReauthArguments(['--commit', '--resume-receipt', raw]), /USAGE/u)
})

test('completed proof is checked at original auth time but tamper, foreign owner, pair and future proof fail', () => {
  const fixture = continuationFixture()
  const options = { expected, previousVersion: '9', newVersion: '10', nowMs: NOW }
  assert.throws(() => validateReauthReceipt(fixture.receipt, { sourceRevision: 'b'.repeat(40), expectedPreviousVersion: '9', expectedNewVersion: '10', nowMs: NOW }), /FRESHNESS/u)
  assert.equal(assertResumeReceipt(fixture, options), true)
  for (const change of [{ ownerApplicationId: 'ai-pdm' }, { status: 'PARTIAL' }, { identityPairSha256: 'f'.repeat(64) }, { observedAt: new Date(NOW + 60000).toISOString() }]) {
    const core = { ...fixture.receipt, ...change }; delete core.receiptSha256
    assert.throws(() => assertResumeReceipt({ ...fixture, receipt: { ...core, receiptSha256: sha256(core) } }, options))
  }
  assert.throws(() => assertResumeReceipt({ ...fixture, receipt: { ...fixture.receipt, principalId: 'principal-tampered' } }, options), /REAUTH_RECEIPT_INVALID/u)
  assert.throws(() => assertResumeReceipt(fixture, { ...options, previousVersion: '10', newVersion: '11' }), /REAUTH_RECEIPT_INVALID/u)
})

test('continuation reauths and reseals current v10, syncs exact persisted bytes once and never adds a version', async () => {
  const h = resumeHarness()
  const original = JSON.stringify(h.resume.receipt)
  const result = await h.run()
  assert.equal(result.status, 'REVALIDATED')
  assert.deepEqual(result.priorRef, h.resume.ref)
  assert.equal(h.events.filter((event) => event === 'GITHUB').length, 1)
  assert.equal(h.events.includes('ADD'), false)
  const receipt = h.events.find((event) => event?.schemaVersion === REAUTH_SCHEMA)
  assert.equal(validateReauthReceipt(receipt, { sourceRevision: 'a'.repeat(40), expectedPreviousVersion: '9', expectedNewVersion: '10', nowMs: NOW }), true)
  assert.equal(Object.hasOwn(receipt, 'mutation'), false)
  const link = h.events.find((event) => event?.schemaVersion === 'jenfu.dev057.smoke-credential-continuation.v1')
  assert.deepEqual(link.priorRef, h.resume.ref)
  assert.deepEqual(link.freshRef, result.ref)
  assert.equal(result.continuationRef.uri.includes('/credential-continuation/'), true)
  assert.equal(JSON.stringify(h.resume.receipt), original)
  assert.deepEqual([...h.bytes], new Array(h.bytes.length).fill(0))
  assert.doesNotMatch(JSON.stringify(h.events), /persisted-version-10-refresh-token|private-test@example|jenfu_portal_session/u)
})

test('continuation still requires new fresh password, enabled verified account and same Principal/Employee', async () => {
  for (const overrides of [
    { verifyIdToken: async () => claims({ auth_time: Math.floor(NOW / 1000) - 301 }) },
    { lookupAccount: async () => ({ localId: SUBJECT, disabled: true, emailVerified: true }) },
    { lookupAccount: async () => ({ localId: SUBJECT, disabled: false, emailVerified: false }) },
    { me: (() => { let count = 0; return async () => ++count <= 2 ? { status: 200, value: { ...meValue, user: { ...principal, employeeId: 'employee-other-123' } } } : { status: 401 } })() },
    { me: (() => { let count = 0; return async () => ++count <= 2 ? { status: 200, value: { ...meValue, user: { ...principal, principalId: 'principal-other-123' } } } : { status: 401 } })() },
    { logout: async () => ({ status: 403 }) },
  ]) {
    const h = resumeHarness(overrides)
    await assert.rejects(h.run)
    assert.equal(h.events.length, 0)
  }
})

test('continuation rejects latest/version drift and a persisted credential for a different identity before GitHub', async () => {
  let verifyCalls = 0
  for (const overrides of [
    { latestSecretVersion: async () => ({ version: '11', state: 'ENABLED' }) },
    { latestSecretVersion: async () => ({ version: '10', state: 'DISABLED' }) },
    { latestSecretVersion: (() => { let count = 0; return async () => ({ version: ++count <= 2 ? '10' : '11', state: 'ENABLED' }) })() },
    { verifyIdToken: async () => claims(++verifyCalls === 1 ? {} : { sub: 'foreign-firebase-subject-012345' }) },
  ]) {
    const h = resumeHarness(overrides)
    await assert.rejects(h.run)
    assert.equal(h.events.length, 0)
  }
})

test('continuation preserves old refresh auth time while requiring the password authentication to be fresh', async () => {
  let calls = 0
  const h = resumeHarness({ verifyIdToken: async () => claims({ auth_time: Math.floor(NOW / 1000) - (++calls === 1 ? 15 : 3600) }) })
  assert.equal((await h.run()).status, 'REVALIDATED')
})

test('unknown GitHub sync or link failure is partial, never retries/adds a version and clears persisted bytes', async () => {
  for (const failure of ['github', 'link']) {
    let writes = 0
    let passes = 0
    let partials = 0
    const h = resumeHarness({
      setGithubSecret: async () => { writes += 1; if (failure === 'github') throw new ReauthError('GITHUB_SECRET_WRITE_FAILED') },
      writeReceipt: async () => { passes += 1; return { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/credential-reauth/fresh.json', sha256: 'd'.repeat(64) } },
      writeContinuationReceipt: async () => { throw new ReauthError('CONTINUATION_RECEIPT_FAILED') },
      writePartialReceipt: async (receipt) => { partials += 1; assert.equal(receipt.mutation.secretVersionCreated, false); assert.deepEqual(receipt.continuation.priorRef, h.resume.ref); assert.equal(receipt.continuation.freshRef !== null, failure === 'link') },
    })
    assert.equal((await h.run()).status, 'PARTIAL')
    assert.equal(writes, 1)
    assert.equal(partials, 1)
    assert.equal(passes, failure === 'github' ? 0 : 1)
    assert.equal(h.events.includes('ADD'), false)
    assert.deepEqual([...h.bytes], new Array(h.bytes.length).fill(0))
  }
})


test('persisted current credential must pass normal Platform revocation/epoch checks before synchronization', async () => {
  for (const overrides of [
    { createPlatformSession: (() => { let count = 0; return async () => ++count === 1 ? { status: 200, cookie: 'jenfu_portal_session=synthetic' } : { status: 401 } })() },
    { me: (() => { let count = 0; return async () => ++count <= 2 ? { status: 200, value: meValue } : { status: 401 } })() },
    { lookupAccount: (() => { let count = 0; return async () => ({ localId: SUBJECT, disabled: ++count > 1, emailVerified: true }) })() },
  ]) {
    const h = resumeHarness(overrides)
    await assert.rejects(h.run)
    assert.equal(h.events.length, 0)
    assert.deepEqual([...h.bytes], new Array(h.bytes.length).fill(0))
  }
})
