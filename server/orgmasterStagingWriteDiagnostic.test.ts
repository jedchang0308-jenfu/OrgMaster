import {expect,it,vi} from 'vitest'
import {warnStagingArtifactWriteFailure} from './orgmasterStagingWriteDiagnostic'
it('logs only closed staging classifications and excludes arbitrary exception data',()=>{
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{})
 try{
  warnStagingArtifactWriteFailure({code:'P0001',message:'ADMINISTRATION_CONFLICT',where:'PL/pgSQL function orgmaster_core.guard_administration_artifact_v1() line 22 at RAISE\nSQL statement PRIVATE',query:'PRIVATE'},{ORGMASTER_DEPLOYMENT_ENV:'staging'})
  expect(JSON.parse(warn.mock.calls[0][0])).toMatchObject({sqlState:'P0001',exceptionCode:'ADMINISTRATION_CONFLICT',routines:['guard_administration_artifact_v1']})
  warnStagingArtifactWriteFailure({code:'PRIVATE',message:'PRIVATE',where:'function private_function()'},{ORGMASTER_DEPLOYMENT_ENV:'staging'})
  expect(JSON.stringify(warn.mock.calls)).not.toContain('PRIVATE')
 }finally{warn.mockRestore()}
})
it('does not log in production and cannot replace the original failure',()=>{
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{throw new Error('logger failed')})
 try{warnStagingArtifactWriteFailure(new Error('private'),{ORGMASTER_DEPLOYMENT_ENV:'production'});expect(warn).not.toHaveBeenCalled();expect(()=>warnStagingArtifactWriteFailure(new Error('private'),{ORGMASTER_DEPLOYMENT_ENV:'staging'})).not.toThrow()}
 finally{warn.mockRestore()}
})
