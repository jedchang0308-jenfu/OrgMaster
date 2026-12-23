const exceptions = new Set(['ADMINISTRATION_CONFLICT','ADMINISTRATION_COMMAND_CONFLICT','ADMINISTRATION_COMMAND_REQUIRED','PERSISTENCE_REVISION_CONFLICT','PERSISTENCE_ARTIFACT_NOT_FOUND','PERSISTENCE_WRITE_FAILED','IDENTITY_CONTEXT_REQUIRED','IDENTITY_AUTHORITY_UNAVAILABLE','PDM_PUBLICATION_WRITER_REQUIRED','FMS_PUBLICATION_WRITER_REQUIRED','PDM_PUBLICATION_REQUIRED','PDM_SESSION_PUBLICATION_REQUIRED','PDM_PUBLICATION_CONFLICT'])
const routines = new Set(['guard_administration_artifact_v1','write_active_persistence_artifacts_with_identity_fence_v3','write_active_persistence_artifacts_v1','capture_erp_publication_v1','fence_erp_publication_v1','reconcile_pdm_session_publication_v1','guard_pdm_session_publication_v1'])

/** Bounded staging-only diagnostic: no SQL, payload, stack or error message. */
export function warnStagingArtifactWriteFailure(error:unknown,environment:NodeJS.ProcessEnv=process.env){
 if(environment.ORGMASTER_DEPLOYMENT_ENV!=='staging')return
 try{
  const failure=error&&typeof error==='object'?error as {code?:unknown;message?:unknown;where?:unknown}:{}
  const sqlState=typeof failure.code==='string'&&/^[0-9A-Z]{5}$/.test(failure.code)?failure.code:'UNCLASSIFIED'
  const exceptionCode=typeof failure.message==='string'&&exceptions.has(failure.message)?failure.message:'UNCLASSIFIED'
  const frames=typeof failure.where==='string'?[...failure.where.matchAll(/function (?:orgmaster_core\.)?([a-z0-9_]+)\(/g)]:[]
  console.warn(JSON.stringify({event:'orgmaster_staging_artifact_write_failed',stage:'identity_fenced_artifact_write',sqlState,exceptionCode,routines:[...new Set(frames.map(match=>match[1]).filter(name=>routines.has(name)))].slice(0,8)}))
 }catch{/* Logging must preserve the original failure. */}
}
