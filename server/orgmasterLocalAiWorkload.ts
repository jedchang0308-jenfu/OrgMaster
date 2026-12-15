/** Existing DEV023 local trust is never a production workload substitute. */
export function localAiWorkloadOrigin(environment:NodeJS.ProcessEnv=process.env) {
  if(environment.PORTAL_AI_ENVIRONMENT!=='local'||environment.ORGMASTER_AI_ENABLED!=='1')return undefined
  const value=environment.ORGMASTER_AI_PLATFORM_ORIGIN,url=new URL(value??'http://invalid')
  if(environment.NODE_ENV!=='development'||environment.K_SERVICE||environment.K_REVISION||!environment.JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY||
    url.origin!==value||url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password)throw Error('ORGMASTER_AI_LOCAL_REVOCATION_DISABLED')
  return value
}
