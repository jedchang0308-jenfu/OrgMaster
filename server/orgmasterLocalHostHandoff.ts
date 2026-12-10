type Identity = { identityIssuer: string; identitySubject: string; principalId: string; employeeId: string }
type LocalHandoff = {
 contractVersion: 'jenfu.local-host-handoff.v1' | 'jenfu.local-host-handoff.v2' | 'jenfu.local-google-handoff.v1'; issuer: string; audience: 'orgmaster'; source: 'central-test' | 'google';
 identity: Identity; mappingRevision: string; authState: { authEpoch: number; revokedBefore: string | null };
 authenticatedAt: string; issuedAt: string; expiresAt: string; sourceSessionExpiresAt: string | null;
 authorization: { applicationId: 'orgmaster'; assignmentVersion: number };
 sessionPolicy?: { policyVersion: 'jenfu.local-session-policy.v1'; persistence: 'local-unbounded' };
 googleProof?: { email: string; emailVerified: true; signInProvider: 'google.com'; secondFactor: 'totp' | null };
}
const exact = (value: unknown,keys: string[]) => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key))
export function parseOrgmasterLocalHostHandoff(value: unknown,issuer: string,now: number,environment = process.env,ownerOrigin?: string): LocalHandoff {
 const input = value as LocalHandoff
 const broker = new URL(issuer)
 let localOrigin = false
 try { const origin = new URL(ownerOrigin ?? ''); localOrigin = origin.origin === ownerOrigin && origin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(origin.hostname) } catch { /* fail closed below */ }
 const v2 = input?.contractVersion === 'jenfu.local-host-handoff.v2'
 const google = input?.contractVersion === 'jenfu.local-google-handoff.v1'
 const persistent = v2 || google
 const keys = ['contractVersion','issuer','audience','source','identity','mappingRevision','authState','authenticatedAt','issuedAt','expiresAt','sourceSessionExpiresAt','authorization', ...(persistent ? ['sessionPolicy'] : []), ...(google ? ['googleProof'] : [])]
 if (environment.JENFU_LOCAL_HOST_MODE !== 'integrated' || environment.NODE_ENV !== 'development' || environment.K_SERVICE || broker.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(broker.hostname) || environment.K_REVISION || persistent && !localOrigin
  || !exact(input,keys)
  || !['jenfu.local-host-handoff.v1','jenfu.local-host-handoff.v2','jenfu.local-google-handoff.v1'].includes(input.contractVersion) ||
  (google ? input.source !== 'google' : input.source !== 'central-test') || input.issuer !== issuer || input.audience !== 'orgmaster'
  || !exact(input.identity,['identityIssuer','identitySubject','principalId','employeeId'])
  || input.identity.identityIssuer !== 'urn:jenfu:local-principal-sandbox'
  || !Object.values(input.identity).every(item => typeof item === 'string' && item.trim() === item && item.length > 0 && item.length <= 255)
  || !/^[1-9][0-9]*$/.test(input.mappingRevision) || !exact(input.authState,['authEpoch','revokedBefore'])
  || !Number.isSafeInteger(input.authState.authEpoch) || input.authState.authEpoch < 0
  || !exact(input.authorization,['applicationId','assignmentVersion']) || input.authorization.applicationId !== 'orgmaster'
  || !Number.isSafeInteger(input.authorization.assignmentVersion) || input.authorization.assignmentVersion < 1 ||
  (persistent && (!input.sessionPolicy || !exact(input.sessionPolicy,['policyVersion','persistence']) || input.sessionPolicy.policyVersion !== 'jenfu.local-session-policy.v1' || input.sessionPolicy.persistence !== 'local-unbounded')) ||
  (google && (!input.googleProof || !exact(input.googleProof,['email','emailVerified','signInProvider','secondFactor']) || typeof input.googleProof.email !== 'string' || input.googleProof.email.trim() !== input.googleProof.email || !input.googleProof.email || input.googleProof.email.length > 320 || input.googleProof.emailVerified !== true || input.googleProof.signInProvider !== 'google.com' || ![null,'totp'].includes(input.googleProof.secondFactor)))) throw new Error('local handoff invalid')
 const authenticated = Date.parse(input.authenticatedAt), issued = Date.parse(input.issuedAt), expires = Date.parse(input.expiresAt)
 const source = persistent ? null : Date.parse(input.sourceSessionExpiresAt!)
 if (![authenticated,issued,expires,...(source === null ? [] : [source])].every(Number.isFinite) || authenticated > issued || issued > now+5000 || expires <= now || expires <= issued || source !== null && expires > source || expires-issued > 60000 ||
  persistent && input.sourceSessionExpiresAt !== null || !persistent && (typeof input.sourceSessionExpiresAt !== 'string' || !Number.isFinite(source))
  || input.authState.revokedBefore !== null && (!Number.isFinite(Date.parse(input.authState.revokedBefore)) || authenticated <= Date.parse(input.authState.revokedBefore))) throw new Error('local handoff expired')
 return input
}
