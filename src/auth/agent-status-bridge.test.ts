import { afterEach, expect, it, vi } from 'vitest'
import { watchAgentStatus } from './platformLogout'

const portal = 'https://jenfu-platform-prod-9536592944.asia-east1.run.app'
const appKey = 'orgmaster'
const cleanups: Array<() => void> = []
afterEach(() => {
  for (const stop of cleanups.splice(0)) stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(portal = 'https://jenfu-platform-prod-9536592944.asia-east1.run.app', origin='https://orgmaster-prod-9536592944.asia-east1.run.app') {
  vi.useFakeTimers()
  const postMessage = vi.fn()
  const source = { postMessage }
  const frame = { src: portal + '/ai-connections/pet?app=' + appKey, contentWindow:source, isConnected:true }
  const host = Object.assign(new EventTarget(), {
    location:{origin}, setTimeout, clearTimeout,
  })
  const page = Object.assign(new EventTarget(), { hidden:false, querySelectorAll:()=>[frame] })
  const network = { onLine:true }
  const fetch = vi.fn().mockImplementation(async()=>Response.json({status:'ready'}))
  vi.stubGlobal('window',host)
  vi.stubGlobal('document',page)
  vi.stubGlobal('navigator',network)
  vi.stubGlobal('fetch',fetch)
  function ask(origin=portal, sender=source, nonce:string=crypto.randomUUID(), key=appKey) {
    host.dispatchEvent(Object.assign(new Event('message'), {
      origin,source:sender,data:{type:'jenfu.agent.request.v1',appKey:key,nonce},
    }))
    return nonce
  }
  const stop=watchAgentStatus()
  cleanups.push(stop)
  return {host,page,network,frame,fetch,ask,postMessage,stop}
}

it('only reads the native status for a paired visible online frame with a valid nonce',async()=>{
  const {host,page,network,frame,fetch,ask,postMessage}=setup()
  ask('https://other.invalid')
  ask(portal,{postMessage:vi.fn()})
  ask(portal,undefined,'-'.repeat(36))
  ask(portal,undefined,undefined,'other')
  page.hidden=true
  ask()
  page.hidden=false
  network.onLine=false
  ask()
  network.onLine=true
  expect(fetch).not.toHaveBeenCalled()
  for(const status of ['empty','recent','ready','error']){
    fetch.mockResolvedValueOnce(status==='error'?Response.json({status:'ready'},{status:503}):Response.json({status}))
    const nonce=ask()
    await vi.advanceTimersByTimeAsync(0)
    expect(postMessage).toHaveBeenLastCalledWith({type:'jenfu.agent.status.v1',appKey,nonce,status},portal)
  }
  expect(fetch).toHaveBeenCalledWith('/api/auth/me',expect.objectContaining({cache:'no-store',headers:{'x-jenfu-agent-status':'v1'}}))
  ask()
  frame.src+='&other'
  await vi.advanceTimersByTimeAsync(0)
  expect(postMessage).toHaveBeenCalledTimes(4)
  host.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(360000)
  expect(fetch).toHaveBeenCalledTimes(5)
})

it.each(['visibilitychange','offline','pagehide','timeout'])('drains %s and discards late results while the next request is pending',async(reason)=>{
  const {host,page,network,fetch,ask,postMessage,stop}=setup()
  let resolveOld!:(response:Response)=>void
  let resolveNew!:(response:Response)=>void
  fetch.mockImplementationOnce(()=>new Promise(resolve=>{resolveOld=resolve}))
    .mockImplementationOnce(()=>new Promise(resolve=>{resolveNew=resolve}))
  const first=ask()
  ask()
  expect(fetch).toHaveBeenCalledTimes(1)
  if(reason==='timeout') await vi.advanceTimersByTimeAsync(9000)
  else if(reason==='visibilitychange') {
    page.hidden=true
    page.dispatchEvent(new Event(reason))
    page.hidden=false
  } else {
    if(reason==='offline') network.onLine=false
    host.dispatchEvent(new Event(reason))
    network.onLine=true
  }
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
  expect(postMessage).toHaveBeenCalledWith({type:'jenfu.agent.status.v1',appKey,nonce:first,status:'error'},portal)
  const second=ask()
  resolveOld(Response.json({status:'ready'}))
  await vi.advanceTimersByTimeAsync(0)
  ask()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(postMessage).toHaveBeenCalledTimes(1)
  resolveNew(Response.json({status:'empty'}))
  await vi.advanceTimersByTimeAsync(0)
  expect(postMessage).toHaveBeenLastCalledWith({type:'jenfu.agent.status.v1',appKey,nonce:second,status:'empty'},portal)
  ask()
  stop()
  await vi.advanceTimersByTimeAsync(0)
  expect(postMessage).toHaveBeenCalledTimes(2)
})

// Simulated frame messages over [0,30 min). Only Platform sets the cadence.
it('performs one native status read per frame message and never starts a second poller', async()=>{
  const {fetch,ask}=setup()
  async function simulate(interval:number) {
    fetch.mockClear()
    for(let t=0;t<1800000;t+=interval) {
      ask()
      await vi.advanceTimersByTimeAsync(interval)
    }
    return fetch.mock.calls.length
  }
  const before=await simulate(30000),after=await simulate(360000)
  expect([before,after]).toEqual([60,5])
  expect(1-after/before).toBeGreaterThanOrEqual(0.9)
})

it('pairs staging only with its own portal',async()=>{
  const stg='https://jenfu-platform-stg-1055054506544.asia-east1.run.app'
  const {fetch,ask,postMessage}=setup(stg,'https://orgmaster-stg-1055054506544.asia-east1.run.app')
  ask(portal)
  expect(fetch).not.toHaveBeenCalled()
  fetch.mockResolvedValueOnce(Response.json({status:'empty'}))
  const nonce=ask(stg)
  await vi.advanceTimersByTimeAsync(0)
  expect(postMessage).toHaveBeenCalledWith({type:'jenfu.agent.status.v1',appKey,nonce,status:'empty'},stg)
})
