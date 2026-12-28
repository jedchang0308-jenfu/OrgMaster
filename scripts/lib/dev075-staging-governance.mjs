import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const root=new URL('../../db/migrations/',import.meta.url)
const read=path=>readFileSync(new URL(path+'.sql',root),'utf8').replaceAll('\r\n','\n')
function section(source,first,last) {
  const start=source.indexOf(first),end=source.indexOf(last,start+first.length)
  if(start<0||end<0||source.lastIndexOf(first)!==start) throw Error('Governance migration drift: '+first)
  return source.slice(start,end+last.length)
}

// Keep the source DDL in the owner migrations. Never replay unrelated
// directory, ERP, finance, visibility or assignment policy changes in STG.
export function stagingGovernance() {
  const name='019_dev075_staging_current_governance'
  const guard=read('staging/'+name)
  const inputs=read('115_dev057_current_governance_inputs')
  const compact=read('117_dev057_current_governance_read')
  const login=read('121_dev057_login_publication_inputs')
  const ddl=[
    section(inputs,'LOCK TABLE orgmaster_core.persistence_authority','$full$;'),
    section(compact,'ALTER TABLE orgmaster_core.current_governance_input_v1','GRANT EXECUTE ON FUNCTION orgmaster_core.read_current_governance_document_v1() TO jenfu_orgmaster_runtime;'),
    section(login,'DO $metadata$','REVOKE ALL ON FUNCTION orgmaster_core.login_publication_v1() FROM PUBLIC;'),
    section(inputs,'CREATE OR REPLACE FUNCTION orgmaster_core.evaluate_pdm_accounts_v1','$function$;')
  ].join('\n')
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_GOVERNANCE_REQUIRES_OWNER_BUNDLE'; END $$;"
  if(guard.split(marker).length!==2)throw Error('Invalid STG governance guard')
  const sql=guard.replace(marker,()=>ddl)
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-governance-019'}
}

// Called by the existing scoped STG job. Compare multisets inside PostgreSQL.
// The job receives only digests and reports no identity, document or grant.
export async function applyStagingGovernance(client,bundle,revision,action='rehearse') {
  const {sql,checksum,name,version}=bundle
  if(!['apply','rehearse'].includes(action)||!/^[0-9a-f]{40}$/.test(revision)
    ||(await import('node:crypto')).createHash('sha256').update(sql).digest('hex')!==checksum)throw Error('INPUT')
  const fingerprint=async()=> (await client.query(`
    SELECT encode(sha256(convert_to(jsonb_build_array(
      orgmaster_core.read_administration_publication_v1(),
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY to_jsonb(a)) FROM orgmaster_contract.v_active_principal_accounts_v1 a),
      (SELECT jsonb_agg(to_jsonb(g) ORDER BY to_jsonb(g)) FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6() g)
    )::text,'UTF8')),'hex') AS value`)).rows[0].value
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE')
  try {
    const cut=sql.indexOf('-- Ledger extension')
    if(cut<0)throw Error('LEDGER')
    await client.query(sql.slice(0,cut))
    const before=await fingerprint()
    await client.query(sql.slice(cut))
    if(!before||before!==await fingerprint())throw Error('AUTHORITY_DRIFT')
    const result=await client.query(`SELECT document IS NOT NULL AND revision ~ '^[0-9a-f]{64}$' AS compact
      FROM orgmaster_core.read_current_governance_document_v1()`)
    if(result.rowCount!==1||!result.rows[0].compact)throw Error('MISSING_PROJECTION')
    await client.query('INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision) VALUES($1,$2,$3,$4)',[version,name,checksum,revision])
    await client.query(action==='apply'?'COMMIT':'ROLLBACK')
    return {action,compact:true,sameAuthority:true}
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{})
    throw error
  }
}
