import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import pg from 'pg'
import {executeMigration} from './lib/dev060-local-native-bootstrap-owner.mjs'
import {validateLocalLedger} from './lib/dev070-local-administration-owner.mjs'
import {sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'

// A nonce copy of the explicitly owned DEV021 cluster only; never a daily or
// production resolver. The original 84 ledger rows are read, never rewritten.
const index=process.argv.indexOf('--config'),filename=process.argv[index+1]
assert(index>=0&&path.isAbsolute(filename??''),'EXACT_TASK_CONFIG_REQUIRED')
const config=JSON.parse(fs.readFileSync(filename)),url=new URL(config.migratorUrl)
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'53461');assert.equal(url.pathname,'/jenfu_local_shared_daily')
const ownedRoot='C:/Users/user/.codex/worktrees/eab6/OrgMaster/.codex-tmp/dev021-pg'
const nonce=randomUUID().replaceAll('-',''),database='jenfu_local_dev021_transition_'+nonce.slice(0,12)
const output=path.resolve('output/dev060-local-host/ledger84-to85-'+nonce+'.json')
const dump=path.resolve('.codex-tmp/ledger84-to85-'+nonce+'.dump')
fs.mkdirSync(path.dirname(dump),{recursive:true});fs.mkdirSync(path.dirname(output),{recursive:true})
const connection={host:url.hostname,port:Number(url.port),user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),ssl:false}
const control=new pg.Client({...connection,database:'postgres'});let copy,created=false
const report={scope:'task53461 nonce database copy; no original writes; source/test only',at:new Date().toISOString(),database,cases:[]}
const ledger=async db=>(await db.query('SELECT version,name,btrim(checksum_sha256) checksum_sha256,source_revision,applied_at FROM orgmaster_core.schema_migrations ORDER BY version')).rows
const business=async db=>(await db.query('SELECT artifact_key,canonical_sha256,payload FROM orgmaster_core.persistence_artifacts ORDER BY batch_id,artifact_key')).rows
try{
 await control.connect();assert.equal(path.resolve((await control.query('SHOW data_directory')).rows[0].data_directory).toLowerCase(),path.resolve(ownedRoot).toLowerCase())
 const pending=(await control.query('SELECT 1 FROM pg_database WHERE datname=$1',[database])).rows;assert.equal(pending.length,0)
 const env={...process.env,PGPASSWORD:connection.password}
 execFileSync('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['--host',connection.host,'--port','53461','--username',connection.user,'--dbname','jenfu_local_shared_daily','--format=custom','--file',dump],{env,stdio:'pipe'})
 await control.query('CREATE DATABASE "'+database+'"');created=true
 execFileSync('C:/Program Files/PostgreSQL/18/bin/pg_restore.exe',['--host',connection.host,'--port','53461','--username',connection.user,'--dbname',database,'--exit-on-error',dump],{env,stdio:'pipe'})
 copy=new pg.Client({...connection,database});await copy.connect()
 const entries=JSON.parse(fs.readFileSync('config/release/dev040-orgmaster-independent-production-v3.json')).migrations.entries
 const before=await ledger(copy),originalBusiness=await business(copy);assert.equal(before.length,84)
 const plan=validateLocalLedger(entries,before,database);assert.deepEqual(plan.pending.map(e=>e.version),['dev057-orgmaster-082'])
 report.cases.push('exact candidate84 recognized; only main employee-link ID missing')
 const meta=plan.pending[0],bytes=fs.readFileSync(meta.path),sql=unwrapMigrationTransaction(bytes);assert.equal(sourceSha256(bytes),meta.sourceSha256);assert.equal(sourceSha256(sql),meta.appliedSha256)
 const entry={...meta,owner:'orgmaster',name:path.basename(meta.path,'.sql').slice(4),sql:sql.toString()},revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
 report.migration={version:entry.version,sourceSha256:entry.sourceSha256,appliedSha256:entry.appliedSha256,sourceRevision:revision}
 report.applied=await executeMigration(copy,entry,revision);assert.equal(report.applied.reused,false)
 const after=await ledger(copy);assert.equal(after.length,85);assert.deepEqual(after.filter(e=>e.version!==entry.version),before);assert.deepEqual(await business(copy),originalBusiness)
 report.cases.push('normal owner runner applies missing ID after existing087; all84 historical rows and business artifacts byte-identical')
 report.replay=await executeMigration(copy,entry,revision);assert.equal(report.replay.reused,true);assert.deepEqual(await ledger(copy),after)
 assert.deepEqual(validateLocalLedger(entries,after,database).pending,[])
 report.cases.push('normal replay reused without ledger writes; final85 validated')
 report.result='PASS';report.beforeCount=before.length;report.afterCount=after.length
}catch(error){report.result='FAIL';report.errorCode=error.databaseCode??error.code??error.name;report.message=String(error.message).slice(0,180);process.exitCode=1}
finally{
 await copy?.end();if(created){assert(/^jenfu_local_dev021_transition_[a-f0-9]{12}$/.test(database));await control.query('DROP DATABASE "'+database+'"');report.databaseRemoved=true}
 await control.end();if(fs.existsSync(dump)){fs.unlinkSync(dump);report.privateDumpRemoved=true}
 fs.writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify({...report,output}))
}
