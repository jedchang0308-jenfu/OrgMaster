import { bindActiveFixture } from './effectiveGovernance.fixture'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { assertIdentityLinkStatusMutationAllowed, createOrgmasterGovernanceMiddleware, currentIdentityLinkValue, governanceErrorStatus, orgmasterGovernanceApiPlugin } from './orgmasterGovernanceApi'
import { DEV_ISSUER, DEV_SUBJECT, resolveDevelopmentIdentity } from './orgmasterGovernanceIdentity'
import { migrateGovernanceV2ToV3 } from '../src/governance/migrateGovernanceV2ToV3'
import { createSeedDocumentV2 } from '../src/governance/migrateGovernanceV1ToV2'
import { ORGMASTER_PERMISSIONS, readAiPdmRoleCatalog } from '../src/governance/aiPdmCatalog'
import { isOrgMasterPermissionProjection } from '../src/auth/permissionContract'
import { GovernanceStoreError } from './orgmasterGovernanceStore'
import { ensureGovernanceStore, getGovernancePaths, readGovernanceStore } from './orgmasterGovernanceStore'
import { setVerifiedRequestIdentity } from './orgmasterRequestIdentity'
import * as persistence from './orgmasterPersistenceRepository'
import type { OrgmasterSession } from './orgmasterSessionRepository'
import { LOCAL_IDENTITY_ISSUER } from '../contracts/local-principal-sandbox/v1/protocol.mjs'
import { administrationFixture } from '../src/governance/administration.fixtures'
import { writeSyntheticWorkspaceFixture } from './syntheticWorkspaceFixture'
describe('governance API boundary', () => { it('registers the plugin and accepts only the fixed loopback dev identity', () => { expect(orgmasterGovernanceApiPlugin().name).toBe('orgmaster-local-governance-api'); const request = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-orgmaster-dev-issuer': DEV_ISSUER, 'x-orgmaster-dev-subject': DEV_SUBJECT } } as any; expect(resolveDevelopmentIdentity(request, true)?.principalId).toBe('dev-principal-local-admin'); expect(resolveDevelopmentIdentity(request, false)).toBeNull() }) })

describe('governance API failure mapping', () => {
  it.each([
    ['PUBLISHER_NOT_LINKED', 422],
    ['GOVERNANCE_ADMIN_CONTINUITY_REQUIRED', 422],
    ['ORGANIZATION_VERSION_INVALID', 409],
    ['GOVERNANCE_PUBLISH_REQUIRED', 403],
    ['IDENTITY_LINK_CONFLICT', 409],
    ['EMPLOYEE_NOT_ACTIVE', 422],
    ['SELF_IDENTITY_LINK_DEACTIVATION_FORBIDDEN', 422],
    ['STEP_UP_REQUIRED', 403],
    ['ENTITLEMENT_AUTHORITY_VERSION_CONFLICT', 409],
    ['ENTITLEMENT_AUTHORITY_SWITCH_FAILED', 503],
  ])('maps %s to a recoverable HTTP status', (code, status) => expect(governanceErrorStatus(code)).toBe(status))
})

describe('current verified identity link resolution', () => {
  const at = '2026-09-03T00:00:00.000Z'
  const actor = { principalId: 'principal-current', issuer: 'issuer-current', subject: 'subject-current', employeeId: null, bootstrap: true }
  const seed = () => migrateGovernanceV2ToV3(createSeedDocumentV2(at), 'fixture-revision', readAiPdmRoleCatalog(), at)

  it('creates, reactivates and preserves the original link identity without accepting browser identity fields', () => {
    const created = currentIdentityLinkValue(seed(), actor, 'employee-1', at)
    expect(created).toMatchObject({ principalId: actor.principalId, issuer: actor.issuer, subject: actor.subject, employeeId: 'employee-1', status: 'active', validFrom: at, validTo: null })
    const inactive = { ...created, id: 'identity-existing', status: 'inactive' as const, validFrom: '2026-08-01T00:00:00.000Z', validTo: '2026-08-31T00:00:00.000Z' }
    const document = seed(); document.draft.identityLinks = [inactive]
    expect(currentIdentityLinkValue(document, actor, 'employee-1', at)).toEqual({ ...inactive, status: 'active', validTo: null })
    document.draft.identityLinks = [{ ...created, id: 'identity-active', validFrom: '2026-07-01T00:00:00.000Z' }]
    expect(currentIdentityLinkValue(document, actor, 'employee-1', at)).toEqual({ ...created, id: 'identity-active', validFrom: '2026-07-01T00:00:00.000Z' })
  })

  it('fails closed when either verified identity key belongs to another employee or different links', () => {
    const document = seed()
    document.draft.identityLinks = [{ id: 'identity-other', principalId: actor.principalId, issuer: actor.issuer, subject: actor.subject, employeeId: 'employee-2', status: 'active', validFrom: at, validTo: null }]
    expect(() => currentIdentityLinkValue(document, actor, 'employee-1', at)).toThrowError(GovernanceStoreError)
    document.draft.identityLinks = [
      { ...document.draft.identityLinks[0], employeeId: 'employee-1', issuer: 'issuer-other', subject: 'subject-other' },
      { ...document.draft.identityLinks[0], id: 'identity-subject', principalId: 'principal-other', employeeId: 'employee-1' },
    ]
    expect(() => currentIdentityLinkValue(document, actor, 'employee-1', at)).toThrowError(GovernanceStoreError)
  })

  it('rejects self-deactivation while allowing reactivation and unrelated links', () => {
    const document = seed()
    const own = currentIdentityLinkValue(document, actor, 'employee-1', at)
    document.draft.identityLinks = [own, { ...own, id: 'identity-other', principalId: 'principal-other', issuer: 'issuer-other', subject: 'subject-other', employeeId: 'employee-2' }]
    expect(() => assertIdentityLinkStatusMutationAllowed(document, actor, own.id, 'inactive')).toThrowError('SELF_IDENTITY_LINK_DEACTIVATION_FORBIDDEN')
    expect(() => assertIdentityLinkStatusMutationAllowed(document, actor, own.id, 'active')).not.toThrow()
    expect(() => assertIdentityLinkStatusMutationAllowed(document, actor, 'identity-other', 'inactive')).not.toThrow()
  })
})


describe('Principal-only retired authority API', () => {
  it.each(['POST', 'GET', 'PATCH'])('returns 410 for %s without identity, body or database access', async (method) => {
    let body = ''
    const response = { statusCode: 0, setHeader: vi.fn(), end: (value: string) => { body = value } }
    const next = vi.fn()
    createOrgmasterGovernanceMiddleware('nonexistent-retirement-fixture', false)({ url: '/api/orgmaster/governance/employee-authority-switch', method } as never, response as never, next)
    await Promise.resolve()
    expect(response.statusCode).toBe(410)
    expect(JSON.parse(body)).toEqual({ error: 'LEGACY_AUTHORITY_SWITCH_RETIRED' })
    expect(next).not.toHaveBeenCalled()
  })
})

describe('QA058-07 mounted actor boundary', () => {
  const providerPairSession: OrgmasterSession = {
    id: 'qa07-provider-pair-session', identityIssuer: 'urn:qa07:workload', identitySubject: 'provider-pair-workload',
    principalId: 'qa07-workload-principal', employeeId: 'qa07-workload-employee', authEpoch: 0,
    sessionSchemaVersion: 2, epochKind: 'provider_pair', principalAuthEpoch: 0,
    issuedAt: '2026-10-23T00:00:00.000Z', authenticatedAt: '2026-10-23T00:00:00.000Z',
    expiresAt: '2099-01-01T00:00:00.000Z', revokedAt: null, assuranceLevel: 'aal1',
  }

  async function call(root: string, session: OrgmasterSession | null, body: Record<string, unknown>, devIdentity = false) {
    const middleware = createOrgmasterGovernanceMiddleware(root, true)
    const server = createServer((request, response) => {
      if (session) setVerifiedRequestIdentity(request, session)
      middleware(request, response, () => { response.statusCode = 404; response.end() })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('QA07_TEST_SERVER_ADDRESS_MISSING')
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/orgmaster/governance/draft`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          ...(devIdentity ? { 'x-orgmaster-dev-issuer': DEV_ISSUER, 'x-orgmaster-dev-subject': DEV_SUBJECT } : {}),
        },
        body: JSON.stringify(body),
      })
      return { status: response.status, body: await response.json() as Record<string, unknown> }
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }

  it('accepts the fixed manager fixture, then rejects forged body actor and provider_pair caller without mutation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-qa07-mounted-'))
    try {
      const initial = await ensureGovernanceStore(root)
      const managerCommand = {
        type: 'SET_PERMISSION_STATUS', commandId: 'qa07-manager-positive', reason: 'QA058-07 mounted manager fixture',
        id: 'permission-orgmaster-governance-manage', status: 'active',
      }
      const managerResponse = await call(root, null, { expectedRevision: initial.revision, command: managerCommand }, true)
      expect(managerResponse.status).toBe(200)
      expect(managerResponse.body).toMatchObject({ status: 'noop' })
      const beforeDeniedRaw = await readFile(getGovernancePaths(root).current, 'utf8')
      const beforeDenied = JSON.parse(beforeDeniedRaw) as { auditEvents: Array<{ commandId: string }> }

      const forgedBody = {
        expectedRevision: (await readGovernanceStore(root)).revision,
        principalId: 'dev-principal-local-admin',
        actor: { principalId: 'dev-principal-local-admin', issuer: DEV_ISSUER, subject: DEV_SUBJECT, employeeId: null },
        command: {
          type: 'SET_PERMISSION_STATUS', commandId: 'qa07-forged-body-actor', reason: 'QA058-07 forged body actor',
          id: 'permission-orgmaster-governance-manage', status: 'active',
        },
      }
      for (const session of [
        { ...providerPairSession, id: 'qa07-ordinary-session', principalId: 'qa07-ordinary-principal', employeeId: 'qa07-ordinary-employee', epochKind: 'principal' as const },
        providerPairSession,
      ]) {
        const denied = await call(root, session, forgedBody)
        expect(denied.status, session.epochKind).toBe(403)
        expect(denied.body).toEqual({ error: 'GOVERNANCE_ADMIN_REQUIRED' })
      }

      const afterDeniedRaw = await readFile(getGovernancePaths(root).current, 'utf8')
      const afterDenied = JSON.parse(afterDeniedRaw) as { auditEvents: Array<{ commandId: string }> }
      expect(afterDeniedRaw).toBe(beforeDeniedRaw)
      expect(afterDenied.auditEvents).toHaveLength(beforeDenied.auditEvents.length)
      expect(afterDenied.auditEvents.some(event => event.commandId === 'qa07-forged-body-actor')).toBe(false)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('DEV-070 verified governance session read diagnostics', () => {
  const verifiedSession: OrgmasterSession = {
    id: 'private-fixture-session', identityIssuer: 'fixture-issuer', identitySubject: 'private-fixture-subject',
    principalId: 'private-fixture-principal', employeeId: 'private-fixture-employee', authEpoch: 0,
    sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 1,
    issuedAt: '2026-10-29T00:00:00.000Z', authenticatedAt: '2026-10-29T00:00:00.000Z',
    expiresAt: '2099-01-01T00:00:00.000Z', revokedAt: null, assuranceLevel: 'aal1',
  }

  function call(session: OrgmasterSession | null, dev = false) {
    const request = {
      url: '/api/orgmaster/governance/session', method: 'GET',
      headers: dev ? { 'x-orgmaster-dev-issuer': DEV_ISSUER, 'x-orgmaster-dev-subject': DEV_SUBJECT } : {},
      socket: { remoteAddress: '127.0.0.1' },
    }
    if (session) setVerifiedRequestIdentity(request as never, session)
    return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const response = {
        statusCode: 0,
        setHeader: vi.fn(),
        end: (value: string) => resolve({ status: response.statusCode, body: JSON.parse(value) }),
      }
      createOrgmasterGovernanceMiddleware('unused-governance-diagnostic-fixture', dev)(
        request as never, response as never, () => reject(new Error('UNHANDLED_SESSION_ROUTE')),
      )
    })
  }

  it('logs only a closed stage and error projection from the original verified read failure', async () => {
    const failure = Object.assign(new GovernanceStoreError('GOVERNANCE_READ_FAILED', [
      { code: 'ADMINISTRATION_INVALID', path: 'draft.private_fixture_path', message: 'private-fixture-issue-message' },
      { code: 'PRIVATE_FIXTURE_UNRECOGNIZED_CODE', path: 'private-fixture-path', message: 'private-fixture-issue' },
      { code: 'ADMINISTRATION_INVALID', path: 'private-fixture-duplicate' },
    ]), {
      message: 'private-fixture-error-message', stack: 'private-fixture-stack',
      query: 'SELECT private_fixture_business_row', rows: [{ secret: 'private-fixture-raw-row' }],
      cause: new Error('private-fixture-cause'), path: 'C:/private-fixture-file',
    })
    const exists = vi.spyOn(persistence, 'persistenceArtifactExists').mockResolvedValue(true)
    const read = vi.spyOn(persistence, 'readPersistenceArtifact').mockRejectedValue(failure)
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(await call(verifiedSession)).toEqual({ status: 503, body: { error: 'ORGMASTER_SOURCE_UNAVAILABLE' } })
      expect(read).toHaveBeenCalledTimes(1)
      expect(warning.mock.calls.map(([value]) => JSON.parse(String(value)))).toEqual([{
        event: 'orgmaster_governance_session_read_failed', stage: 'governance_v3_artifact_read',
        code: 'GOVERNANCE_READ_FAILED', issueCodes: ['ADMINISTRATION_INVALID'],
      }])
      expect(JSON.stringify([...warning.mock.calls, ...error.mock.calls])).not.toMatch(/private[-_]fixture|PRIVATE_FIXTURE/u)
    } finally {
      exists.mockRestore()
      read.mockRestore()
      warning.mockRestore()
      error.mockRestore()
    }
  })

  it('keeps unauthenticated, dev-header and local diagnostics separate from verified request classification', async () => {
    const exists = vi.spyOn(persistence, 'readPersistenceArtifact').mockRejectedValue(new Error('private-fixture-dev-failure'))
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(await call(null)).toEqual({ status: 401, body: { error: 'IDENTITY_CONTEXT_REQUIRED' } })
      expect(exists).not.toHaveBeenCalled()
      expect(await call(null, true)).toEqual({ status: 503, body: { error: 'ORGMASTER_SOURCE_UNAVAILABLE' } })
      expect(exists).toHaveBeenCalledTimes(1)
      expect(warning).not.toHaveBeenCalled()

      expect(await call(verifiedSession)).toEqual({ status: 503, body: { error: 'ORGMASTER_SOURCE_UNAVAILABLE' } })
      expect(warning.mock.calls.map(([value]) => JSON.parse(String(value)))).toEqual([{
        event: 'orgmaster_governance_session_read_failed', stage: 'governance_v3_artifact_read', code: 'UNCLASSIFIED',
      }])

      warning.mockClear()
      expect(await call({ ...verifiedSession, identityIssuer: LOCAL_IDENTITY_ISSUER })).toEqual({
        status: 503, body: { error: 'ORGMASTER_SOURCE_UNAVAILABLE' },
      })
      expect(warning.mock.calls.map(([value]) => JSON.parse(String(value)).event)).toEqual([
        'orgmaster_local_persistence_read_failed', 'orgmaster_local_persistence_read_failed',
      ])
    } finally {
      exists.mockRestore()
      warning.mockRestore()
      error.mockRestore()
    }
  })
})

describe('DEV-060 app permission projection HTTP contract', () => {
  it('reads an accepted historical version without a workspace snapshot as a null summary without rewriting it', async () => {
    vi.stubEnv('ORGMASTER_PERSISTENCE_MODE', 'local-json')
    vi.stubEnv('ORGMASTER_POSTGRES_URL', '')
    const root = await mkdtemp(join(tmpdir(), 'dev057-legacy-version-summary-'))
    const document = (await ensureGovernanceStore(root)).document
    const at = '2026-01-01T00:00:00Z'
    const historical: any = { kind: 'assignment-governance-v3', id: 'historic-without-snapshot', versionNumber: 1,
      publishedAt: at, publishedByPrincipalId: 'principal-a', publishReason: 'retained fixture', snapshotHash: 'historical-unbound',
      effectState: 'not-synchronized', policy: structuredClone(document.draft), externalRoleCatalogs: [] }
    const current = structuredClone(historical)
    current.id = 'current-with-snapshot'; current.versionNumber = 2
    current.organizationSnapshot = { workspaceVersionId: 'workspace-a', workspaceRevision: 'revision-a', capturedAt: at,
      employees: [], departments: [], organizationRoles: [], positions: [], assignments: [] }
    current.policy.roleAssignments = [{ id: 'assignment-a', employeeId: 'employee-a', applicationId: 'orgmaster', roleId: 'role-orgmaster-admin',
      roleCodeSnapshot: 'orgmaster_admin', roleNameSnapshot: 'OrgMaster 管理者', catalogVersion: null, scope: { kind: 'global' }, status: 'active',
      validFrom: at, validTo: null, effectState: 'orgmaster-enforced', basis: 'manual', sources: [], subjectKind: 'employee', targetPrincipalId: null,
      metadata: { sponsorEmployeeId: null, reviewDueAt: null }, createdByPrincipalId: 'principal-a', createdReason: 'fixture' }]
    current.policy.administration = structuredClone(administrationFixture().policy.administration)
    document.publishedVersions = [historical, current]; document.activePolicyVersionId = current.id
    Object.assign(document.draft, { unpublishedBusinessMarker: 'DRAFT_PRIVATE_SENTINEL' })
    Object.assign(document, { commandReceipts: [{ id: 'COMMAND_RECEIPT_SENTINEL', financialCatalogActivation: { id: 'PRIVATE_ACTIVATION_PROOF' } }] })
    const raw = JSON.stringify(bindActiveFixture(document))
    await writeFile(getGovernancePaths(root).current, raw)
    const session: OrgmasterSession = { id: 'summary-session', principalId: 'principal-a', employeeId: 'employee-a', identityIssuer: 'issuer-a', identitySubject: 'subject-a',
      authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 1, issuedAt: at, authenticatedAt: at,
      expiresAt: '2099-01-01T00:00:00Z', revokedAt: null, assuranceLevel: 'aal1' }
    const middleware = createOrgmasterGovernanceMiddleware(root, false)
    const server = createServer((request, response) => {
      if (request.headers['x-test-session'] === 'a') setVerifiedRequestIdentity(request, session)
      if (request.headers['x-test-session'] === 'outside') setVerifiedRequestIdentity(request, {
        ...session, principalId: 'outside', employeeId: 'outside', identitySubject: 'outside',
      })
      middleware(request, response, () => { response.statusCode = 404; response.end() })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('address_missing')
    const url = `http://127.0.0.1:${address.port}/api/orgmaster/governance/`
    try {
      const response = await fetch(url, { headers: { 'x-test-session': 'a' } })
      expect(response.status).toBe(200)
      const snapshot = await response.json()
      expect(snapshot.versions.map((version: any) => ({ id: version.id, organizationVersionId: version.organizationVersionId }))).toEqual([
        { id: historical.id, organizationVersionId: null }, { id: current.id, organizationVersionId: 'workspace-a' },
      ])
      expect(await readFile(getGovernancePaths(root).current, 'utf8')).toBe(raw)
      const usersResponse = await fetch(url + '?view=current', { headers: { 'x-test-session': 'a' } })
      expect(usersResponse.status).toBe(200)
      const users = await usersResponse.json()
      expect(users).toEqual({ contractVersion: 'orgmaster.governance-user-links.v1',
        revision: snapshot.revision, links: expect.any(Array) })
      expect(JSON.stringify(snapshot)).toContain('DRAFT_PRIVATE_SENTINEL')
      expect(JSON.stringify(snapshot)).toContain('COMMAND_RECEIPT_SENTINEL')
      expect(snapshot.document.commandReceipts[0]).not.toHaveProperty('financialCatalogActivation')
      expect(JSON.stringify(snapshot)).not.toContain('PRIVATE_ACTIVATION_PROOF')
      expect(JSON.stringify(users)).not.toMatch(/historic-without-snapshot|DRAFT_PRIVATE_SENTINEL|COMMAND_RECEIPT_SENTINEL|auditEvents/)
      for (const path of [url, url + '?view=current']) {
        const anonymous = await fetch(path)
        expect(anonymous.status).toBe(503)
        expect(await anonymous.json()).toEqual({ error: 'IDENTITY_PROVIDER_NOT_CONFIGURED' })
        const denied = await fetch(path, { headers: { 'x-test-session': 'outside' } })
        expect(denied.status).toBe(403)
        expect(await denied.text()).not.toMatch(/historic-without-snapshot|DRAFT_PRIVATE_SENTINEL|COMMAND_RECEIPT_SENTINEL|subjectHint/)
      }
      expect(usersResponse.headers.get('cache-control')).toBe('no-store')
      expect(await readFile(getGovernancePaths(root).current, 'utf8')).toBe(raw)
      document.draft.identityLinks = [{ id: 'draft-unpublished' }] as never
      await writeFile(getGovernancePaths(root).current, JSON.stringify(document))
      const freshLinks = await (await fetch(url + '?view=current', { headers: { 'x-test-session': 'a' } })).json()
      expect(freshLinks.links).toEqual([])
      document.draft = null as never
      const damaged = JSON.stringify(document)
      await writeFile(getGovernancePaths(root).current, damaged)
      expect((await fetch(url + '?view=current', { headers: { 'x-test-session': 'a' } })).status).toBe(200)
      const assignments = await fetch(url + '?view=assignments', { headers: { 'x-test-session': 'a' } })
      expect(assignments.status).toBe(200)
      expect((await assignments.json()).document.draft.roleAssignments).toHaveLength(1)
      const permission = await fetch(url + 'session', { headers: { 'x-test-session': 'a' } })
      expect((await permission.json()).permissions['orgmaster.governance.manage']).toBe(true)
      expect(await readFile(getGovernancePaths(root).current, 'utf8')).toBe(damaged)
      current.policy.identityLinks.push({ id: 'forged' })
      await writeFile(getGovernancePaths(root).current, JSON.stringify(document))
      expect((await fetch(url + '?view=current', { headers: { 'x-test-session': 'a' } })).status).toBe(500)
      current.policy.identityLinks.pop()
      document.draft = JSON.parse(raw).draft
      const currentSnapshot = current.organizationSnapshot
      delete current.organizationSnapshot
      await writeFile(getGovernancePaths(root).current, JSON.stringify(document))
      expect((await fetch(url, { headers: { 'x-test-session': 'a' } })).status).toBe(500)
      current.organizationSnapshot = currentSnapshot
      document.draft.applications.push(document.draft.applications[0])
      await writeFile(getGovernancePaths(root).current, JSON.stringify(document))
      expect((await fetch(url, { headers: { 'x-test-session': 'a' } })).status).toBe(500)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(root, { recursive: true, force: true })
      vi.unstubAllEnvs()
    }
  })

  it('keeps the source-unavailable response while logging only sanitized local read diagnostics', async () => {
    vi.stubEnv('ORGMASTER_PERSISTENCE_MODE', 'local-json')
    vi.stubEnv('ORGMASTER_POSTGRES_URL', '')
    const root = await mkdtemp(join(tmpdir(), 'dev060-local-source-diagnostic-'))
    const governancePath = getGovernancePaths(root).current
    await mkdir(join(root, 'data'), { recursive: true })
    await writeFile(governancePath, '{"sensitive-source-fragment": invalid')
    const session: OrgmasterSession = {
      id: 'local-source-diagnostic-session', identityIssuer: LOCAL_IDENTITY_ISSUER, identitySubject: 'local-diagnostic',
      principalId: 'local-diagnostic-principal', employeeId: 'employee-local-diagnostic', authEpoch: 0,
      sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 0,
      issuedAt: '2026-10-29T00:00:00.000Z', authenticatedAt: '2026-10-29T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z', revokedAt: null, assuranceLevel: 'aal1',
    }
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const middleware = createOrgmasterGovernanceMiddleware(root, false)
    const server = createServer((request, response) => {
      setVerifiedRequestIdentity(request, session)
      middleware(request, response, () => { response.statusCode = 404; response.end() })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('address_missing')
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/orgmaster/governance/session`)
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ error: 'ORGMASTER_SOURCE_UNAVAILABLE' })
      const diagnostics = warning.mock.calls.map(([value]) => JSON.parse(String(value)))
      expect(diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          event: 'orgmaster_local_persistence_read_failed', stage: 'persistence_artifact_read',
          persistenceTargetActive: false, artifactKey: 'orgmaster-governance.v3.json', errorName: 'SyntaxError',
        }),
        expect.objectContaining({
          event: 'orgmaster_local_persistence_read_failed', stage: 'governance_v3_artifact_read',
          persistenceTargetActive: false, artifactKey: 'orgmaster-governance.v3.json', errorName: 'SyntaxError',
        }),
        expect.objectContaining({
          event: 'orgmaster_local_persistence_read_failed', stage: 'governance_session_store_read',
          persistenceTargetActive: false, errorName: 'GovernanceStoreError', errorCode: 'GOVERNANCE_READ_FAILED',
        }),
      ]))
      const output = JSON.stringify(diagnostics)
      expect(output).not.toContain('sensitive-source-fragment')
      expect(output).not.toContain('invalid')
      expect(output).not.toContain('message')
    } finally {
      warning.mockRestore()
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(root, { recursive: true, force: true })
      vi.unstubAllEnvs()
    }
  })

  it('evaluates verified published grants, ignores positions/draft grants and reflects revocation immediately', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dev060-published-'))
    const actorSession: OrgmasterSession = { id: 'session-a', identityIssuer: 'issuer-a', identitySubject: 'subject-a', principalId: 'principal-a', employeeId: 'employee-a', authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 7, issuedAt: '2026-01-01T00:00:00Z', authenticatedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z', revokedAt: null, assuranceLevel: 'aal1' }
    const initial = await ensureGovernanceStore(root)
    const document = initial.document
    const policy = structuredClone(document.draft)
    policy.roleAssignments = [{ id: 'assignment-a', employeeId: 'employee-a', applicationId: 'orgmaster', roleId: 'role-orgmaster-admin', roleCodeSnapshot: 'orgmaster_admin', roleNameSnapshot: 'OrgMaster 管理者', catalogVersion: null, scope: { kind: 'global' }, status: 'active', validFrom: '2026-01-01T00:00:00Z', validTo: null, effectState: 'orgmaster-enforced', basis: 'manual', sources: [], subjectKind: 'employee', targetPrincipalId: null, metadata: { sponsorEmployeeId: null, reviewDueAt: null }, createdByPrincipalId: 'principal-admin', createdReason: 'fixture' }]
    document.activePolicyVersionId = 'published-a'
    document.publishedVersions = [{ kind: 'assignment-governance-v3', id: 'published-a', versionNumber: 1, publishedAt: '2026-01-01T00:00:00Z', publishedByPrincipalId: 'principal-admin', publishReason: 'fixture', snapshotHash: 'fixture-hash', effectState: 'not-synchronized', policy, externalRoleCatalogs: [], organizationSnapshot: { workspaceVersionId: 'workspace-a', workspaceRevision: 'workspace-revision', capturedAt: '2026-01-01T00:00:00Z', employees: [{ id: 'employee-a', primaryAssignmentId: 'position-a' }], departments: [], organizationRoles: [], positions: [], assignments: [] } }]
    const middleware = createOrgmasterGovernanceMiddleware(root, false)
    const server = createServer((request, response) => { if (request.headers['x-test-session'] === 'a') setVerifiedRequestIdentity(request, actorSession); middleware(request, response, () => { response.statusCode = 404; response.end() }) })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('address_missing')
    const url = `http://127.0.0.1:${address.port}/api/orgmaster/governance/session`
    try {
      expect((await fetch(url)).status).toBe(401)
      await writeFile(getGovernancePaths(root).current, JSON.stringify(bindActiveFixture(document)))
      const allowed = await fetch(url, { headers: { 'x-test-session': 'a' } })
      expect(allowed.status).toBe(200)
      const first = await allowed.json()
      expect(first.permissions['orgmaster.governance.manage']).toBe(true)
      expect(first.management.crossAppOverride).toBe(false)
      expect(first.management.workspaceAccess).toBe(true)
      expect(first.management.administrationAccess).toBe(false)
      policy.roleAssignments[0].status = 'revoked'
      await writeFile(getGovernancePaths(root).current, JSON.stringify(bindActiveFixture(document)))
      const denied = await fetch(url, { headers: { 'x-test-session': 'a' } })
      expect(denied.status).toBe(200)
      const second = await denied.json()
      expect(second.governanceRevision).not.toBe(first.governanceRevision)
      expect(Object.values(second.permissions).every(value => value === false)).toBe(true)
      const organization = document.publishedVersions[0].organizationSnapshot
      organization.departments = [{ id: 'department-a', parentId: null }]
      organization.positions = [{ id: 'position-a', roleId: 'role-orgmaster-admin', departmentId: 'department-a', parentPositionId: null, status: 'active' }]
      organization.assignments = [{ id: 'position-assignment-a', employeeId: 'employee-a', positionId: 'position-a', assignmentType: 'regular', validFrom: '2026-01-01T00:00:00Z', validTo: null }]
      await writeFile(getGovernancePaths(root).current, JSON.stringify(bindActiveFixture(document)))
      const positionOnly = await (await fetch(url, { headers: { 'x-test-session': 'a' } })).json()
      expect(Object.values(positionOnly.permissions).every(value => value === false)).toBe(true)
      await writeFile(getGovernancePaths(root).current, '{unreadable')
      expect((await fetch(url, { headers: { 'x-test-session': 'a' } })).status).toBe(503)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(root, { recursive: true, force: true })
    }
  })
  it('projects a platform-only Principal to all governance operations and removes access on revocation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dev070-root-only-http-'))
    await writeSyntheticWorkspaceFixture(root)
    const current = await ensureGovernanceStore(root)
    const document = current.document
    const policy = structuredClone(document.draft)
    const administration = structuredClone(administrationFixture().policy.administration!)
    administration.grants = administration.grants.filter(grant => grant.applicationId === null)
    policy.administration = administration
    document.activePolicyVersionId = 'published-root-only'
    document.publishedVersions = [{ kind: 'assignment-governance-v3', id: 'published-root-only', versionNumber: 1,
      publishedAt: '2026-11-05T01:00:00.000Z', publishedByPrincipalId: 'owner', publishReason: 'fixture', snapshotHash: 'fixture',
      effectState: 'not-synchronized', policy, externalRoleCatalogs: [],
      organizationSnapshot: { workspaceVersionId: 'workspace-root', workspaceRevision: 'revision-root', capturedAt: '2026-11-05T01:00:00.000Z', employees: [], departments: [], organizationRoles: [], positions: [], assignments: [] },
    }]
    await writeFile(getGovernancePaths(root).current, JSON.stringify(bindActiveFixture(document)))
    const session: OrgmasterSession = { id: 'session-root', identityIssuer: 'issuer', identitySubject: 'subject', principalId: 'p-a', employeeId: 'e-a',
      authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 0, issuedAt: '2026-11-05T01:00:00.000Z',
      authenticatedAt: '2026-11-05T01:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z', revokedAt: null, assuranceLevel: 'aal1' }
    const middleware = createOrgmasterGovernanceMiddleware(root, false)
    const server = createServer((request, response) => { setVerifiedRequestIdentity(request, session); middleware(request, response, () => { response.statusCode = 404; response.end() }) })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('address_missing')
    try {
      const base = `http://127.0.0.1:${address.port}/api/orgmaster/governance`
      const projection = await (await fetch(`${base}/session`)).json()
      expect(projection.management).toMatchObject({ administrationAccess: true, workspaceAccess: true, crossAppOverride: true, financialAssignmentAccess:true })
      expect(Object.values(projection.permissions).every(value => value === true)).toBe(true)
      for (const path of ['/', '/audit', '/versions/published-root-only', '/commands/known-command', '/privileged-assignments?applicationId=ai-pdm&stableRoleId=role-system-admin', '/applications/ai-pdm/role-capabilities', '/applications/financial-management-system/management-grants']) {
        expect((await fetch(`${base}${path}`)).status,path).toBe(200)
      }
      document.publishedVersions[0].policy.administration!.grants[0].status = 'revoked'
      await writeFile(getGovernancePaths(root).current, JSON.stringify(bindActiveFixture(document)))
      const revoked = await (await fetch(`${base}/session`)).json()
      expect(revoked.management.administrationAccess).toBe(false)
      expect(revoked.management.workspaceAccess).toBe(false)
      expect((await fetch(`${base}/commands/known-command`)).status).toBe(403)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(root, { recursive: true, force: true })
    }
  })
  it('returns a versioned projection from the canonical OrgMaster catalog without external roles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dev060-projection-'))
    await ensureGovernanceStore(root)
    const middleware = createOrgmasterGovernanceMiddleware(root, true)
    const server = createServer((request, response) => middleware(request, response, () => { response.statusCode = 404; response.end() }))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('address_missing')
    try {
      const url = 'http://127.0.0.1:' + address.port + '/api/orgmaster/governance/session'
      const absent = await fetch(url)
      expect(absent.status).toBe(401)
      const response = await fetch(url, { headers: { 'x-orgmaster-dev-issuer': DEV_ISSUER, 'x-orgmaster-dev-subject': DEV_SUBJECT } })
      const body = await response.json()
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(body).toMatchObject({ contractVersion: 'orgmaster.frontend-permission-projection.v1', applicationId: 'orgmaster', principalId: 'dev-principal-local-admin' })
      expect(Object.keys(body.permissions).sort()).toEqual(ORGMASTER_PERMISSIONS.map(({ code }) => code).sort())
      expect(isOrgMasterPermissionProjection(body, 'dev-principal-local-admin')).toBe(true)
      expect(Object.values(body.permissions).every(value => typeof value === 'boolean')).toBe(true)
      expect(body).not.toHaveProperty('capabilities')
      expect(body).not.toHaveProperty('actor')
      expect(body.management).toHaveProperty('crossAppOverride')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(root, { recursive: true, force: true })
    }
  })
})
