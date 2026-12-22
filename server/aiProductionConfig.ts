import staging from '../config/ai-app/staging-v1.json'
import production from '../config/ai-app/production-v1.json'

/** Production uses the existing workload identity; local signing is never an alternative. */
export function assertAiDeploymentConfiguration(environment:NodeJS.ProcessEnv):void {
  if(environment.K_SERVICE==='orgmaster-stg'||environment.PORTAL_AI_ENVIRONMENT==='staging'||environment.ORGMASTER_DEPLOYMENT_ENV==='staging'){
    if(Object.entries(staging).some(([key,value])=>environment[key]!==value)
      ||environment.ORGMASTER_AI_LOCAL_DATABASE_URL||environment.JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY
      ||environment.JENFU_AI_LOCAL_WORKLOAD_PUBLIC_KEYS_JSON)throw Error('ORGMASTER_AI_STAGING_CONFIGURATION_INVALID')
    return
  }
  if(environment.PORTAL_AI_ENVIRONMENT==='local') {
    if(environment.NODE_ENV!=='development'||environment.K_SERVICE||environment.K_REVISION)throw Error('ORGMASTER_AI_LOCAL_DISABLED')
    return
  }
  if(Object.entries(production).some(([key,value])=>environment[key]!==value)
    || environment.ORGMASTER_AI_LOCAL_DATABASE_URL
    || environment.JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY
    || environment.JENFU_AI_LOCAL_WORKLOAD_PUBLIC_KEYS_JSON)throw Error('ORGMASTER_AI_PRODUCTION_CONFIGURATION_INVALID')
}
