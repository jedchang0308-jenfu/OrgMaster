import { GoogleAuth } from 'google-auth-library'
const portal = 'https://jenfu-platform-prod-9536592944.asia-east1.run.app'
const auth = new GoogleAuth()
export async function agentStatus(principalId:string, employeeId:string|null) {
  if (!principalId || !(employeeId && process.env.PORTAL_AI_ENVIRONMENT === 'production' && process.env.ORGMASTER_AI_ENABLED === '1' && process.env.ORGMASTER_AI_PLATFORM_ORIGIN === portal)) throw Error('agent_unavailable')
  const token = await (await auth.getIdTokenClient(portal)).idTokenProvider.fetchIdToken(portal)
  const response = await fetch(portal+'/api/ai/v1/site-status', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(6000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({appKey:'orgmaster',principalId,employeeId})
  })
  if (!response.ok) throw Error('agent_unavailable')
  const data = await response.json() as {status?:unknown}
  if (data.status !== 'ready' && data.status !== 'recent' && data.status !== 'empty') throw Error('agent_unavailable')
  return {status:data.status}
}
