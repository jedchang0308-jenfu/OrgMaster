import { createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { publicationSnapshotHash } from '../src/governance/commands'
import type { GovernanceActorContext } from '../src/governance/types'
import { ApplicationEntitlementError } from './applicationEntitlementCommon'
import { assertOrgmasterStagingLifecycleTarget } from './orgmasterStagingLifecycleTarget'
import { readSessionToken } from './orgmasterAuthCookies'

const cookieName = '__Host-orgmaster_staging_fms_first'
const issuer = 'https://securetoken.google.com/jenfu-platform-nonprod'
function denied(): never { throw new ApplicationEntitlementError('APP_MANAGEMENT_GRANT_REQUIRED') }
export function assertStagingCatalogTarget(environment = process.env) {
  if (environment.K_SERVICE !== 'orgmaster-stg' || environment.NODE_ENV !== 'production' ||
    !/^[a-f0-9]{64}$/.test(environment.ORGMASTER_STAGING_FMS_ROOT_SHA256 ?? '') ||
    !environment.ORGMASTER_SESSION_HASH_PEPPER) denied()
  try { return assertOrgmasterStagingLifecycleTarget(environment) }
  catch { return denied() }
}

function actorProof(token:string, authenticatedAt:string, pin:string, environment:NodeJS.ProcessEnv) {
  return createHmac('sha256',environment.ORGMASTER_SESSION_HASH_PEPPER!)
    .update(JSON.stringify([cookieName, token, Date.parse(authenticatedAt), pin])).digest('hex')
}

// The existing app session has no provider column. Bind only a fresh verified Google
// handoff to its own opaque session. The marker cannot authenticate a request.
export function stagingFmsMarker(environment:NodeJS.ProcessEnv, token:string, handoff:{
  identity:{identityIssuer:string;identitySubject:string;principalId:string;employeeId:string}
  authentication:{authenticatedAt:string;signInProvider:string;emailVerified:boolean}
},now:number):string[] {
  if (!environment.ORGMASTER_STAGING_FMS_ROOT_SHA256) return []
  try { assertStagingCatalogTarget(environment) } catch { return [] }
  const {identity,authentication:auth}=handoff
  const life=Math.floor((Date.parse(auth.authenticatedAt)+300000-now)/1000)
  const pin=publicationSnapshotHash([identity.principalId,identity.employeeId,identity.identityIssuer,identity.identitySubject])
  if (identity.identityIssuer!==issuer || auth.signInProvider!=='google.com' || !auth.emailVerified ||
    !Number.isFinite(life) || life<1 || life>300 || pin!==environment.ORGMASTER_STAGING_FMS_ROOT_SHA256) return []
  return [cookieName+'='+actorProof(token,auth.authenticatedAt,pin,environment)+'; Path=/; Max-Age='+life+'; Secure; HttpOnly; SameSite=Strict']
}

export function assertFreshStagingGoogle(request:IncomingMessage,actor:GovernanceActorContext,now=Date.now()) {
  const target=assertStagingCatalogTarget()
  const age=now-Date.parse(actor.authenticatedAt ?? '')
  const pin=publicationSnapshotHash([actor.principalId,actor.employeeId,actor.issuer,actor.subject])
  const token=readSessionToken(request.headers.cookie,target.orgmaster)
  const markers=(request.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(cookieName+'='))
  const marker=markers[0]?.slice(cookieName.length+1)??''
  if (request.headers.origin!==target.orgmaster || actor.bootstrap || actor.issuer!==issuer || !actor.employeeId ||
    !actor.sessionId || !Number.isFinite(age) || age<0 || age>=300000 || pin!==process.env.ORGMASTER_STAGING_FMS_ROOT_SHA256 ||
    !token || markers.length!==1 || !/^[a-f0-9]{64}$/.test(marker) ||
    !timingSafeEqual(Buffer.from(marker),Buffer.from(actorProof(token,actor.authenticatedAt!,pin,process.env)))) denied()
}
