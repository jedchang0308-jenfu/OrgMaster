import {afterEach,expect,it,vi} from 'vitest'
import {createFirebaseIdentityProvider} from './orgmasterFirebaseIdentityProvider'
const sdk=vi.hoisted(()=>({verifyIdToken:vi.fn()}))
vi.mock('firebase-admin/app',()=>({getApps:()=>[],applicationDefault:()=>({}),initializeApp:()=>({})}))
vi.mock('firebase-admin/auth',()=>({getAuth:()=>({verifyIdToken:sdk.verifyIdToken})}))
const issuer='https://securetoken.google.com/jenfu-platform-nonprod',project='jenfu-platform-nonprod'
const decoded=()=>({iss:issuer,aud:project,sub:'synthetic-uid',uid:'synthetic-uid',auth_time:123,email:'person@example.test',email_verified:true,firebase:{sign_in_provider:'google.com',identities:{'google.com':['synthetic-provider-id']}}})
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks()})
it.each([{disabled:true},{validSince:'124'},{emailVerified:false},{email:'different@example.test'}])('retains native disabled/revocation/account fences with selected read credential: %j',async patch=>{
 sdk.verifyIdToken.mockResolvedValue(decoded())
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({users:[{localId:'synthetic-uid',validSince:'123',email:'person@example.test',emailVerified:true,...patch}]}),{status:200})))
 const provider=createFirebaseIdentityProvider(issuer,project,{appName:'synthetic-unit-test',credential:{getAccessToken:async()=>({access_token:'synthetic-token',expires_in:300})},userAdc:{projectId:project,sourceAuth:{getClient:async()=>({getAccessToken:async()=>({token:'synthetic-token'})})} as never}})
 await expect(provider.verifyIdToken('synthetic-id-token')).rejects.toThrow('account state rejects')
 expect(sdk.verifyIdToken).toHaveBeenCalledWith('synthetic-id-token',false)
})
it('keeps formal/default SDK revocation verification enabled',async()=>{
 sdk.verifyIdToken.mockResolvedValue(decoded());const request=vi.fn();vi.stubGlobal('fetch',request)
 await expect(createFirebaseIdentityProvider(issuer,project).verifyIdToken('synthetic-id-token')).resolves.toMatchObject({issuer,subject:'synthetic-uid'})
 expect(sdk.verifyIdToken).toHaveBeenCalledWith('synthetic-id-token',true);expect(request).not.toHaveBeenCalled()
})
