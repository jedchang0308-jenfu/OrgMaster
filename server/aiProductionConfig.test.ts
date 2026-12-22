import {describe,it,expect} from 'vitest'
import production from '../config/ai-app/production-v1.json'
import {assertAiDeploymentConfiguration} from './aiProductionConfig'

describe('AI deployment workload boundary',()=>{
  it('accepts the exact production origin, audience and existing Platform workload',()=>{
    expect(()=>assertAiDeploymentConfiguration({...production,NODE_ENV:'production',K_SERVICE:'orgmaster-prod'})).not.toThrow()
  })
  it.each(Object.keys(production))('rejects drift in %s',key=>{
    expect(()=>assertAiDeploymentConfiguration({...production,[key]:'different'})).toThrow('ORGMASTER_AI_PRODUCTION_CONFIGURATION_INVALID')
  })
  it.each(['ORGMASTER_AI_LOCAL_DATABASE_URL','JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY','JENFU_AI_LOCAL_WORKLOAD_PUBLIC_KEYS_JSON'])('rejects local credential/target %s in production',key=>{
    expect(()=>assertAiDeploymentConfiguration({...production,[key]:'local'})).toThrow()
  })
  it('permits local development only outside a managed service',()=>{
    expect(()=>assertAiDeploymentConfiguration({PORTAL_AI_ENVIRONMENT:'local',NODE_ENV:'development'})).not.toThrow()
    for(const env of [{NODE_ENV:'production'},{NODE_ENV:'development',K_SERVICE:'service'},{NODE_ENV:'development',K_REVISION:'revision'}])
      expect(()=>assertAiDeploymentConfiguration({PORTAL_AI_ENVIRONMENT:'local',...env})).toThrow('ORGMASTER_AI_LOCAL_DISABLED')
  })
})

import staging from '../config/ai-app/staging-v1.json'
it('accepts the paired staging service',()=>{
  expect(()=>assertAiDeploymentConfiguration({...staging} as NodeJS.ProcessEnv)).not.toThrow()
})
it.each([...Object.keys(staging),'ORGMASTER_AI_LOCAL_DATABASE_URL','JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY','JENFU_AI_LOCAL_WORKLOAD_PUBLIC_KEYS_JSON'])('rejects staging drift in %s',key=>{
  expect(()=>assertAiDeploymentConfiguration({...staging,[key]:'different'} as NodeJS.ProcessEnv)).toThrow()
})
