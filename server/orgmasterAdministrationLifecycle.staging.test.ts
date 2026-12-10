import {beforeEach,describe,expect,it,vi} from 'vitest'
import {createOrgmasterDatabase} from './orgmasterDatabase'
import {stagingAdministrationLifecycle} from './orgmasterAdministrationLifecycle'

const mocks=vi.hoisted(()=>({query:vi.fn()}))
vi.mock('./orgmasterDatabase',async importOriginal=>({
 ...await importOriginal<typeof import('./orgmasterDatabase')>(),
 createOrgmasterDatabase:vi.fn(()=>({query:mocks.query,end:vi.fn()})),
}))
const environment={
 ORGMASTER_DEPLOYMENT_ENV:'staging',ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED:'true',
 GOOGLE_CLOUD_PROJECT:'jenfu-platform-nonprod',GOOGLE_CLOUD_REGION:'asia-east1',
 ORGMASTER_CLOUD_SQL_INSTANCE:'jenfu-platform-nonprod-pg',
 ORGMASTER_CLOUD_SQL_CONNECTION_NAME:'jenfu-platform-nonprod:asia-east1:jenfu-platform-nonprod-pg',
 ORGMASTER_POSTGRES_DATABASE:'jenfu_stg',
 ORGMASTER_POSTGRES_IAM_LOGIN:'dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam',
 ORGMASTER_PUBLIC_BASE_URL:'https://orgmaster-stg-1055054506544.asia-east1.run.app',
 ORGMASTER_JENFU_SSO_BROKER_ORIGIN:'https://jenfu-platform-stg-1055054506544.asia-east1.run.app',
 ORGMASTER_PERSISTENCE_MODE:'cloud-sql',
 ORGMASTER_POSTGRES_URL:'postgresql://dev010-stg-orgmaster-runtime%40jenfu-platform-nonprod.iam@127.0.0.1:5432/jenfu_stg?sslmode=disable',
}

describe('staging administration lifecycle composition',()=>{
 beforeEach(()=>vi.clearAllMocks())
 it('does not create a dispatcher outside staging or before the explicit lifecycle switch',()=>{
  for(const change of [{ORGMASTER_DEPLOYMENT_ENV:'production'},{ORGMASTER_DEPLOYMENT_ENV:'development'},
   {ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED:'false'},{ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED:undefined}]){
   expect(stagingAdministrationLifecycle({...environment,...change})).toBeUndefined()
  }
  expect(createOrgmasterDatabase).not.toHaveBeenCalled()
 })
 it('rejects a foreign target or local relay before obtaining the application database',()=>{
  for(const change of [{GOOGLE_CLOUD_PROJECT:'jenfu-platform-prod'},{ORGMASTER_POSTGRES_DATABASE:'jenfu_prod'},
   {ORGMASTER_JENFU_SSO_BROKER_ORIGIN:'https://example.invalid'},{JENFU_LOCAL_HOST_MODE:'integrated'},
   {ORGMASTER_POSTGRES_IAM_LOGIN:'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'}]){
   expect(()=>stagingAdministrationLifecycle({...environment,...change})).toThrow('WRONG_STAGING_LIFECYCLE_TARGET')
  }
  expect(createOrgmasterDatabase).not.toHaveBeenCalled()
 })
 it('uses the application pool and native administration claims without creating a human identity or grant',async()=>{
  mocks.query.mockResolvedValueOnce({rows:[{executor:'principal-workload:orgmaster-managed-identity-lifecycle'}]})
   .mockResolvedValueOnce({rows:[]})
  const dispatcher=stagingAdministrationLifecycle(environment)!
  try{
   await expect(dispatcher.runOnce()).resolves.toEqual({completed:0,pending:false})
   expect(createOrgmasterDatabase).toHaveBeenCalledExactlyOnceWith(environment.ORGMASTER_POSTGRES_URL,environment)
   expect(mocks.query.mock.calls[0][0]).toContain('assert_lifecycle_executor_v2')
   expect(mocks.query.mock.calls[1][0]).toContain('claim_administration_lifecycle_v1')
   expect(mocks.query.mock.calls[1][1][0]).toBe('principal-workload:orgmaster-managed-identity-lifecycle')
   expect(mocks.query).toHaveBeenCalledTimes(2)
  }finally{dispatcher.close()}
 })
})
