import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {connect as probePort} from 'node:net'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {performance} from 'node:perf_hooks'
import {build} from 'vite'
import react from '@vitejs/plugin-react'
import {chromium} from 'playwright'

export async function verifyDirectoryHttpAndBrowser({admin,runtime,connect,handle,actor,check,before}) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  const {createUsersService}=await import('../../server/orgmasterUsers.ts')
  const {createUsersMiddleware}=await import('../../server/orgmasterUsersApi.ts')
  const {createProjedUsersService}=await import('../../server/orgmasterProjedUsers.ts')
  const {createProjedExternalMiddleware}=await import('../../server/orgmasterProjedExternalApi.ts')
  const {setVerifiedRequestIdentity}=await import('../../server/orgmasterRequestIdentity.ts')
  const {USER_EMPLOYEE_RELATIONSHIPS_SQL}=await import('../../server/orgmasterUserEmployeeRelationships.ts')
  const session=(await runtime.query('SELECT * FROM orgmaster_core.app_sessions WHERE id=$1',[actor.sessionId])).rows[0]
  const verified={id:actor.sessionId,principalId:actor.principalId,identityIssuer:session.identity_issuer,
    identitySubject:session.identity_subject,employeeId:session.employee_id,principalAuthEpoch:actor.principalAuthEpoch,
    assuranceLevel:session.assurance_level,authenticatedAt:session.authenticated_at}
  const output=resolve('output/playwright/dev057-scoped-directory')
  await mkdir(output,{recursive:true})
  const clients=[runtime,...await Promise.all(Array.from({length:3},()=>connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')))]
  for(const client of clients)await client.query("SET statement_timeout='60s'")
  let next=0
  const database=()=>clients[next++%clients.length]
  const scoped=createUsersMiddleware(createUsersService(database))
  // Exact pre-097 directory body and scalar employee projection, same live
  // dataset/timeouts/roles. Only this task's baseline HTTP route selects it.
  const baselineDatabase=()=>{
    const target=database()
    return {query(sql,args){
      if(sql.includes('read_user_directory_v2'))return target.query('SELECT orgmaster_core.directory_baseline_fixture_v1($1::jsonb) result',[args[0]])
      if(sql===USER_EMPLOYEE_RELATIONSHIPS_SQL)return target.query(`SELECT relationship.* FROM unnest($1::text[]) target(principal_id)
        CROSS JOIN LATERAL orgmaster_contract.read_principal_employee_relationship_v1(target.principal_id) relationship`,args)
      return target.query(sql,args)
    }}
  }
  const baseline=createUsersMiddleware(createUsersService(baselineDatabase))
  const projed=createProjedExternalMiddleware(createProjedUsersService(database),undefined,'users')
  const virtual='\0virtual:dev057-directory'
  const bundle=await build({configFile:false,logLevel:'error',cacheDir:join(output,'.vite-cache'),plugins:[react(),{
    name:'dev057-directory-fixture',resolveId(id){if(id==='virtual:dev057-directory')return virtual},
    load(id){if(id!==virtual)return;return `import React from 'react';import{createRoot}from'react-dom/client';
      import{GovernanceUsers}from${JSON.stringify(resolve('src/components/GovernanceUsers.tsx').replaceAll('\\','/'))};
      import${JSON.stringify(resolve('src/index.css').replaceAll('\\','/'))};
      import${JSON.stringify(resolve('src/components/GovernanceCenter.css').replaceAll('\\','/'))};
      createRoot(document.getElementById('root')).render(React.createElement('main',{className:'governance-center governance-center--workspace'},
      React.createElement(GovernanceUsers,{canManage:true,principalId:${JSON.stringify(actor.principalId)},onExternal(){},onRoles(){}})));`},
  }],build:{write:false,minify:false,rollupOptions:{input:'virtual:dev057-directory',output:{entryFileNames:'fixture.js',assetFileNames:'[name][extname]'}}}})
  const assets=(Array.isArray(bundle)?bundle:[bundle]).flatMap(value=>value.output)
  const html=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${assets.filter(value=>value.fileName.endsWith('.css')).map(value=>`<link rel="stylesheet" href="/${value.fileName}">`).join('')}</head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`
  let server,browser,port=0,slowApp=false,mode='normal'
  const errors=[],traffic=[],samples=[],results=[]
  try {
    server=createServer((request,response)=>{
      const run=async()=>{
        const url=new URL(request.url,'http://fixture.local')
        const started=performance.now()
        if(url.pathname.startsWith('/api/')) {
          response.once('finish',()=>traffic.push({path:url.pathname+url.search,status:response.statusCode,elapsedMs:performance.now()-started}))
          // A task-owned verified test session is injected after the same
          // native fixture has created it. This is not an OAuth/SSO assertion.
          if(mode!=='unauthenticated')setVerifiedRequestIdentity(request,verified)
          if(url.pathname==='/api/baseline/users/v1') {
            request.url='/api/orgmaster/users/v1'+url.search
            return baseline(request,response,()=>{response.statusCode=404;response.end()})
          }
          if(url.pathname==='/api/orgmaster/users/v1'&&slowApp&&url.searchParams.get('applicationId')==='orgmaster')await new Promise(done=>setTimeout(done,650))
          if(mode==='unavailable'){response.writeHead(503,{'Content-Type':'application/json'});response.end('{"code":"USER_DIRECTORY_UNAVAILABLE"}');return}
          scoped(request,response,()=>projed(request,response,()=>{response.statusCode=404;response.end()}))
          return
        }
        const asset=assets.find(value=>'/'+value.fileName===url.pathname)
        response.writeHead(200,{'Content-Type':asset?(asset.fileName.endsWith('.css')?'text/css':'text/javascript'):'text/html'})
        response.end(asset?(asset.type==='chunk'?asset.code:asset.source):html)
      }
      void run().catch(error=>{errors.push(String(error));response.statusCode=500;response.end('{}')})
    })
    await new Promise(done=>server.listen(0,'127.0.0.1',done));port=server.address().port
    const origin='http://127.0.0.1:'+port
    await check('DEV-057 HTTP compares baseline and scoped API on identical multi-identity data at four concurrent reads',async()=>{
      for(const variant of ['baseline','scoped'])for(let round=0;round<2;round++) {
        await Promise.all(Array.from({length:4},async()=>{
          const started=performance.now(),path=variant==='baseline'?'/api/baseline/users/v1?applicationId=ai-pdm':'/api/orgmaster/users/v1?applicationId=ai-pdm'
          const response=await fetch(origin+path),value=await response.json()
          samples.push({variant,round,status:response.status,elapsedMs:performance.now()-started,users:value.users?.length??null})
          assert.equal(response.status,200)
          const actual=value.users.filter(user=>user.systems.some(app=>app.applicationId==='ai-pdm'))
          const expected=before.users.filter(user=>user.systems.some(app=>app.applicationId==='ai-pdm'))
          const normalize=users=>users.map(({employeeRelationship:_relationship,...user})=>({...user,systems:user.systems.filter(app=>app.applicationId==='ai-pdm')})).sort((a,b)=>a.id.localeCompare(b.id))
          assert.deepEqual(normalize(actual),normalize(expected))
        }))
      }
      for(const variant of ['baseline','scoped']) {
        const selected=samples.filter(sample=>sample.variant===variant),sorted=selected.map(sample=>sample.elapsedMs).sort((a,b)=>a-b)
        console.log(JSON.stringify({check:'DEV057-http-concurrency',variant,samples:selected.length,concurrency:4,
          users:before.users.length,failures:selected.filter(sample=>sample.status!==200).length,
          medianMs:sorted[Math.floor(sorted.length/2)],maxMs:sorted.at(-1)}))
      }
    })
    browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})})
    const page=await browser.newPage({viewport:{width:1440,height:900}})
    page.on('pageerror',error=>errors.push(error.message))
    const waitForList=async()=>{await page.locator('.governance-users').waitFor();await page.waitForFunction(()=>document.querySelector('.governance-users')?.getAttribute('aria-busy')==='false')}
    const clickTab=async name=>{await page.getByRole('tab',{name,exact:true}).click();await waitForList()}
    await check('DEV-057 headless management component loads all, AI-PDM and ProJED through real HTTP/database readers',async()=>{
      const started=performance.now();await page.goto(origin,{waitUntil:'networkidle'});await waitForList()
      assert.equal(await page.locator('tbody tr').count(),before.users.length)
      results.push({entry:'management-component',clickToUsableMs:performance.now()-started,rows:await page.locator('tbody tr').count()})
      for(const name of ['AI-PDM','ProJED','全部']) {
        const started=performance.now();await clickTab(name)
        assert.ok(await page.locator('tbody tr').count()>0)
        await Promise.all([page.waitForResponse(response=>response.url().includes('/api/orgmaster/')),
          page.getByRole('button',{name:'重新載入',exact:true}).click()]);await waitForList()
        assert.equal(await page.getByRole('alert').count(),0)
        results.push({tab:name,clickToUsableMs:performance.now()-started,rows:await page.locator('tbody tr').count()})
      }
      await page.screenshot({path:join(output,'all-desktop.png'),fullPage:true})
      await clickTab('AI-PDM')
      await page.locator('select').nth(0).selectOption('nonemployee')
      assert.ok(await page.locator('tbody tr').count()>0)
      await page.locator('select').nth(1).selectOption('ELIGIBLE')
      assert.equal(await page.locator('tbody tr').count(),0)
      await page.locator('select').nth(0).selectOption('all');await page.locator('select').nth(1).selectOption('all')
      await page.getByRole('searchbox').fill('directory-personal-24')
      assert.equal(await page.locator('tbody tr').count(),1)
      await page.getByRole('searchbox').fill('')
      await page.screenshot({path:join(output,'ai-pdm-desktop.png'),fullPage:true})
    })
    await check('DEV-057 fast App switches reject an older real HTTP response',async()=>{
      slowApp=true
      const late=page.waitForResponse(response=>response.url().includes('applicationId=orgmaster'))
      await page.getByRole('tab',{name:'OrgMaster',exact:true}).click()
      await clickTab('AI-PDM')
      await late
      assert.equal(await page.getByRole('tab',{name:'AI-PDM',exact:true}).getAttribute('aria-selected'),'true')
      assert.equal(await page.locator('tbody tr').count(),before.users.filter(user=>user.systems.some(app=>app.applicationId==='ai-pdm')).length)
      assert.equal(await page.getByRole('alert').count(),0)
      slowApp=false
    })
    await check('DEV-057 source failure and expired login clear old rows and display their own error',async()=>{
      mode='unavailable';await page.getByRole('button',{name:'重新載入',exact:true}).click()
      await page.getByRole('alert').filter({hasText:'無法讀取清單'}).waitFor();assert.equal(await page.locator('tbody tr').count(),0)
      mode='unauthenticated';await page.getByRole('button',{name:'重新載入',exact:true}).click()
      await page.getByRole('alert').filter({hasText:'登入已失效'}).waitFor();assert.equal(await page.locator('tbody tr').count(),0)
      await page.screenshot({path:join(output,'expired-login.png'),fullPage:true})
      mode='normal'
    })
    await check('DEV-057 mobile component remains usable without horizontal overflow',async()=>{
      await page.setViewportSize({width:390,height:844});await page.reload({waitUntil:'networkidle'});await waitForList()
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
      await page.screenshot({path:join(output,'all-mobile.png'),fullPage:true})
    })
    assert.deepEqual(errors,[])
  } catch(error) {errors.push(error.stack??String(error));throw error} finally {
    await browser?.close()
    if(server?.listening)await new Promise(done=>{server.closeIdleConnections();server.close(done)})
    const portReleased=!port||await new Promise(done=>{const probe=probePort({host:'127.0.0.1',port});probe.once('connect',()=>{probe.destroy();done(false)});probe.once('error',()=>done(true))})
    assert.ok(portReleased)
    const evidence={scope:'actual management React component + production HTTP middleware + disposable PostgreSQL; synthetic verified session; not Platform/OrgMaster OAuth entry acceptance',
      ownerPid:process.pid,port,portReleased,population:before.users.length,results,samples,traffic,errors}
    await writeFile(join(output,'result.json'),JSON.stringify(evidence,null,2)+'\n')
    console.log(JSON.stringify({check:'DEV057-browser',output,portReleased,results,errors}))
  }
}
