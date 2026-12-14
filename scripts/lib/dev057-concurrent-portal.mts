import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createPortalDatabase, closePortalDatabase, resolvePortalDatabaseConfig } from '@/lib/db'
import { createAuthEpochRepository } from '@/lib/auth/auth-epoch-repository'
import { createPrincipalAdmissionRepository } from '@/lib/auth/principal-admission-repository'
import { createPortalSessionRepository } from '@/lib/auth/portal-session-repository'
import { createPortalAppVisibilityRepository } from '@/lib/portal/app-visibility-repository'
import { createSsoHandoffRepository } from '@/lib/auth/sso-handoff-repository'
import { createSsoHandoffService, SsoHandoffError } from '@/lib/auth/sso-handoff-service'
import { createPortalAuthService } from '@/lib/auth/require-portal-session'
import { createSsoAuthorizeRoute } from '@/app/api/sso/authorize/authorize-handler'
import { createSsoTokenRoute } from '@/app/api/sso/token/token-handler'
import { createOpaqueSessionToken, hashSessionToken, sessionCookie } from '@/lib/auth/session-cookie'

export const issuer = 'https://securetoken.google.com/isolated-native-project'
export type InitializePrincipal = (database: ReturnType<typeof createPortalDatabase>, principalId: string) => Promise<{ authEpoch: number }>
export type Person = { principalId: string; employeeId: string; subject: string; email: string }
export { closePortalDatabase, resolvePortalDatabaseConfig }

// DEV-015's single-account broker serializes requests on one pg.Client. Use the
// same handlers here with Platform's own multi-connection pool and transactions.
export function concurrentPortal(
  postgresUrl: string, origin: string, targetOrigin: string, people: Person[], serviceToken: string,
  initializePrincipal: InitializePrincipal,
) {
  const database = createPortalDatabase(postgresUrl, {})
  const pepper = randomBytes(32).toString('hex')
  const principals = createPrincipalAdmissionRepository(database)
  const sessions = createPortalSessionRepository(database, { touchLastSeenOnLookup: false })
  const epochs = createAuthEpochRepository(database)
  const visibility = createPortalAppVisibilityRepository(database)
  const client = {
    clientId: 'orgmaster', callbackUri: targetOrigin + '/api/auth/jenfu-sso/callback', targetOrigin,
    phase: 'launch', serviceAccountEmail: 'orgmaster@fixture.invalid', serviceAccountSubject: 'fixture-orgmaster',
    handoffVersion: 'jenfu.sso-handoff.v2',
  }
  const runtime: any = {
    database, sessions, epochs, principals, appVisibility: visibility, ssoHandoff: createSsoHandoffRepository(database),
    configResult: { configured: true, config: {
      publicBaseUrl: new URL(origin), sessionHashPepper: pepper, secureCookie: false, identityIssuer: issuer,
    } },
    ssoConfigResult: { configured: true, config: {
      brokerOrigin: origin, issuer: origin + '/api/sso', clients: { orgmaster: client },
    } },
    appRegistryResult: { configured: true, supportHref: '/login', registry: [{
      applicationId: 'orgmaster', displayName: 'OrgMaster', status: 'active', sortOrder: 0,
      launchUrl: targetOrigin, environment: 'test', contractVersion: 'jenfu.portal.app-registry.v1',
    }] },
    firebase: { async readAccount(subject: string) {
      const person = people.find(p => p.subject === subject)
      if (!person) throw new Error('UNKNOWN_SYNTHETIC_SUBJECT')
      return { disabled: false, email: person.email, emailVerified: true, tokensValidAfterTime: null }
    } },
  }
  const handoff: typeof createSsoHandoffService = input => createSsoHandoffService({
    ...input, async verifyServiceIdentity(token, audience) {
      if (token !== serviceToken || audience !== origin) throw new SsoHandoffError('sso_service_identity_invalid', 401)
      return { issuer: 'urn:jenfu:isolated-oidc', email: client.serviceAccountEmail, subject: client.serviceAccountSubject, audience }
    },
  })
  const auth = createPortalAuthService(runtime)
  const authorize = createSsoAuthorizeRoute({
    createRuntime: () => runtime,
    verifyContext: (_, cookie) => auth.verifyContext(cookie),
    authorize: (_, request, context) => handoff({
      config: runtime.ssoConfigResult.config, repository: runtime.ssoHandoff, sessions, principals, epochs,
      registryResult: runtime.appRegistryResult, visibility, firebase: runtime.firebase,
    }).authorize(request, context),
  })
  const exchange = createSsoTokenRoute({
    createRuntime: () => runtime, createHandoff: handoff,
    createProjedHandoff: () => { throw new Error('ORGMASTER_ONLY') },
  })
  return {
    authorize, exchange,
    // Start from a different authenticated Portal session for each person.
    // Neither the OrgMaster session nor the authorization code is seeded.
    async prepare(person: Person, onStage: (stage: string) => void = () => {}) {
      const { principalId, employeeId, subject, email } = person
      onStage('portal-mapping')
      const mapping = await principals.resolveActivePrincipal(issuer, subject)
      assert.ok(mapping.principalId === principalId && mapping.employeeId === employeeId)
      onStage('portal-visibility')
      assert.equal((await visibility.findVisibleOrgmaster(issuer, subject))?.applicationId, 'orgmaster')
      onStage('platform-epoch')
      const initialized = await initializePrincipal(database, principalId)
      const state = await epochs.readPrincipalState(principalId)
      assert.equal(state.authEpoch, initialized.authEpoch)
      const now = new Date().toISOString()
      assert.ok(!state.revokedBefore || Date.parse(now) > Date.parse(state.revokedBefore))
      const token = createOpaqueSessionToken()
      onStage('portal-session-create')
      await sessions.create({
        sessionIdHash: hashSessionToken(pepper, token), identityIssuer: issuer, identitySubject: subject,
        principalId, employeeId, authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal',
        principalAuthEpoch: state.authEpoch, issuedAt: now, authenticatedAt: now,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(), assuranceLevel: 'aal1',
        authenticationContext: { email, emailVerified: true, signInProvider: 'google.com', secondFactor: null },
      })
      return { name: sessionCookie(token, false).split('=')[0], value: token,
        domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' as const }
    },
  }
}
