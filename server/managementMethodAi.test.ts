import { describe, expect, it, vi } from 'vitest'
import { FakeManagementMethodDraftGenerator, OpenAiManagementMethodDraftGenerator } from './managementMethodAi'
import { mapManagementMethodError, MANAGEMENT_METHOD_API_PATH } from './managementMethodApi'
import { ManagementMethodStoreError } from './managementMethodStore'
import { managementMethodPermissionCodes, actorFromRequest } from './managementMethodAuthorization'
import { DEVELOPMENT_AUTH_PROFILES, DEV_ISSUER, DEV_SUBJECT, developmentPermissionForActor } from './orgmasterGovernanceIdentity'
import { setVerifiedRequestIdentity } from './orgmasterRequestIdentity'

// managementMethodAi
describe('management method AI adapters', () => {
  it('creates a deterministic local draft without inventing a fixed workflow', async () => {
    const input = { creationRequestId: crypto.randomUUID(), requestedTitle: null, goalAndPurpose: '維持設備保養原則', confirmedCurrentFacts: '由現場主管依設備狀況安排', confirmedTargetRules: '保留必要紀錄', existingContent: null, selectedMedia: [] }
    const generated = await new FakeManagementMethodDraftGenerator().generate(input)
    expect(generated.meta.provider).toBe('fake')
    expect(generated.body.content[0].type).toBe('heading')
    expect(JSON.stringify(generated.body)).not.toContain('待確認')
  })
  it('fails closed when production provider configuration is missing', () => {
    try {
      new OpenAiManagementMethodDraftGenerator('', '')
      throw new Error('expected missing provider configuration')
    } catch (error) {
      expect(error).toMatchObject({ code: 'AI_PROVIDER_NOT_CONFIGURED' })
    }
  })
})

// managementMethodApi
describe('management method API boundary', () => {
  it('keeps the fixed base path and maps negative responses without leaking stacks', () => {
    expect(MANAGEMENT_METHOD_API_PATH).toBe('/api/orgmaster/management-methods')
    expect(mapManagementMethodError(new ManagementMethodStoreError('DRAFT_REVISION_CONFLICT'))).toEqual({ status: 409, code: 'DRAFT_REVISION_CONFLICT' })
    expect(mapManagementMethodError(new Error('internal'))).toEqual({ status: 500, code: 'MANAGEMENT_METHOD_WRITE_FAILED' })
  })
})

// managementMethodAuthorization
describe('management method authorization mapping', () => {
  it('cannot override a verified real Principal with stale development credentials in a downstream API', () => {
    const request = { socket: { remoteAddress: '127.0.0.1' }, headers: { cookie: 'orgmaster_dev_profile=administrator', 'x-orgmaster-dev-issuer': DEV_ISSUER, 'x-orgmaster-dev-subject': DEV_SUBJECT } } as any
    setVerifiedRequestIdentity(request, { id: 'real-session', principalId: 'principal-real', employeeId: 'employee-real', identityIssuer: 'https://securetoken.google.com/nonprod', identitySubject: 'uid-real', assuranceLevel: 'aal1', principalAuthEpoch: 1 } as any)
    expect(actorFromRequest(request, true)).toMatchObject({ principalId: 'principal-real', employeeId: 'employee-real', bootstrap: false })
  })
  it.each(['cookie', 'headers'])('refuses a downstream dev bootstrap actor via %s in SSO mode', source => {
    vi.stubEnv('ORGMASTER_JENFU_SSO_HANDOFF_MODE', 'on')
    try {
      const request = { socket: { remoteAddress: '127.0.0.1' }, headers: source === 'cookie'
        ? { cookie: 'orgmaster_dev_profile=administrator' }
        : { 'x-orgmaster-dev-issuer': DEV_ISSUER, 'x-orgmaster-dev-subject': DEV_SUBJECT } } as any
      expect(actorFromRequest(request, true)).toBeNull()
    } finally { vi.unstubAllEnvs() }
  })
  it('uses the six DEV-027 orgmaster permissions', () => {
    expect(Object.values(managementMethodPermissionCodes)).toEqual(expect.arrayContaining([
      'orgmaster.management_method.create',
      'orgmaster.management_method.read_readable',
      'orgmaster.management_method.read_draft',
      'orgmaster.management_method.edit_draft',
      'orgmaster.management_method.manage_read_availability',
      'orgmaster.management_method.manage_metadata',
    ]))
    expect(Object.keys(managementMethodPermissionCodes)).toHaveLength(6)
  })

  it('keeps the loopback development identity as the bootstrap actor', () => {
    const request = {
      socket: { remoteAddress: '127.0.0.1' },
      headers: { 'x-orgmaster-dev-issuer': DEV_ISSUER, 'x-orgmaster-dev-subject': DEV_SUBJECT },
    } as any
    expect(actorFromRequest(request, true)).toMatchObject({ principalId: 'dev-principal-local-admin', bootstrap: true })
  })

  it('keeps the four local role permission profiles deterministic', () => {
    const actor = (id: (typeof DEVELOPMENT_AUTH_PROFILES)[number]['id']) => {
      const profile = DEVELOPMENT_AUTH_PROFILES.find((candidate) => candidate.id === id)!
      return { principalId: profile.principalId, issuer: DEV_ISSUER, subject: profile.subject, employeeId: profile.employeeId, bootstrap: profile.bootstrap }
    }
    expect(developmentPermissionForActor(actor('administrator'), 'orgmaster.governance.publish')).toBe(true)
    expect(developmentPermissionForActor(actor('governance-manager'), 'orgmaster.governance.manage')).toBe(true)
    expect(developmentPermissionForActor(actor('governance-manager'), 'orgmaster.governance.publish')).toBe(false)
    expect(developmentPermissionForActor(actor('method-manager'), 'orgmaster.management_method.edit_draft')).toBe(true)
    expect(developmentPermissionForActor(actor('method-manager'), 'orgmaster.governance.manage')).toBe(false)
    expect(developmentPermissionForActor(actor('employee'), 'orgmaster.management_method.read_readable')).toBe(true)
    expect(developmentPermissionForActor(actor('employee'), 'orgmaster.management_method.edit_draft')).toBe(false)
  })
})
