type Identity = { identityIssuer: string; identitySubject: string; principalId: string; employeeId: string }
type LocalHandoff = {
 contractVersion: 'jenfu.local-host-handoff.v1'; issuer: string; audience: 'orgmaster'; source: 'central-test';
 identity: Identity; mappingRevision: string; authState: { authEpoch: number; revokedBefore: string | null };
 authenticatedAt: string; issuedAt: string; expiresAt: string; sourceSessionExpiresAt: string;
 authorization: { applicationId: 'orgmaster'; assignmentVersion: number };
}
const exact = (value: unknown,keys: string[]) => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key))
export function parseOrgmasterLocalHostHandoff(value: unknown,issuer: string,now: number,environment = process.env): LocalHandoff {
 const input = value as LocalHandoff
 const broker = new URL(issuer)
 if (environment.JENFU_LOCAL_HOST_MODE !== 'integrated' || environment.NODE_ENV !== 'development' || environment.K_SERVICE || broker.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(broker.hostname)
  || !exact(input,['contractVersion','issuer','audience','source','identity','mappingRevision','authState','authenticatedAt','issuedAt','expiresAt','sourceSessionExpiresAt','authorization'])
  || input.contractVersion !== 'jenfu.local-host-handoff.v1' || input.source !== 'central-test' || input.issuer !== issuer || input.audience !== 'orgmaster'
  || !exact(input.identity,['identityIssuer','identitySubject','principalId','employeeId'])
  || input.identity.identityIssuer !== 'urn:jenfu:local-principal-sandbox'
  || !Object.values(input.identity).every(item => typeof item === 'string' && item.trim() === item && item.length > 0 && item.length <= 255)
  || !/^[1-9][0-9]*$/.test(input.mappingRevision) || !exact(input.authState,['authEpoch','revokedBefore'])
  || !Number.isSafeInteger(input.authState.authEpoch) || input.authState.authEpoch < 0
  || !exact(input.authorization,['applicationId','assignmentVersion']) || input.authorization.applicationId !== 'orgmaster'
  || !Number.isSafeInteger(input.authorization.assignmentVersion) || input.authorization.assignmentVersion < 1) throw new Error('local handoff invalid')
 const [authenticated,issued,expires,source] = [input.authenticatedAt,input.issuedAt,input.expiresAt,input.sourceSessionExpiresAt].map(Date.parse)
 if (![authenticated,issued,expires,source].every(Number.isFinite) || authenticated > issued || issued > now+5000 || expires <= now || expires <= issued || expires > source || expires-issued > 60000
  || input.authState.revokedBefore !== null && (!Number.isFinite(Date.parse(input.authState.revokedBefore)) || authenticated <= Date.parse(input.authState.revokedBefore))) throw new Error('local handoff expired')
 return input
}
