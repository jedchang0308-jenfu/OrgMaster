// Actual management component; synthetic metadata API, no production identity or writes.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'

const output = resolve('output/playwright/projed-employee-links')
await mkdir(output, { recursive: true })
const account = { googleSubject:'synthetic-google-subject',accountId:'original-account',principalId:'original-personal-principal',
 email:'a@example.invalid',displayName:'測試員工',kind:'personal',enabled:true,revision:'3:2',identityStatus:'ACTIVE',loginEligible:true,externalStatus:'NONE',
 employeeRelationship:{status:'NONE',employeeId:null,observedAt:'2026-12-06T10:00:00.000Z'},
 employeeLink:{employeeId:'employee-existing',employeeName:'測試員工',employeeNumber:'JFS0004',revision:'0',status:'AVAILABLE'} }
let current, traffic = [], server, browser, port = 0
const errors = [], results = []
const virtual = '\0virtual:employee-links-ui'
const bundle = await build({configFile:false,logLevel:'error',cacheDir:join(output,'.vite-cache'),plugins:[react(),{
 name:'employee-links-ui',resolveId(id){if(id==='virtual:employee-links-ui')return virtual},
 load(id){if(id!==virtual)return;return `import React from 'react';import {createRoot} from 'react-dom/client';
 import {GovernanceUsers} from ${JSON.stringify(resolve('src/components/GovernanceUsers.tsx').replaceAll('\\','/'))};
 import ${JSON.stringify(resolve('src/index.css').replaceAll('\\','/'))};
 import ${JSON.stringify(resolve('src/components/GovernanceCenter.css').replaceAll('\\','/'))};
 createRoot(document.getElementById('root')).render(React.createElement('main',{className:'governance-center governance-center--workspace'},
 React.createElement(GovernanceUsers,{canManage:true,principalId:'synthetic-admin',onExternal(){},onRoles(){}})));`},
}],build:{write:false,minify:false,rollupOptions:{input:'virtual:employee-links-ui',output:{entryFileNames:'fixture.js',assetFileNames:'[name][extname]'}}}})
const assets=(Array.isArray(bundle)?bundle:[bundle]).flatMap(v=>v.output)
const html=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${assets.filter(v=>v.fileName.endsWith('.css')).map(v=>`<link rel="stylesheet" href="/${v.fileName}">`).join('')}<style>body{margin:0}main{min-height:100vh}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`
const sources=['orgmaster','ai-pdm','financial-management-system','projed'].map(applicationId=>({applicationId,state:'READY'}))
const directory=()=>({contractVersion:'orgmaster.users.v1',systems:sources,users:[{id:'principal:'+current.principalId,
 principalId:current.principalId,displayName:current.displayName,email:current.email,kind:'nonemployee',employeeRelationship:current.employeeRelationship,systems:[{applicationId:'projed',status:'ELIGIBLE',projed:current}]}]})
try {
 server=createServer(async(req,res)=>{
  try {
   const json=value=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(value))}
   if(req.url==='/api/orgmaster/users/v1')return json(directory())
   if(req.url==='/api/orgmaster/projed-users/v1'){
    if(req.method==='POST'){
     let body='';for await(const chunk of req)body+=chunk
     const command=JSON.parse(body);traffic.push(command)
     assert.equal(command.googleSubject,account.googleSubject);assert.equal(command.employeeId,account.employeeLink.employeeId)
     assert.equal(command.expectedRevision,account.revision);assert.equal(command.linkRevision,current.employeeLink.revision)
     assert.equal(Object.keys(command).sort().join(','),'action,commandId,employeeId,expectedRevision,googleSubject,linkRevision')
     current={...current,employeeLink:{...current.employeeLink,revision:String(Number(current.employeeLink.revision)+1),status:command.action==='link-employee'?'ACTIVE':'INACTIVE'},
      employeeRelationship:command.action==='link-employee'
       ? {status:'ACTIVE',employeeId:'employee-existing',observedAt:account.employeeRelationship.observedAt,source:'CONFIRMED_LINK'}
       : {...account.employeeRelationship}}
    }
    return json({contractVersion:'orgmaster.projed-users.v1',users:[current]})
   }
   const asset=assets.find(v=>'/'+v.fileName===req.url)
   res.writeHead(200,{'Content-Type':asset?(asset.fileName.endsWith('.css')?'text/css':'text/javascript'):'text/html'})
   res.end(asset?(asset.type==='chunk'?asset.code:asset.source):html)
  }catch(error){errors.push(String(error));res.writeHead(500);res.end('{}')}
 })
 await new Promise(done=>server.listen(0,'127.0.0.1',done));port=server.address().port
 browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})})
 const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message))
 for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  current=structuredClone(account);traffic=[];await page.setViewportSize(viewport)
  await page.goto(`http://127.0.0.1:${port}`,{waitUntil:'networkidle'})
  const classification=()=>page.locator('tbody tr').evaluate(row=>[row.children[1].textContent,row.children[2].textContent])
  assert.deepEqual(await classification(),['非員工','無有效員工關係'])
  await page.getByRole('button',{name:'查看 測試員工',exact:true}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByRole('button',{name:'確認員工關係',exact:true}).click()
  const confirmation=dialog.getByRole('group',{name:'確認 ProJED 操作'})
  await confirmation.getByText('原帳號、成員角色與資料保留；既有 ProJED 登入將失效，需重新登入。',{exact:true}).waitFor()
  assert.equal(traffic.length,0)
  await page.screenshot({path:join(output,`confirmation-${viewport.width}.png`),fullPage:true})
  await confirmation.getByRole('button',{name:'確認連結員工關係',exact:true}).click()
  await dialog.getByRole('button',{name:'停用員工關係',exact:true}).waitFor()
  assert.deepEqual(await classification(),['員工','員工關係有效'])
  await dialog.getByText('員工關係來源：管理員確認連結',{exact:true}).waitFor()
  assert.equal(current.accountId,account.accountId);assert.equal(current.principalId,account.principalId)
  assert.equal(traffic.length,1)
  await page.screenshot({path:join(output,`active-${viewport.width}.png`),fullPage:true})
  const bounds=await dialog.boundingBox()
  assert.ok(bounds.x>=-1&&bounds.x+bounds.width<=viewport.width+1)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await dialog.getByRole('button',{name:'關閉使用者明細',exact:true}).click()
  assert.ok(!(await page.locator('tbody').innerText()).includes('管理員確認連結'))
  await page.screenshot({path:join(output,`list-confirmed-${viewport.width}.png`),fullPage:true})
  await page.getByRole('tab',{name:'ProJED',exact:true}).click()
  await Promise.all([page.waitForResponse(response=>response.url().endsWith('/api/orgmaster/projed-users/v1')),
   page.getByRole('button',{name:'重新載入',exact:true}).click()])
  assert.deepEqual(await classification(),['員工','員工關係有效'])
  await page.getByRole('button',{name:'查看 測試員工',exact:true}).click()
  await dialog.getByRole('button',{name:'停用員工關係',exact:true}).click()
  await confirmation.getByRole('button',{name:'確認停用員工關係',exact:true}).click()
  await dialog.getByText('ProJED 員工連結：測試員工 JFS0004 · 關係已停用',{exact:true}).waitFor()
  assert.deepEqual(await classification(),['非員工','無有效員工關係'])
  assert.equal(traffic.length,2)
  results.push({viewport,confirmBeforeWrite:true,originalIdentifiersPreserved:true,linkAndUnlink:true,dialogWithinViewport:true,
   confirmedSourceInDetails:true,relationshipFollowsReadbackAfterTabReloadAndUnlink:true})
  current=structuredClone(account);current.employeeRelationship={status:'ACTIVE',employeeId:'employee-existing',observedAt:account.employeeRelationship.observedAt,source:'CENTRAL'};traffic=[]
  await page.goto(`http://127.0.0.1:${port}`,{waitUntil:'networkidle'})
  for(const name of ['全部','ProJED','全部']){
   await page.getByRole('tab',{name,exact:true}).click()
   assert.deepEqual(await classification(),['員工','員工關係有效'])
   await Promise.all([page.waitForResponse(response=>response.url().endsWith(name==='ProJED'?'/api/orgmaster/projed-users/v1':'/api/orgmaster/users/v1')),
    page.getByRole('button',{name:'重新載入',exact:true}).click()])
   assert.deepEqual(await classification(),['員工','員工關係有效'])
  }
  assert.ok(!(await page.locator('tbody').innerText()).includes('中央員工關係'))
  await page.screenshot({path:join(output,`list-central-${viewport.width}.png`),fullPage:true})
  await page.getByRole('button',{name:'查看 測試員工',exact:true}).click()
  await dialog.getByText('員工關係來源：中央員工關係',{exact:true}).waitFor()
  await dialog.getByText('ProJED 登入自動套用，無需重複確認。',{exact:true}).waitFor()
  assert.equal(await dialog.getByRole('button',{name:'確認員工關係',exact:true}).count(),0)
  assert.equal(await dialog.getByRole('button',{name:'停用員工關係',exact:true}).count(),0)
  assert.equal(traffic.length,0)
  await page.screenshot({path:join(output,`central-${viewport.width}.png`),fullPage:true})
  await page.reload({waitUntil:'networkidle'})
  assert.deepEqual(await classification(),['員工','員工關係有效'])
  results.push({viewport,centralAutomatic:true,manualConfirmations:0,centralSourceInDetails:true,tabSwitchAndReloadStable:true})
 }
 assert.deepEqual(errors,[])
}catch(error){errors.push(error.stack??String(error));throw error}
finally{
 await browser?.close()
 if(server?.listening)await new Promise(done=>{server.closeIdleConnections();server.close(done)})
 const portReleased=!port||await new Promise(done=>{const probe=connect({host:'127.0.0.1',port});probe.once('connect',()=>{probe.destroy();done(false)});probe.once('error',()=>done(true))})
 assert.ok(portReleased)
 const evidence={status:errors.length?'FAIL':'PASS',scope:'actual React component; synthetic metadata API',ownerPid:process.pid,port,portReleased,results,errors}
 await writeFile(join(output,'result.json'),JSON.stringify(evidence,null,2)+'\n')
 console.log(JSON.stringify(evidence))
}
