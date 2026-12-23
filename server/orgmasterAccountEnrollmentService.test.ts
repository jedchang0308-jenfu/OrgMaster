import { mkdtemp, rm, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createAccountEnrollmentService } from './orgmasterAccountEnrollmentService'
import { createLocalAccountProvisioningAdapter } from './orgmasterAccountProvisioningPort'
import { DEVELOPMENT_AUTH_PROFILES } from './orgmasterGovernanceIdentity'
import { ensureGovernanceStore } from './orgmasterGovernanceStore'
import { writeSyntheticWorkspaceFixture } from './syntheticWorkspaceFixture'
import { createOrgmasterAccountEnrollmentRuntime, orgmasterAccountEnrollmentApiPlugin } from './orgmasterAccountEnrollmentApi'
import { createUuidV7 } from '../src/employeeIdentity'
import { AccountEnrollmentStoreError, createAccountEnrollmentStore, getAccountEnrollmentPaths } from './orgmasterAccountEnrollmentStore'

// orgmasterAccountEnrollmentService
describe('account enrollment service safeguards', () => {
  it('production mode fails closed and recovery does not probe a local ledger', async () => { const root = await mkdtemp(join(tmpdir(), 'orgmaster-service-')); try { const service = createAccountEnrollmentService({ root, devEnabled: false, provider: null }); await expect(service.recoverIncompleteEnrollments()).resolves.toEqual({ inspected: 0, advanced: 0, remaining: 0 }); await expect(service.invite({ principalId: 'p', issuer: 'i', subject: 's', employeeId: null, bootstrap: false }, { commandId: 'c', employeeId: 'missing', email: 'x@orgmaster.test' })).rejects.toBeDefined() } finally { await rm(root, { recursive: true, force: true }) } })
  it('projects an employee and records an idempotent local invitation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-service-'))
    try {
      const { document } = await writeSyntheticWorkspaceFixture(root)
      await ensureGovernanceStore(root)
      const actor = { principalId: DEVELOPMENT_AUTH_PROFILES[0].principalId,
        issuer: 'urn:orgmaster:dev', subject: DEVELOPMENT_AUTH_PROFILES[0].subject,
        employeeId: DEVELOPMENT_AUTH_PROFILES[0].employeeId, bootstrap: true }
      const service = createAccountEnrollmentService({ root, devEnabled: true,
        provider: createLocalAccountProvisioningAdapter() })
      const employeeId = document.state.employees.find((employee) =>
        employee.id !== actor.employeeId && employee.status === 'active')?.id
      if (!employeeId) throw new Error('synthetic invite target missing')
      const initial = await service.readEmployeeAccess(actor, employeeId)
      expect(initial.capabilities.invite).toBe(true)
      const result = await service.invite(actor, { commandId: 'invite-command-1', employeeId,
        email: 'new.service@orgmaster.test' })
      expect(result.disposition).toBe('created')
      expect(result.view.enrollments[0]).toMatchObject({ status: 'pending_acceptance',
        emailHint: 'n******e@orgmaster.test' })
      await expect(service.invite(actor, { commandId: 'invite-command-1', employeeId,
        email: 'new.service@orgmaster.test' })).resolves.toMatchObject({ disposition: 'replayed' })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

// orgmasterAccountEnrollmentApi
describe('account enrollment api composition', () => {
  it('creates one runtime with startup readiness and plugin registration', async () => { const runtime = createOrgmasterAccountEnrollmentRuntime({ root: process.cwd(), devEnabled: false }); await expect(runtime.startupRecovery).resolves.toMatchObject({ status: 'ready' }); expect(typeof runtime.middleware).toBe('function'); expect(orgmasterAccountEnrollmentApiPlugin({ runtime }).name).toBe('orgmaster-account-enrollment-api') })
})

// orgmasterAccountEnrollmentStore
describe('account enrollment local ledger', () => {
  it('pure GET stays empty and first legal mutation lazy seeds', async () => { const root = await mkdtemp(join(tmpdir(), 'orgmaster-account-')); try { const store = createAccountEnrollmentStore({ root, devEnabled: true }); const empty = await store.readExisting(); expect(empty.exists).toBe(false); await expect(stat(getAccountEnrollmentPaths(root).current)).rejects.toThrow(); const id = createUuidV7(); const receipt = { commandId: 'command-1', requestHash: 'a'.repeat(64), action: 'invite_new' as const, employeeId: 'employee-1', enrollmentId: id, providerRequestKey: `account-enrollment:${id}`, createdAt: new Date().toISOString() }; await store.commit(null, (document) => ({ ...document, enrollments: [{ id, employeeId: 'employee-1', kind: 'invite_new', providerKey: 'local-deterministic', providerRequestKey: receipt.providerRequestKey, targetEmail: 'new@orgmaster.test', targetEmailHash: 'b'.repeat(64), targetEmailHint: 'n***w@orgmaster.test', providerOperationRef: null, status: 'requested', statusReasonCode: 'invite_requested', candidateLeaseId: null, identityLinkId: null, createdByPrincipalId: 'p', createdAt: receipt.createdAt, updatedAt: receipt.createdAt, expiresAt: null, revision: 1 }], commands: [receipt] })); const saved = await store.readExisting(); expect(saved.exists).toBe(true); expect(JSON.parse(await readFile(getAccountEnrollmentPaths(root).current, 'utf8')).schemaVersion).toBe(1) } finally { await rm(root, { recursive: true, force: true }) } })
  it('enforces revision CAS and disabled mode never writes', async () => { const root = await mkdtemp(join(tmpdir(), 'orgmaster-account-')); try { const store = createAccountEnrollmentStore({ root, devEnabled: false }); await expect(store.commit(null, (document) => document)).rejects.toMatchObject({ code: 'ACCOUNT_ENROLLMENT_WRITE_FAILED' }); const enabled = createAccountEnrollmentStore({ root, devEnabled: true }); await expect(enabled.commit('wrong', (document) => document)).rejects.toBeInstanceOf(AccountEnrollmentStoreError) } finally { await rm(root, { recursive: true, force: true }) } })
})
