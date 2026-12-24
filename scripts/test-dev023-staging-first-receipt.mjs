import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { createServer } from 'vite'

const root=resolve(process.env.DEV070_FMS_FIXTURE_ROOT??'../022-fms').replaceAll('\\','/')
const loader=await createServer({root:process.cwd(),configFile:false,appType:'custom',logLevel:'silent',
  resolve:{alias:{'@':root}},server:{middlewareMode:true,watch:null},optimizeDeps:{noDiscovery:true}})
try {
  const {verifyStagingCatalogReceipt}=await loader.ssrLoadModule('/server/stagingFinancialCatalogOwner.ts')
  const {publicationSnapshotHash}=await loader.ssrLoadModule('/src/governance/commands.ts')
  const {baselineCatalog}=await loader.ssrLoadModule('/@fs/'+root+'/lib/configuration/fms-adapter.ts')
  const {makeRelease,hashRoles}=await loader.ssrLoadModule('/@fs/'+root+'/lib/configuration/catalog.ts')
  const document=JSON.parse((await baselineCatalog('financial-management-system')).artifactUtf8)
  document.catalogVersion=document.applicationId+'.catalog.fms-catalog-'+'b'.repeat(64)
  const actor={...document.publishedBy,issuer:'fixture',subject:'fixture',bootstrap:false}
  const operationId='10000000-0000-4000-8000-000000000070'
  const receipt=async()=>{
    const release=await makeRelease(document,'fms-catalog-'+'c'.repeat(64),0)
    const body={operationId,publishReceiptId:'d'.repeat(64),release}
    return {...body,receiptBodySha256:publicationSnapshotHash(body)}
  }
  const baseline=await receipt()
  assert.equal(verifyStagingCatalogReceipt(baseline,operationId,actor).catalog.roles.length,6)
  assert.throws(()=>verifyStagingCatalogReceipt(baseline,operationId,{...actor,principalId:'other'}))
  assert.throws(()=>verifyStagingCatalogReceipt(baseline,operationId,{...actor,employeeId:'other'}))
  assert.throws(()=>verifyStagingCatalogReceipt({...baseline,publishReceiptId:'e'.repeat(64)},operationId,actor))
  document.roles[0].displayName+=' changed'
  document.roles=await hashRoles(document.roles)
  const changed=await receipt()
  assert.throws(()=>verifyStagingCatalogReceipt(changed,operationId,actor))
  console.log('STAGING_FIRST_FMS_NATIVE_RECEIPT_PASS')
} finally {await loader.close()}
