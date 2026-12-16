import {afterEach,describe,expect,it,vi} from 'vitest'
import {createDev023GoogleReadProviders} from './orgmasterDev023GoogleCredentials'
import {createOrgmasterAuthRuntime} from './orgmasterAuthApi'
import {closeOrgmasterDatabase} from './orgmasterDatabase'
import * as persistence from './orgmasterPersistenceRepository'

const url='postgres://dev023_orgmaster:synthetic@127.0.0.1:57075/jenfu_local_dev023'
const environment=():NodeJS.ProcessEnv=>({NODE_ENV:'development',PORTAL_AI_ENVIRONMENT:'local',DEV023_LOCAL_GOOGLE_AUTH:'1',
 ORGMASTER_PUBLIC_BASE_URL:'http://localhost:12123',ORGMASTER_POSTGRES_URL:url,ORGMASTER_AI_LOCAL_DATABASE_URL:url,
 ORGMASTER_SESSION_HASH_PEPPER:'synthetic-session-pepper'.repeat(3),JENFU_FIREBASE_PROJECT_ID:'jenfu-platform-nonprod',
 JENFU_IDENTITY_ISSUER:'https://securetoken.google.com/jenfu-platform-nonprod',JENFU_IDENTITY_AUDIENCE:'jenfu-platform-nonprod',
 VITE_JENFU_FIREBASE_API_KEY:'synthetic-public-key',VITE_JENFU_FIREBASE_AUTH_DOMAIN:'jenfu-platform-nonprod.firebaseapp.com',
 VITE_JENFU_FIREBASE_PROJECT_ID:'jenfu-platform-nonprod',VITE_JENFU_FIREBASE_APP_ID:'synthetic-app',
 DEV058_FIREBASE_USER_ADC_PROJECT:'jenfu-platform-nonprod',JENFU_RUNTIME_ENVIRONMENT:'local_test',DEV021_LOCAL_GOOGLE_OAUTH_SOURCE:'gcloud-cli',
 DEV021_LOCAL_GOOGLE_GCLOUD_ACCOUNT:'developer@example.test',ORGMASTER_MANAGED_IDENTITY_ENABLED:'true',
 ORGMASTER_GOOGLE_DIRECTORY_CUSTOMER_ID:'customer',ORGMASTER_GOOGLE_DIRECTORY_DOMAIN:'example.test',
 ORGMASTER_GOOGLE_DIRECTORY_DELEGATED_SUBJECT:'directory@example.test',ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL:'directory@jenfu-platform-nonprod.iam.gserviceaccount.com',
 ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL:'platform@example.test',ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT:'platform-subject'})
const marker=()=>({database:'jenfu_local_dev023',host:'127.0.0.1',port:57075,marker:'jenfu.local-principal-bootstrap.v1:dev023'})
const fixture=()=>({database:{query:vi.fn(async()=>({rows:[marker()]}))},read:vi.fn(async(args:string[])=>args[1]==='list'?'developer@example.test':'synthetic-access-token-123456789')})
afterEach(async()=>{vi.restoreAllMocks();await closeOrgmasterDatabase()})

describe('DEV023 credential selection without identity mode',()=>{
 it('keeps ordinary formal configuration on the existing default credential path',()=>{
  const {database,read}=fixture();expect(createDev023GoogleReadProviders({database:database as never,read,environment:{NODE_ENV:'production'}})).toBeUndefined()
  expect(database.query).not.toHaveBeenCalled();expect(read).not.toHaveBeenCalled()
 })
 it.each([{NODE_ENV:'production'},{K_SERVICE:'formal'},{K_REVISION:'revision'},{CLOUD_RUN_JOB:'formal-job'},{CLOUD_RUN_EXECUTION:'formal-execution'},{FUNCTION_TARGET:'handler'},{FIREBASE_CONFIG:'{}'},
  {JENFU_LOCAL_HOST_MODE:'integrated'},{JENFU_LOCAL_HOST_MODE:'standalone'},{JENFU_LOCAL_SANDBOX_ENABLED:'1'},
  {ORGMASTER_DEV070_LOCAL_ADMINISTRATION_CONFIG:'owner-profile'},{PORTAL_AI_ENVIRONMENT:'production'},
  {DEV023_LOCAL_GOOGLE_AUTH:'0'},{ORGMASTER_PUBLIC_BASE_URL:'http://localhost:1010'},
  {JENFU_FIREBASE_PROJECT_ID:'jenfu-platform-prod'},{DEV058_FIREBASE_USER_ADC_PROJECT:'other'},
  {ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL:'directory@jenfu-platform-prod.iam.gserviceaccount.com'},
  {ORGMASTER_MANAGED_IDENTITY_ENABLED:'false'},{DEV021_LOCAL_GOOGLE_OAUTH_SOURCE:'adc'},
  {ORGMASTER_POSTGRES_URL:'postgres://runtime:synthetic@external.test:57075/jenfu_local_dev023'},
  {ORGMASTER_POSTGRES_URL:'postgres://runtime:synthetic@127.0.0.1:57075/jenfu_prod'}
 ])('rejects invalid explicit local selection before any credential access: %j',patch=>{
  const {database,read}=fixture();expect(()=>createDev023GoogleReadProviders({database:database as never,read,environment:{...environment(),...patch}})).toThrow('DEV074_GOOGLE_READ_CONFIG_INVALID')
  expect(database.query).not.toHaveBeenCalled();expect(read).not.toHaveBeenCalled()
 })
 it('checks own exact live marker before CLI and selects the pinned active account only',async()=>{
  const {database,read}=fixture(),order:string[]=[];database.query.mockImplementation(async()=>{order.push('marker');return{rows:[marker()]}})
  read.mockImplementation(async args=>{order.push(args[1]);return args[1]==='list'?'developer@example.test':'synthetic-access-token-123456789'})
  const providers=createDev023GoogleReadProviders({database:database as never,read,environment:environment()})!
  expect(await providers.firebaseCredential.getAccessToken()).toEqual({access_token:'synthetic-access-token-123456789',expires_in:0})
  const client=await providers.sourceAuth.getClient();expect((await client.getAccessToken()).token).toBe('synthetic-access-token-123456789')
  expect(order).toEqual(['marker','list','print-access-token','marker','list','print-access-token'])
  expect(read.mock.calls[1][0]).toContain('--project=jenfu-platform-nonprod')
  expect(database.query).toHaveBeenCalledTimes(2)
 })
 it('uses the active native transaction client without reacquiring the fallback pool',async()=>{
  const {database,read}=fixture(),active={query:vi.fn(async()=>({rows:[marker()]}))}
  database.query.mockRejectedValue(new Error('POOL_REENTRY_NOT_ALLOWED'))
  const select=vi.spyOn(persistence,'persistenceTransactionDatabaseOr').mockReturnValue(active as never)
  const providers=createDev023GoogleReadProviders({database:database as never,read,environment:environment()})!
  await expect(providers.firebaseCredential.getAccessToken()).resolves.toMatchObject({expires_in:0})
  expect(select).toHaveBeenCalledWith(database);expect(active.query).toHaveBeenCalledTimes(1);expect(database.query).not.toHaveBeenCalled()
 })
 it.each([{marker:'wrong'},{database:'jenfu_prod'},{host:'10.0.0.1'},{port:5432}])('rejects a different live database before reading credentials: %j',async patch=>{
  const {database,read}=fixture();database.query.mockResolvedValue({rows:[{...marker(),...patch}]})
  const providers=createDev023GoogleReadProviders({database:database as never,read,environment:environment()})!
  await expect(providers.firebaseCredential.getAccessToken()).rejects.toThrow('DEV074_GOOGLE_READ_UNAVAILABLE');expect(read).not.toHaveBeenCalled()
 })
 it.each(['other@example.test','developer@example.test\nother@example.test'])('rejects wrong or ambiguous active account without obtaining a token',async active=>{
  const {database,read}=fixture();read.mockResolvedValue(active)
  await expect(createDev023GoogleReadProviders({database:database as never,read,environment:environment()})!.firebaseCredential.getAccessToken()).rejects.toThrow('DEV074_GOOGLE_READ_UNAVAILABLE')
  expect(read).toHaveBeenCalledTimes(1)
 })
 it('does not expose child output or silently fall back to ADC',async()=>{
  const {database,read}=fixture();read.mockRejectedValue(new Error('private-credential-in-stderr'))
  const error=await createDev023GoogleReadProviders({database:database as never,read,environment:environment()})!.firebaseCredential.getAccessToken().catch(error=>error)
  expect(String(error)).toBe('Error: DEV074_GOOGLE_READ_UNAVAILABLE');expect(JSON.stringify(error)).not.toContain('private')
 })
 it('composes normal managed-login/enrollment without activating SQL owner or integrated hooks',()=>{
  const runtime=createOrgmasterAuthRuntime(environment())
  expect(runtime.configResult.configured).toBe(true);expect(runtime.managedLoginEnabled).toBe(true)
  expect(runtime.managedLoginOwner).toBeDefined();expect(runtime.administrationEnrollment).toBeDefined();expect(runtime.managedLoginCallerVerifier).toBeDefined()
  expect(runtime.administrationLocalGuard).toBeUndefined();expect(runtime.pdmRevocationClient).toBeUndefined();expect(runtime.financialCatalogInitializationOwnerReader).toBeUndefined()
 })
})
