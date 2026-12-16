import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {GoogleAuth,OAuth2Client} from 'google-auth-library'
import type {Credential} from 'firebase-admin/app'
import type {OrgmasterDatabase} from './orgmasterDatabase'
import {readGoogleDirectoryRuntimeConfig} from './orgmasterManagedDirectoryPort'
import {persistenceTransactionDatabaseOr} from './orgmasterPersistenceRepository'

// Reuse the proven Platform DEV023 gcloud reader algorithm (source SHA256
// 2dea0b12145c69fe769d922ee09e250b64e68c462f0bc767977bcf92c15dbdab),
// bound here to OrgMaster's own origin/database. No identity or SQL owner hook.
const execute=promisify(execFile),PROJECT='jenfu-platform-nonprod'
type CliReader=(args:string[])=>Promise<string>
const unavailable=()=>new Error('DEV074_GOOGLE_READ_UNAVAILABLE')
async function installedGcloud(args:string[]){
 const sdk=path.join(process.env.LOCALAPPDATA??'','Google','Cloud SDK','google-cloud-sdk')
 const executable=process.platform==='win32'?path.join(sdk,'platform','bundledpython','python.exe'):'gcloud'
 const argv=process.platform==='win32'?[path.join(sdk,'lib','gcloud.py'),...args]:args
 const result=await execute(executable,argv,{windowsHide:true,timeout:15000,maxBuffer:64*1024,env:{...process.env,CLOUDSDK_CORE_DISABLE_PROMPTS:'1'}})
 return result.stdout.trim()
}
export function createDev023GoogleReadProviders(input:{database:Pick<OrgmasterDatabase,'query'>;environment:NodeJS.ProcessEnv;read?:CliReader}){
 const e=input.environment
 if(e.DEV023_LOCAL_GOOGLE_AUTH===undefined)return undefined
 const account=e.DEV021_LOCAL_GOOGLE_GCLOUD_ACCOUNT??'',directory=readGoogleDirectoryRuntimeConfig(e)
 let target:URL
 try{target=new URL(e.ORGMASTER_POSTGRES_URL??'')}catch{throw new Error('DEV074_GOOGLE_READ_CONFIG_INVALID')}
 if(e.DEV023_LOCAL_GOOGLE_AUTH!=='1'||e.NODE_ENV!=='development'||e.K_SERVICE||e.K_REVISION||e.CLOUD_RUN_JOB||e.CLOUD_RUN_EXECUTION||e.FUNCTION_TARGET||e.FIREBASE_CONFIG
  ||e.JENFU_LOCAL_HOST_MODE||e.JENFU_LOCAL_SANDBOX_ENABLED==='1'||e.ORGMASTER_DEV070_LOCAL_ADMINISTRATION_CONFIG
  ||e.PORTAL_AI_ENVIRONMENT!=='local'||e.ORGMASTER_PUBLIC_BASE_URL!=='http://localhost:12123'
  ||e.ORGMASTER_AI_LOCAL_DATABASE_URL!==e.ORGMASTER_POSTGRES_URL||e.JENFU_FIREBASE_PROJECT_ID!==PROJECT
  ||e.JENFU_IDENTITY_ISSUER!==`https://securetoken.google.com/${PROJECT}`||e.JENFU_IDENTITY_AUDIENCE!==PROJECT
  ||e.DEV058_FIREBASE_USER_ADC_PROJECT!==PROJECT||e.JENFU_RUNTIME_ENVIRONMENT!=='local_test'
  ||e.DEV021_LOCAL_GOOGLE_OAUTH_SOURCE!=='gcloud-cli'||!directory.enabled||!directory.serviceAccountEmail.endsWith(`@${PROJECT}.iam.gserviceaccount.com`)
  ||!['postgres:','postgresql:'].includes(target.protocol)||target.hostname!=='127.0.0.1'||target.pathname!=='/jenfu_local_dev023'
  ||!target.username||!target.password||!target.port||target.search||target.hash
  ||!/^[a-z0-9][a-z0-9._+-]{0,99}@[a-z0-9.-]+\.[a-z]{2,}$/u.test(account))throw new Error('DEV074_GOOGLE_READ_CONFIG_INVALID')
 const read=input.read??installedGcloud
 const accessToken=async()=>{
  try{
   const result=await persistenceTransactionDatabaseOr(input.database).query(`SELECT current_database() AS database,host(inet_server_addr()) AS host,inet_server_port() AS port,
    (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()) AS marker`)
   const row=result.rows[0]
   if(result.rows.length!==1||row.database!=='jenfu_local_dev023'||row.host!=='127.0.0.1'||row.port!==Number(target.port)||row.marker!=='jenfu.local-principal-bootstrap.v1:dev023')throw unavailable()
   const active=(await read(['auth','list','--filter=status:ACTIVE','--format=value(account)','--quiet'])).trim()
   if(active!==account)throw unavailable()
   const token=(await read(['auth','print-access-token',`--account=${account}`,`--project=${PROJECT}`,'--quiet'])).trim()
   if(!/^[A-Za-z0-9._~+\/-]{20,4096}$/u.test(token))throw unavailable()
   return token
  }catch{throw unavailable()} // Child errors may contain private stdout/stderr.
 }
 const sourceAuth=Object.assign(new GoogleAuth({projectId:PROJECT}),{async getClient(){
  const client=new OAuth2Client();client.setCredentials({access_token:await accessToken()});return client
 }})
 // CLI access tokens have no expiry metadata. Zero is a non-cache hint to the
 // Admin SDK, not a claim of 300 seconds of remaining provider validity. JWT
 // verification uses public certificates; account/email reads may use this.
 const firebaseCredential:Credential={async getAccessToken(){return {access_token:await accessToken(),expires_in:0}}}
 const settings:Record<string,string>={customerId:directory.customerId,domain:directory.domain,delegatedSubject:directory.delegatedSubject,serviceAccountEmail:directory.serviceAccountEmail}
 return {sourceAuth,firebaseCredential,firebaseAppName:'dev074-google-read-'+createHash('sha256').update(JSON.stringify({account,origin:e.ORGMASTER_PUBLIC_BASE_URL,directory:settings})).digest('hex').slice(0,16),directory:settings}
}
