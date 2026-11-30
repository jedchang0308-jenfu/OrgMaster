import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { createOrgmasterServer } from '../dist-server/server.mjs'

process.env.NODE_ENV = 'test'
process.env.ORGMASTER_PERSISTENCE_MODE = 'local-json'
process.env.ORGMASTER_JENFU_SSO_HANDOFF_MODE = 'off'
const project = process.cwd(), tempBase = resolve(project, '.codex-tmp'), evidence = resolve(project, 'output/dev071/canvas')
await mkdir(tempBase, {recursive:true}); await mkdir(evidence, {recursive:true})
const root = await mkdtemp(join(tempBase, 'canvas-browser-'))
const checks=[], errors=[], writes=[]
let browser, server, entryServer, page
const state={employees:[], departments:[], roles:[], positions:[], assignments:[], members:[], roleCombinationRiskRules:[], organizationLevels:[{id:'fixture-level-company',name:'公司',order:0}], organizationLayout:{mode:'tree',showLevelGuides:true,positionYOverrides:{}}, duties:[],dutyPositionRelations:[],processes:[],processNodes:[],processEdges:[],processNodeDutyLinks:[]}
async function check(name, run){ await run(); checks.push({name,result:'PASS'}); console.log('PASS',name) }
async function count(locator,n){ await locator.first().waitFor(); assert.equal(await locator.count(),n) }
const settle=()=>page.waitForTimeout(220)
async function mapFilter(graph, name, value) {
 const filters=graph.locator('details.duty-mind-map__filters')
 const opened=await graph.evaluate(e=>e.classList.contains('is-compact'))&&!await filters.evaluate(e=>e.open)
 if(opened)await filters.locator('summary').click()
 await graph.getByLabel(name,{exact:true}).selectOption(value)
 if(opened&&await filters.evaluate(e=>e.open)&&await graph.evaluate(e=>e.classList.contains('is-compact')))await filters.locator('summary').click()
}
async function flywheelText(graph, checked) {
 const filters=graph.locator('details.duty-mind-map__filters')
 const opened=await graph.evaluate(e=>e.classList.contains('is-compact'))&&!await filters.evaluate(e=>e.open)
 if(opened)await filters.locator('summary').click()
 await graph.getByRole('checkbox',{name:'顯示飛輪文字',exact:true}).setChecked(checked)
 if(opened&&await filters.evaluate(e=>e.open))await filters.locator('summary').click()
}
async function verifyFlywheelLabels(graph) {
 await mapFilter(graph,'篩選成長飛輪','flywheel-customer');await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
 const labels=graph.locator('.duty-map-relationship-label'), paths=graph.locator('[data-relationship-path]'), surface=graph.locator('.duty-mind-map__viewport')
 assert.equal(await labels.count(),4);assert.equal(await labels.locator('span').count(),0)
 const rects=await labels.evaluateAll(es=>es.map(e=>({height:e.offsetHeight,text:e.textContent,source:e.getAttribute('aria-label').slice('交付關係：'.length)})))
 assert(rects.every(r=>r.text===r.source))
 await page.screenshot({path:join(evidence,'flywheel-full-labels.png')})
 const label=labels.first(), id=await label.getAttribute('data-relationship-id'), original=await label.getAttribute('aria-label')
 await label.click();assert.equal(await label.innerText(),rects[0].text);assert.equal(await label.evaluate(e=>e.offsetHeight),rects[0].height)
 assert.equal(await labels.locator('span,button').count(),0)
 await label.click({button:'right'})
 const menu=graph.getByRole('menu',{name:'飛輪關係操作'})
 assert.equal(await menu.getByRole('menuitem').count(),3);assert.equal(await graph.getByRole('menu').count(),1)
 await page.screenshot({path:join(evidence,'flywheel-context-menu.png')})
 await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'})
 await labels.nth(1).click();assert.equal(await labels.locator('span').count(),0)
 await surface.click({position:{x:12,y:12}});assert.equal(await labels.locator('span').count(),0)
 const beforePaths=await paths.evaluateAll(es=>es.map(e=>({d:e.getAttribute('d'),color:e.getAttribute('stroke'),arrow:e.getAttribute('marker-end')})))
 await flywheelText(graph,false);assert.equal(await labels.count(),0)
 await page.screenshot({path:join(evidence,'flywheel-text-hidden.png')})
 assert.deepEqual(await paths.evaluateAll(es=>es.map(e=>({d:e.getAttribute('d'),color:e.getAttribute('stroke'),arrow:e.getAttribute('marker-end')}))),beforePaths)
 const hit=graph.locator(`[data-relationship-hit="${id}"]`)
 const point=await hit.evaluate(e=>{const p=e.getPointAtLength(e.getTotalLength()*.5),m=e.getScreenCTM();return{x:m.a*p.x+m.c*p.y+m.e,y:m.b*p.x+m.d*p.y+m.f}})
 await page.mouse.click(point.x,point.y,{button:'right'});await settle();assert.equal(await labels.count(),1)
 await menu.getByRole('menuitem',{name:'編輯交付說明',exact:true}).click()
 const input=graph.getByRole('textbox',{name:'編輯交付說明',exact:true}),delivery=original.replace('交付關係：','')+ '\n' + '驗收需記錄需求、環境與使用回饋。'.repeat(5)
 assert.equal(await input.inputValue(),original.replace('交付關係：',''));await input.fill(delivery);await input.press('Enter');await settle()
 await flywheelText(graph,true)
 const selected=graph.locator(`[data-relationship-id="${id}"].duty-map-relationship-label`)
 const box=await selected.boundingBox()
 assert.equal(await selected.textContent(),delivery)
 assert(await selected.evaluate(e=>e.offsetHeight>26 && e.scrollHeight===e.clientHeight && e.scrollWidth===e.clientWidth))
 // Compare the actual label box and SVG in screen pixels, including zoom,
 // scrolling and draft reload. Store world coordinates for history checks.
 async function attachedPosition() {
  const sample = await selected.evaluate(label => {
   const path = label.closest('.duty-mind-map__scene').querySelector(`[data-relationship-path="${label.dataset.relationshipId}"]`)
   const d = path.getAttribute('d')
   const [ax, ay, bx, by, cx, cy, ex, ey] = d.match(/-?[\d.]+/g).map(Number)
   const point = new DOMPoint((ax + 3 * bx + 3 * cx + ex) / 8, (ay + 3 * by + 3 * cy + ey) / 8).matrixTransform(path.getScreenCTM())
   const rect = label.getBoundingClientRect()
   return { x: parseFloat(label.style.left), y: parseFloat(label.style.top), d,
    distance: Math.hypot(rect.x + rect.width / 2 - point.x, rect.y + rect.height / 2 - point.y) }
  })
  assert(sample.distance < 1, `label is ${sample.distance}px from its own path`)
  return { x: sample.x, y: sample.y, d: sample.d }
 }
 const before=await attachedPosition()
 const center={x:box.x+box.width/2,y:box.y+box.height/2}
 const pointerTarget=await page.evaluate(p=>document.elementFromPoint(p.x,p.y)?.outerHTML.slice(0,300),center)
 await page.mouse.move(center.x,center.y);await page.mouse.down();await page.mouse.move(center.x+42,center.y+24,{steps:6})
 assert.notEqual((await attachedPosition()).d,before.d);await page.mouse.up();await settle()
 const moved=await attachedPosition();await writeFile(join(evidence,'label-drag-observation.json'),JSON.stringify({before,moved,pointerTarget},null,2));assert(Math.hypot(moved.x-before.x,moved.y-before.y)>10,'label remains draggable')
 await surface.focus();await page.keyboard.press('Control+z');await settle();assert.deepEqual(await attachedPosition(),before)
 await page.keyboard.press('Control+y');await settle();assert.deepEqual(await attachedPosition(),moved)
 await selected.click()
 const handle = await graph.locator('[data-relationship-handle="control-1"]').boundingBox()
 const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+38,y-22,{steps:6})
 assert.notEqual((await attachedPosition()).d,moved.d);await page.mouse.up();await settle()
 const bent = await attachedPosition()
 assert(Math.hypot(bent.x-moved.x,bent.y-moved.y)>1,'moving a control moves the label')
 await surface.focus();await page.keyboard.press('Control+z');await settle();assert.deepEqual(await attachedPosition(),moved)
 await page.keyboard.press('Control+y');await settle();assert.deepEqual(await attachedPosition(),bent)
 await selected.click({button:'right'});await menu.getByRole('menuitem',{name:'重設曲線'}).click();await settle()
 assert.deepEqual(await attachedPosition(),before)
 await surface.focus();await page.keyboard.press('Control+z');await settle();assert.deepEqual(await attachedPosition(),bent)
 const version=await page.getByLabel('切換組織版本',{exact:true}).inputValue(),started=Date.now()
 const complete=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/api/orgmaster/workspace/versions/'+encodeURIComponent(version))&&r.request().timing().startTime>=started&&r.status()===200)
 await page.keyboard.press('Control+s');const saved=(await(await complete).json()).document.state.dutyMap.relationships.find(r=>r.id===id)
 assert.equal(saved.delivery,delivery);assert(saved.geometry?.labelPosition)
 await flywheelText(graph,false);await page.reload({waitUntil:'networkidle'});await page.getByLabel('切換組織版本',{exact:true}).selectOption(version);await graph.locator('.duty-mind-map__company').waitFor();await mapFilter(graph,'篩選成長飛輪','flywheel-customer');await settle()
 assert.equal(await graph.locator('input[aria-label="顯示飛輪文字"]').isChecked(),false);assert.equal(await labels.count(),0);assert.equal(await paths.count(),4)
 const again=await page.evaluate(async({version,id})=>(await(await fetch('/api/orgmaster/duty-map?versionId='+version)).json()).map.relationships.find(r=>r.id===id),{version,id});assert.deepEqual(again,saved)
 await flywheelText(graph,true)
 assert.deepEqual(await attachedPosition(),bent)
 assert.equal(await selected.textContent(),delivery)
 for(const [flywheel,color,count] of [['flywheel-customer','#286eb5',4],['flywheel-knowledge','#ac570e',2],['flywheel-cost','#26804c',3]]) {
  await mapFilter(graph,'篩選成長飛輪',flywheel);await settle();assert.equal(await paths.count(),count)
  assert(await labels.evaluateAll(es=>es.every(e=>e.getAttribute('aria-label')==='交付關係：'+e.textContent)))
  assert((await paths.evaluateAll(es=>es.map(e=>e.getAttribute('stroke')))).every(value=>value===color))
 }
 for(const flywheel of ['flywheel-administration','flywheel-general-management']) {
  await mapFilter(graph,'篩選成長飛輪',flywheel);const cycle=graph.locator('.duty-mind-map__cycle')
  assert.equal(await cycle.getAttribute('aria-expanded'),'false');assert.equal(await cycle.locator('p').count(),0)
  await cycle.click();assert.equal(await cycle.locator('p').count(),1);await flywheelText(graph,false);assert.equal(await cycle.count(),0);await flywheelText(graph,true)
 }
 await graph.getByRole('button',{name:'清除篩選',exact:true}).click()
}
async function verifyToolbarLayout(graph, hasDraftEntry) {
 const toolbar=graph.locator('.duty-workspace-toolbar'), filters=graph.locator('details.duty-mind-map__filters')
 await graph.locator('.duty-mind-map__node--group .duty-mind-map__fold').first().click()
 for(const width of hasDraftEntry?[1246,1024,768,390,320,1440,1920]:[1246,1440,1920]) {
  await page.setViewportSize({width,height:678});await settle()
  const row=await toolbar.boundingBox();assert.equal(row.height,36)
  const controls=[toolbar.getByRole('button',{name:'清除篩選',exact:true})]
  if(hasDraftEntry&&width>=1024)controls.push(toolbar.getByRole('button',{name:'草稿編輯',exact:true}))
  if(hasDraftEntry&&width<1024)assert.equal(await toolbar.getByRole('button',{name:'草稿編輯',exact:true}).count(),0,'mobile remains read only')
  for(const control of controls) {
   const box=await control.boundingBox();assert(box&&box.x>=row.x&&box.x+box.width<=row.x+row.width+1&&box.y>=row.y&&box.y+box.height<=row.y+row.height,'toolbar action clipped at '+width)
   assert(await control.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&e.scrollHeight<=e.clientHeight}),'toolbar action covered or wrapped at '+width)
  }
  if(await graph.evaluate(e=>e.classList.contains('is-compact'))) {
   const summary=filters.locator('summary');if(!await filters.evaluate(e=>e.open))await summary.click()
   const content=filters.locator('.duty-mind-map__filter-content'),panel=await content.boundingBox()
   const bounds=await content.locator('.duty-mind-map__tools').boundingBox();assert(bounds.x>=panel.x&&bounds.x+bounds.width<=panel.x+panel.width+1)
   assert(await graph.getByLabel('篩選部門',{exact:true}).isVisible())
   if(width===1246)await page.screenshot({path:join(evidence,hasDraftEntry?'toolbar-current-1246-filters.png':'toolbar-draft-1246-filters.png')})
   await summary.click()
  }
  if(width===1246||width===320||width===1920)await page.screenshot({path:join(evidence,'toolbar-'+(hasDraftEntry?'current-':'draft-')+width+'.png')})
 }
 await graph.getByRole('button',{name:'清除篩選',exact:true}).click();await page.setViewportSize({width:1242,height:667});await settle()
}
try {
 await cp(join(project,'dist'),join(root,'dist'),{recursive:true})
 await mkdir(join(root,'data'),{recursive:true})
 await writeFile(join(root,'data/orgmaster-document.v7.json'),JSON.stringify({app:'OrgMaster',version:8,kind:'document',savedAt:new Date().toISOString(),state}))
 server=createOrgmasterServer({root,devIdentityEnabled:true,authRuntime:{configResult:{configured:false,missing:['ORGMASTER_POSTGRES_URL'],reason:'isolated canvas check'}}})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const base='http://127.0.0.1:'+server.address().port
 browser=await chromium.launch({channel:'msedge',headless:true})
 const context=await browser.newContext({viewport:{width:1242,height:667}});context.setDefaultTimeout(12000)
 const login=await context.request.post(base+'/api/auth/development/session',{headers:{Origin:base},data:{profileId:'administrator'}})
 assert.equal(login.status(),200)
 assert.equal((await context.request.get(base+'/api/orgmaster/workspace')).status(),200)
 page=await context.newPage(); page.on('pageerror',e=>errors.push(e.message));page.on('response',async response=>{if(response.request().method()==='PUT'&&response.url().includes('/api/orgmaster/workspace/versions/')){const request=response.request().postDataJSON(),payload=await response.json().catch(()=>({}));writes.push({status:response.status(),expectedRevision:request.expectedVersionRevision,revision:payload.version?.revision,geometry:!!request.document?.state?.dutyMap?.relationships.find(r=>r.id==='knowledge-production-rd')?.geometry,reason:payload.code})}})
 await page.goto(base+'/?panels=duties&focus=duties&details=none&dutyView=map',{waitUntil:'networkidle'})
 await page.getByRole('button',{name:'建立職掌規劃草稿',exact:true}).click()
 const graph=page.locator('.duty-mind-map'), viewport=graph.locator('.duty-mind-map__viewport')
 const resetView = async () => { const clear = graph.getByRole('button', { name: '清除篩選', exact: true }); if (await clear.isVisible()) await clear.click() }
 await graph.locator('.duty-mind-map__company').waitFor(); await settle()
 await check('Native canvas fullscreen fills the screen and restores the workspace', async () => {
  const enter = graph.getByRole('button', {name:'畫布全螢幕', exact:true})
  const leave = graph.getByRole('button', {name:'離開全螢幕', exact:true})
  const group = graph.locator('.duty-mind-map__node--group').first()
  await group.locator('.duty-mind-map__fold').click()
  const initialBox = await viewport.boundingBox(), route = page.url()
  for (const how of ['button', 'Escape', 'browser']) {
   await enter.click(); await leave.waitFor()
   const geometry = await viewport.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return {native:document.fullscreenElement === element.closest('.duty-mind-map'),
     left:rect.left, top:rect.top, width:rect.width, height:rect.height, screenWidth:innerWidth, screenHeight:innerHeight}
   })
   assert(geometry.native); assert.equal(geometry.left,0); assert.equal(geometry.top,0)
   assert.equal(geometry.width,geometry.screenWidth); assert.equal(geometry.height,geometry.screenHeight)
   if (how === 'button') {
    await graph.getByRole('button',{name:'放大關係圖',exact:true}).click()
    await settle(); assert.equal(await graph.getByLabel('縮放比例').textContent(),'103%')
    await page.screenshot({path:join(evidence,'canvas-fullscreen.png')})
    await leave.click()
   } else if (how === 'Escape') {
    await viewport.focus(); await page.keyboard.press('Escape')
   } else {
    await page.evaluate(()=>document.exitFullscreen())
   }
   await enter.waitFor(); await settle()
   assert.equal(await page.evaluate(()=>document.fullscreenElement === null),true)
   assert.deepEqual(await viewport.boundingBox(),initialBox); assert.equal(page.url(),route)
   assert.equal(await group.locator('.duty-mind-map__fold').getAttribute('aria-expanded'),'true')
   assert.equal(await graph.getByLabel('縮放比例').textContent(),'103%')
  }
  await graph.getByRole('button',{name:'100%',exact:true}).click(); await group.locator('.duty-mind-map__fold').click()
 })
 await check('Fullscreen filters share the workspace view and recover from empty results', async () => {
  const filters = graph.locator('details.duty-mind-map__filters')
  const summary = filters.locator('summary')
  const department = filters.getByLabel('篩選部門',{exact:true})
  const flywheel = filters.getByLabel('篩選成長飛輪',{exact:true})
  const departments = graph.locator('.duty-mind-map__node--department')
  for (const width of [1246, 1920]) {
   await page.setViewportSize({width,height:678}); await settle()
   await mapFilter(graph,'篩選成長飛輪','flywheel-customer')
   await graph.getByRole('button',{name:'畫布全螢幕',exact:true}).click()
   await graph.getByRole('button',{name:'離開全螢幕',exact:true}).waitFor()
   assert.equal(await filters.evaluate(e=>document.fullscreenElement.contains(e) && !e.open),true)
   await summary.click()
   assert.equal(await flywheel.inputValue(),'flywheel-customer')
   for (const name of ['篩選部門','職掌顯示層級','篩選管理辦法','顯示飛輪文字','章節標記','辦法標記']) assert(await filters.getByLabel(name,{exact:true}).isVisible())
   await flywheel.selectOption(''); await department.selectOption({label:'財務部'})
   assert.equal(await departments.count(),1)
   const finance = await department.inputValue()
   await filters.getByRole('button',{name:'四部十二章篩選'}).click()
   await filters.getByRole('button',{name:'產品研發與工程管理',exact:true}).click()
   await graph.getByRole('button',{name:'清除條件'}).waitFor()
   assert.equal(await graph.evaluate(e=>e===document.fullscreenElement),true)
   await filters.getByRole('button',{name:'清除篩選'}).click()
   await departments.first().waitFor(); assert.equal(await departments.count(),6)
   await filters.getByRole('button',{name:'四部十二章篩選'}).click()
   await department.selectOption(finance)
   await flywheel.selectOption('flywheel-cost')
   if (width===1246) await page.screenshot({path:join(evidence,'fullscreen-filters.png')})
   await summary.click()
   const route=page.url()
   await graph.getByRole('button',{name:'離開全螢幕'}).click(); await settle()
   assert.equal(page.url(),route)
   assert.equal(await department.inputValue(),finance); assert.equal(await flywheel.inputValue(),'flywheel-cost')
   await graph.getByRole('button',{name:'清除篩選'}).click()
  }
  await page.setViewportSize({width:1242,height:667}); await settle()
 })
 await check('Draft toolbar actions stay accessible without wrapping at desktop widths',async()=>verifyToolbarLayout(graph,false))
 await check('Six departments and compact overview with 33 groups',async()=>{await count(graph.locator('.duty-mind-map__node--department'),6);await count(graph.locator('.duty-mind-map__node--group'),33)})
 await page.screenshot({path:join(evidence,'initial-100-percent.png')})
 await graph.getByRole('button',{name:'全圖',exact:true}).click(); await settle()
 await page.screenshot({path:join(evidence,'overview-1242.png')})
 const group=graph.locator('.duty-mind-map__node--group').first(), title=group.locator('.duty-mind-map__node-title')
 await check('Click selects without folding or opening details',async()=>{await title.click();assert.equal(await group.locator('.duty-mind-map__fold').getAttribute('aria-expanded'),'false');assert.equal(await graph.locator('.duty-mind-map__detail').count(),0)})
 await check('Explicit disclosure folds without opening detail',async()=>{await group.locator('.duty-mind-map__fold').click();assert((await graph.locator('.duty-mind-map__node--duty').count())>0);assert.equal(await graph.locator('.duty-mind-map__detail').count(),0)})
 await check('Arrow navigation follows branch and Home returns company',async()=>{await title.focus();const side=await group.getAttribute('data-side');await page.keyboard.press(side==='left'?'ArrowLeft':'ArrowRight');assert.equal(await graph.locator('.duty-mind-map__node--duty.is-selected').count(),1);await page.keyboard.press('Home');assert.equal(await graph.locator('.duty-mind-map__company').getAttribute('aria-selected'),'true')})
 await check('Cursor anchored Ctrl wheel changes one scene matrix',async()=>{
  const box=await viewport.boundingBox(), x=box.x+box.width*.55,y=box.y+box.height*.4
  const world=()=>viewport.evaluate((e,p)=>{const m=new DOMMatrix(e.querySelector('.duty-mind-map__scene').style.transform),r=e.getBoundingClientRect();return {x:(p.x-r.left+e.scrollLeft-m.e)/m.a,y:(p.y-r.top+e.scrollTop-m.f)/m.d,scale:m.a}}, {x,y})
  const before=await world();await page.mouse.move(x,y);await page.keyboard.down('Control');await page.mouse.wheel(0,-120);await page.keyboard.up('Control');await settle();const after=await world();assert(after.scale>before.scale);assert(Math.abs(after.x-before.x)<3);assert(Math.abs(after.y-before.y)<3)
 })
 await check('100 percent and fit controls remain on canvas',async()=>{await graph.getByRole('button',{name:'100%',exact:true}).click();await settle();assert.equal(await viewport.evaluate(e=>new DOMMatrix(e.querySelector('.duty-mind-map__scene').style.transform).a),1);await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()})
 await check('Fine zoom buttons, keyboard and trackpad preserve precise scale',async()=>{
  const scale=()=>viewport.evaluate(e=>new DOMMatrix(e.querySelector('.duty-mind-map__scene').style.transform).a)
  await graph.getByRole('button',{name:'100%',exact:true}).click();await settle()
  await graph.getByRole('button',{name:'放大關係圖',exact:true}).click();await settle();assert.equal(await scale(),1.03)
  await viewport.focus();await page.keyboard.press('Control+=');await settle();assert.equal(await scale(),1.06)
  await graph.getByRole('button',{name:'縮小關係圖',exact:true}).click();await settle();assert.equal(await scale(),1.03)
  await viewport.focus();await page.keyboard.press('Control+-');await settle();assert.equal(await scale(),1)
  const box=await viewport.boundingBox();await page.mouse.move(box.x+box.width*.55,box.y+box.height*.4)
  await page.keyboard.down('Control');await page.mouse.wheel(0,-12);await page.keyboard.up('Control');await settle()
  assert.equal(await scale(),1.003);assert.equal(await graph.getByLabel('縮放比例',{exact:true}).innerText(),'100.3%')
  await page.keyboard.down('Control');await page.mouse.wheel(0,-4);await page.keyboard.up('Control');await settle()
  assert.equal(await scale(),1.004);assert.equal(await graph.getByLabel('縮放比例',{exact:true}).innerText(),'100.4%')
  await page.screenshot({path:join(evidence,'fine-zoom-100-4-percent.png')})
  await graph.getByRole('button',{name:'100%',exact:true}).click();await settle()
 })
 await check('Background and middle mouse pan move viewport without clearing selection',async()=>{
  await graph.getByRole('button',{name:'平移工具',exact:true}).click()
  await graph.getByRole('button',{name:'100%',exact:true}).click();await settle();await viewport.focus()
  const r=await viewport.boundingBox(),x=r.x+40,y=r.y+40
  const before=await viewport.evaluate(e=>({x:e.scrollLeft,y:e.scrollTop}))
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+90,y+50,{steps:6});await page.mouse.up();await settle()
  const after=await viewport.evaluate(e=>({x:e.scrollLeft,y:e.scrollTop}));assert(Math.abs(after.x-before.x)>50)
  await page.mouse.move(x+150,y+80);await page.mouse.down({button:'middle'});await page.mouse.move(x+240,y+130);await page.waitForTimeout(160);await page.mouse.up({button:'middle'});await settle()
  const middle=await viewport.evaluate(e=>({x:e.scrollLeft,y:e.scrollTop}));assert(Math.abs(middle.x-after.x)>10)
  await graph.getByRole('button',{name:'框選工具',exact:true}).click()
 })
 await check('Search locates a hidden duty and reveals original ancestors',async()=>{await graph.getByRole('button',{name:'搜尋職掌',exact:true}).click();await graph.getByRole('textbox',{name:'搜尋全部部門與職掌'}).fill('現場維修、保養與改造執行');await page.keyboard.press('Enter');await settle();assert.equal(await graph.locator('.duty-mind-map__node--duty.is-selected').count(),1);assert((await graph.locator('.duty-mind-map__node--duty.is-selected').innerText()).includes('現場維修'));await graph.getByRole('button',{name:'關閉搜尋',exact:true}).click()})
 await check('F2 editing, undo and redo use existing history',async()=>{
  const selected=graph.locator('.duty-mind-map__node--duty.is-selected .duty-mind-map__node-title');await selected.focus();await page.keyboard.press('F2');const input=graph.getByRole('textbox',{name:'編輯職掌名稱'});await input.fill('組裝技術回饋與改善測試');await input.press('Enter');await settle();assert((await graph.locator('.duty-mind-map__node--duty.is-selected').innerText()).includes('組裝技術回饋與改善測試'));await viewport.focus();await page.keyboard.press('Control+z');await settle();assert((await graph.locator('.duty-mind-map__node--duty.is-selected').innerText()).includes('現場維修'));await page.keyboard.press('Control+y');await settle();assert((await graph.locator('.duty-mind-map__node--duty.is-selected').innerText()).includes('組裝技術回饋'))
 })
 await check('Enter inserts a sibling and Delete removes it',async()=>{await graph.locator('.duty-mind-map__node--duty.is-selected .duty-mind-map__node-title').focus();await page.keyboard.press('Enter');const input=graph.getByRole('textbox',{name:'編輯職掌名稱'});await input.fill('新職掌走讀測試');await input.press('Enter');await settle();assert((await graph.locator('.duty-mind-map__node--duty.is-selected').innerText()).includes('新職掌走讀測試'));await graph.locator('.duty-mind-map__node--duty.is-selected .duty-mind-map__node-title').focus();await page.keyboard.press('Delete');await settle();assert.equal(await graph.getByText('新職掌走讀測試',{exact:true}).count(),0)})
 await check('Save and reload retain renamed duties without temporary sibling',async()=>{
  await viewport.focus();await page.keyboard.press('Control+s')
  await page.waitForFunction(async()=>{const w=await(await fetch('/api/orgmaster/workspace')).json();const d=w.versions.find(v=>v.kind==='draft');if(!d)return false;const p=await(await fetch('/api/orgmaster/duty-map?versionId='+d.id)).json();return p.duties?.some(d=>d.title==='組裝技術回饋與改善測試')&&!p.duties?.some(d=>d.title==='新職掌走讀測試')})
  const draftId=await page.getByLabel('切換組織版本',{exact:true}).inputValue();await page.reload({waitUntil:'networkidle'});await page.getByLabel('切換組織版本',{exact:true}).selectOption(draftId);await graph.locator('.duty-mind-map__company').waitFor();await settle()
  await mapFilter(graph,'職掌顯示層級','details');await settle();assert.equal(await graph.getByText('組裝技術回饋與改善測試',{exact:true}).count(),1)
  await resetView()
 })
 await check('Native drag moves a group between departments and undo restores it',async()=>{
  await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const source=graph.locator('.duty-mind-map__node--group').first(), target=graph.locator('.duty-mind-map__node--department').last()
  const key=await source.getAttribute('data-duty-map-node'), previous=await source.getAttribute('data-parent-key'), parent=await target.getAttribute('data-duty-map-node')
  await source.dragTo(target);await settle();assert.equal(await graph.locator(`[data-duty-map-node="${key}"]`).getAttribute('data-parent-key'),parent)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await graph.locator(`[data-duty-map-node="${key}"]`).getAttribute('data-parent-key'),previous)
 })
 await check('All 155 nodes render without overlapping topic rectangles',async()=>{
  await mapFilter(graph,'職掌顯示層級','details');await settle()
  const overlaps=await graph.locator('[data-duty-map-node]').evaluateAll(es=>{const rs=es.map(e=>({key:e.dataset.dutyMapNode,r:e.getBoundingClientRect()})),hits=[];for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++){const a=rs[i].r,b=rs[j].r;if(a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1)hits.push([rs[i].key,rs[j].key])}return hits});assert.deepEqual(overlaps,[])
  await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle();const inside=await viewport.evaluate(e=>{const v=e.getBoundingClientRect();return [...e.querySelectorAll('[data-duty-map-node]')].every(n=>{const r=n.getBoundingClientRect();return r.left>=v.left&&r.right<=v.right&&r.top>=v.top&&r.bottom<=v.bottom})});assert(inside,'fit must include every topic even below 25 percent')
  await resetView()
 })
 await check('Renaming a wrapped CJK title preserves sibling spacing even if autosave refreshes during editing', async () => {
  const mixedTitle = '產品圖面、BOM與工程基線管理'
  const nextTitle = '超標準工程變更與技術風險評估'
  await mapFilter(graph,'職掌顯示層級','details')
  const topic = graph.getByRole('treeitem', { name: mixedTitle, exact: true }).locator('xpath=ancestor::*[@data-duty-map-node][1]')
  const key = await topic.getAttribute('data-duty-map-node')
  const topicNode = graph.locator(`[data-duty-map-node="${key}"]`)
  const titleButton = topicNode.locator('.duty-mind-map__node-title')
  const input = topicNode.getByRole('textbox', { name: '編輯職掌名稱' })
  const siblingTitle = graph.getByRole('treeitem', { name: nextTitle, exact: true })
  const siblingNode = siblingTitle.locator('xpath=ancestor::*[@data-duty-map-node][1]')
  const gap = () => siblingNode.evaluate((sibling, key) => {
    const root = sibling.closest('.duty-mind-map')
    const node = [...root.querySelectorAll('[data-duty-map-node]')].find(element => element.dataset.dutyMapNode === key)
    return sibling.getBoundingClientRect().top - node.getBoundingClientRect().bottom
  }, key)
  const startEditing = async () => { await titleButton.dblclick(); await input.waitFor() }
  const savedProjection = () => page.waitForResponse(response => response.request().method() === 'GET' &&
    response.url().includes('/api/orgmaster/duty-map?versionId=') && response.ok())
  await startEditing()
  const shorterSaved = savedProjection()
  await input.fill('圖面與基線管理')
  await input.press('Enter')
  await shorterSaved
  await settle()
  const refetch = savedProjection()
  await startEditing()
  await input.fill(mixedTitle)
  await input.press('Enter')
  await startEditing()
  await refetch
  await settle()
  await input.press('Escape')
  await settle()
  assert.equal(await titleButton.innerText(), mixedTitle)
  assert(await gap() >= 0, 'renamed topic overlapped the next title by ' + -(await gap()) + 'px')
  assert(await titleButton.evaluate(title => title.offsetHeight >= 44), 'mixed title must exercise real two-line wrapping')
  await page.screenshot({ path: join(evidence, 'rename-wrap-spacing.png') })
  await resetView()
 })
 await check('Chapter filter remains collapsed and opens beside marker',async()=>{const toggle=graph.getByRole('button',{name:'四部十二章篩選',exact:true});assert.equal(await toggle.getAttribute('aria-expanded'),'false');await toggle.click();assert(await graph.getByRole('navigation',{name:'四部十二章篩選'}).isVisible());await toggle.click()})
 const clipboardEvent = async (type,text='') => viewport.evaluate((element,{type,text})=>{const data=new DataTransfer();if(text)data.setData('text/plain',text);const event=new ClipboardEvent(type,{bubbles:true,cancelable:true,clipboardData:data});element.dispatchEvent(event);return {text:data.getData('text/plain'),prevented:event.defaultPrevented}}, {type,text})
 await check('Typing starts a title edit and Alt arrows reorder one history step',async()=>{
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const source=graph.locator('.duty-mind-map__node--group').first(), key=await source.getAttribute('data-duty-map-node'), parent=await source.getAttribute('data-parent-key'), original=await source.locator('.duty-mind-map__node-title').innerText()
  await source.locator('.duty-mind-map__node-title').click();await page.keyboard.type('AB');assert.equal(await graph.getByRole('textbox',{name:'編輯職掌名稱'}).inputValue(),'AB');await page.keyboard.press('Escape');await settle();assert.equal(await graph.locator(`[data-duty-map-node="${key}"] .duty-mind-map__node-title`).innerText(),original)
  await graph.locator(`[data-duty-map-node="${key}"] .duty-mind-map__node-title`).focus();await page.keyboard.press('Alt+ArrowDown');await settle();assert.notEqual(await graph.locator(`[data-parent-key="${parent}"]`).first().getAttribute('data-duty-map-node'),key)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await graph.locator(`[data-parent-key="${parent}"]`).first().getAttribute('data-duty-map-node'),key)
 })
 await check('Multi branch native drag and department side placement preserve undo',async()=>{
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const groups=graph.locator('.duty-mind-map__node--group'), first=groups.nth(0),second=groups.nth(1),keys=[await first.getAttribute('data-duty-map-node'),await second.getAttribute('data-duty-map-node')],parents=[await first.getAttribute('data-parent-key'),await second.getAttribute('data-parent-key')]
  await first.locator('.duty-mind-map__node-title').click();await second.locator('.duty-mind-map__node-title').click({modifiers:['Control']});const target=graph.locator('.duty-mind-map__node--department').last(),parent=await target.getAttribute('data-duty-map-node');await first.dragTo(target);await settle()
  for(const key of keys)assert.equal(await graph.locator(`[data-duty-map-node="${key}"]`).getAttribute('data-parent-key'),parent);assert.equal(await graph.locator('.duty-mind-map__node--group.is-selected').count(),2)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();for(let i=0;i<keys.length;i++)assert.equal(await graph.locator(`[data-duty-map-node="${keys[i]}"]`).getAttribute('data-parent-key'),parents[i])
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle();const dept=graph.locator('.duty-mind-map__node--department[data-side="left"]').first(), deptKey=await dept.getAttribute('data-duty-map-node');const from=await dept.boundingBox(),hub=await graph.locator('.duty-mind-map__company').boundingBox();await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(from.x+from.width/2+8,from.y+from.height/2,{steps:2});await page.mouse.move(hub.x+hub.width*.8,hub.y+hub.height/2,{steps:10});await page.mouse.up();await settle();assert.equal(await graph.locator(`[data-duty-map-node="${deptKey}"]`).getAttribute('data-side'),'right');await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await graph.locator(`[data-duty-map-node="${deptKey}"]`).getAttribute('data-side'),'left')
 })
 await check('Ctrl multi-select copies two complete branches and one undo removes the paste',async()=>{
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const groups=graph.locator('.duty-mind-map__node--group'), count=await groups.count()
  await groups.nth(0).locator('.duty-mind-map__node-title').click();await groups.nth(1).locator('.duty-mind-map__node-title').click({modifiers:['Control']})
  assert.equal(await graph.locator('.duty-mind-map__node--group.is-selected').count(),2)
  const copied=await clipboardEvent('copy');assert(copied.prevented&&copied.text.includes('\n\t'))
  await graph.locator('.duty-mind-map__node--department').last().locator('.duty-mind-map__node-title').click()
  await clipboardEvent('paste',copied.text);await settle();assert.equal(await groups.count(),count+2);assert.equal(await graph.locator('.duty-mind-map__node--group.is-selected').count(),2)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await groups.count(),count)
 })
 await check('Cut paste retains original IDs and moves both branches atomically',async()=>{
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const groups=graph.locator('.duty-mind-map__node--group'), source=groups.nth(0), second=groups.nth(1)
  const ids=[await source.getAttribute('data-duty-map-node'),await second.getAttribute('data-duty-map-node')], parents=[await source.getAttribute('data-parent-key'),await second.getAttribute('data-parent-key')]
  await source.locator('.duty-mind-map__node-title').click();await second.locator('.duty-mind-map__node-title').click({modifiers:['Control']});const cut=await clipboardEvent('cut')
  const target=graph.locator('.duty-mind-map__node--department').last(), parent=await target.getAttribute('data-duty-map-node');await target.locator('.duty-mind-map__node-title').click();await clipboardEvent('paste',cut.text);await settle()
  assert.equal(await groups.count(),33);for(const id of ids)assert.equal(await graph.locator(`[data-duty-map-node="${id}"]`).getAttribute('data-parent-key'),parent)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();for(let i=0;i<ids.length;i++)assert.equal(await graph.locator(`[data-duty-map-node="${ids[i]}"]`).getAttribute('data-parent-key'),parents[i])
 })
 await check('Tab-indented plain text pastes as a structured branch with one undo',async()=>{
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  await graph.locator('.duty-mind-map__node--department').last().locator('.duty-mind-map__node-title').click()
  await clipboardEvent('paste','改善管理測試\n\t回饋彙整測試\n\t改良驗證測試');await settle();assert.equal(await graph.locator('.duty-mind-map__node--group').count(),34);assert.equal(await graph.getByText('回饋彙整測試',{exact:true}).count(),1)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await graph.locator('.duty-mind-map__node--group').count(),33);assert.equal(await graph.getByText('改善管理測試',{exact:true}).count(),0)
 })
 await check('Pasting a duty beyond the existing 120-character contract leaves source unchanged',async()=>{
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const group=graph.locator('.duty-mind-map__node--group').first();await group.locator('.duty-mind-map__node-title').click();const before=await graph.locator('[data-duty-map-node]').count()
  await clipboardEvent('paste','測'.repeat(121));await settle();assert.equal(await graph.locator('[data-duty-map-node]').count(),before);assert((await graph.getByRole('alert').innerText()).includes('120'));await graph.getByRole('button',{name:'關閉編輯提示',exact:true}).click()
 })
 await check('Default pointer marquee selects branches and Space temporarily pans',async()=>{
  await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const groups=graph.locator('.duty-mind-map__node--group'), a=await groups.nth(0).boundingBox(),b=await groups.nth(1).boundingBox()
  await page.mouse.move(Math.min(a.x,b.x)-12,Math.min(a.y,b.y)-12);await page.mouse.down();await page.mouse.move(Math.max(a.x+a.width,b.x+b.width)+12,Math.max(a.y+a.height,b.y+b.height)+12,{steps:8});await page.mouse.up();await settle();assert.equal(await groups.nth(0).evaluate(e=>e.classList.contains('is-selected')),true);assert.equal(await groups.nth(1).evaluate(e=>e.classList.contains('is-selected')),true)
  await viewport.focus();const r=await viewport.boundingBox(),x=r.x+45,y=r.y+45,before=await viewport.evaluate(e=>e.scrollLeft);await page.keyboard.down('Space');await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+70,y+30,{steps:4});await page.mouse.up();await page.keyboard.up('Space');await settle();assert(Math.abs((await viewport.evaluate(e=>e.scrollLeft))-before)>30)
  await resetView()
 })
 await check('Full flywheel text, display preference, editing and drag survive save and reload',async()=>verifyFlywheelLabels(graph))
 await check('Five flywheels keep directed paths or internal cycles',async()=>{for(const [id,n] of [['flywheel-customer',4],['flywheel-knowledge',2],['flywheel-cost',3]]){await mapFilter(graph,'篩選成長飛輪',id);await settle();assert.equal(await graph.locator('.duty-mind-map__delivery').count(),n)}for(const id of ['flywheel-administration','flywheel-general-management']){await mapFilter(graph,'篩選成長飛輪',id);await settle();assert.equal(await graph.locator('.duty-mind-map__cycle').count(),1)}})
 await check('Relationship label edits, cubic handles and Escape keep directed IDs stable',async()=>{
  await resetView();await mapFilter(graph,'篩選成長飛輪','flywheel-knowledge');await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const label=graph.locator('.duty-mind-map__delivery').first(), id=await label.getAttribute('data-relationship-id')
  await label.dblclick();const input=graph.getByRole('textbox',{name:'編輯交付說明'});await input.fill('核定組裝圖示與水密性檢查測試');await input.press('Enter');await settle();assert.equal(await graph.locator('.duty-mind-map__delivery').count(),2);assert.equal(await label.getAttribute('aria-label'),'交付關係：核定組裝圖示與水密性檢查測試')
  const handle=graph.locator('[data-relationship-handle="control-1"]'), before=await graph.locator(`[data-relationship-path="${id}"]`).getAttribute('d'), box=await handle.boundingBox()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+65,box.y+box.height/2-35,{steps:6});await page.mouse.up();await settle();const after=await graph.locator(`[data-relationship-path="${id}"]`).getAttribute('d');assert.notEqual(after,before)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await graph.locator(`[data-relationship-path="${id}"]`).getAttribute('d'),before)
  await graph.locator(`[data-relationship-id="${id}"].duty-mind-map__delivery`).click();const cancelHandle=graph.locator('[data-relationship-handle="control-1"]'),r=await cancelHandle.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2+50,r.y+r.height/2+50,{steps:5});await page.keyboard.press('Escape');await page.mouse.up();await settle();assert.equal(await graph.locator(`[data-relationship-path="${id}"]`).getAttribute('d'),before)
 })
 await check('Relationship endpoint retarget keeps its identity and independent reverse path',async()=>{
  await resetView();await mapFilter(graph,'篩選成長飛輪','flywheel-knowledge');await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const label=graph.locator('.duty-mind-map__delivery').first();await label.click();const old=await label.getAttribute('title'),handle=graph.locator('[data-relationship-handle="to"]'),r=await handle.boundingBox(),target=graph.locator('.duty-mind-map__node--department').filter({hasText:'管理部'}),t=await target.boundingBox()
  await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(t.x+t.width/2,t.y+t.height/2,{steps:10});await page.mouse.up();await settle();assert((await label.getAttribute('title')).includes('→ 管理部'));assert.equal(await graph.locator('.duty-mind-map__delivery').count(),2)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await label.getAttribute('title'),old)
 })
 await check('Relationship label position survives save, reload and department filters',async()=>{
  const label=graph.locator('.duty-mind-map__delivery').first(),id=await label.getAttribute('data-relationship-id');await label.click();const box=await label.boundingBox()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+45,box.y+box.height/2+65,{steps:8});await page.mouse.up();await settle()
  await viewport.focus()
  const version=await page.getByLabel('切換組織版本',{exact:true}).inputValue(),started=Date.now()
  const completed=page.waitForResponse(response=>{if(response.request().method()!=='PUT'||!response.url().endsWith('/api/orgmaster/workspace/versions/'+encodeURIComponent(version))||response.request().timing().startTime<started||response.status()!==200)return false;return !!response.request().postDataJSON().document?.state?.dutyMap?.relationships.find(r=>r.id===id)?.geometry?.basis})
  await page.keyboard.press('Control+s');const reply=await completed,receipt=await reply.json(),saved=receipt.document.state.dutyMap.relationships.find(r=>r.id===id)
  assert(saved.geometry?.basis)
  await page.waitForFunction(async({version,id,saved})=>{const p=await(await fetch('/api/orgmaster/duty-map?versionId='+version)).json();return JSON.stringify(p.map?.relationships.find(r=>r.id===id))===JSON.stringify(saved)},{version,id,saved})
  await page.reload({waitUntil:'networkidle'});await page.getByLabel('切換組織版本',{exact:true}).selectOption(version);await graph.locator('.duty-mind-map__company').waitFor();await mapFilter(graph,'篩選成長飛輪','flywheel-knowledge');await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  const again=await page.evaluate(async({version,id})=>(await(await fetch('/api/orgmaster/duty-map?versionId='+version)).json()).map.relationships.find(r=>r.id===id),{version,id});assert.deepEqual(again,saved)
  await mapFilter(graph,'篩選部門',saved.fromDepartmentId);await settle();assert.equal(await graph.locator(`[data-relationship-id="${id}"].duty-mind-map__delivery`).count(),1);await resetView()
 })
 await check('Two-click relationship creation and deletion are independent undo steps',async()=>{
  await mapFilter(graph,'篩選成長飛輪','flywheel-knowledge');await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
  await graph.getByRole('button',{name:'新增飛輪關聯線',exact:true}).click();await graph.locator('.duty-mind-map__node--department').nth(0).locator('.duty-mind-map__node-title').click();await graph.locator('.duty-mind-map__node--department').last().locator('.duty-mind-map__node-title').click();await settle();assert.equal(await graph.locator('.duty-mind-map__delivery').count(),3)
  const added=graph.locator('.duty-mind-map__delivery').filter({hasText:'交付內容'});await added.click({button:'right'});await graph.getByRole('menuitem',{name:'刪除關係',exact:true}).click();await settle();assert.equal(await graph.locator('.duty-mind-map__delivery').count(),2)
  await viewport.focus();await page.keyboard.press('Control+z');await settle();assert.equal(await graph.locator('.duty-mind-map__delivery').count(),3);await page.keyboard.press('Control+z');await settle();assert.equal(await graph.locator('.duty-mind-map__delivery').count(),2)
 })
 await resetView();await graph.getByRole('button',{name:'全圖',exact:true}).click();await settle()
 await page.screenshot({path:join(evidence,'final-overview-1242.png')})
 await page.setViewportSize({width:650,height:700});await settle();await page.screenshot({path:join(evidence,'narrow-650.png')})
 await check('Narrow viewport keeps canvas and compact filter disclosure',async()=>{assert(await graph.locator('details.duty-mind-map__filters > summary').isVisible());assert((await viewport.boundingBox()).height>200)})
 await check('Relationship map opens a draft and persists a previewed move, title and description', async () => {
  const fixtureDraftId = await page.getByLabel('切換組織版本', { exact: true }).inputValue()
  const source = JSON.parse(await readFile(join(root, 'data/orgmaster-versions', fixtureDraftId + '.json'), 'utf8'))
  const entryRoot = join(root, 'draft-entry')
  await cp(join(root, 'dist'), join(entryRoot, 'dist'), { recursive: true })
  await mkdir(join(entryRoot, 'data'), { recursive: true })
  await writeFile(join(entryRoot, 'data/orgmaster-document.v7.json'), JSON.stringify({ ...source, kind: 'document' }))
  entryServer = createOrgmasterServer({ root: entryRoot, devIdentityEnabled: true, authRuntime: {
    configResult: { configured: false, missing: ['ORGMASTER_POSTGRES_URL'], reason: 'isolated draft entry check' },
  } })
  await new Promise(resolve => entryServer.listen(0, '127.0.0.1', resolve))
  const entryBase = 'http://127.0.0.1:' + entryServer.address().port
  const editContext = await browser.newContext({ viewport: { width: 1242, height: 667 } })
  editContext.setDefaultTimeout(12000)
  assert.equal((await editContext.request.post(entryBase + '/api/auth/development/session', {
    headers: { Origin: entryBase }, data: { profileId: 'administrator' },
  })).status(), 200)
  assert.equal((await editContext.request.get(entryBase + '/api/orgmaster/workspace')).status(), 200)
  page = await editContext.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(entryBase + '/?panels=duties&focus=duties&details=none&dutyView=map', { waitUntil: 'networkidle' })
  const map = page.locator('.duty-mind-map')
  const toolbar = map.locator('.duty-workspace-toolbar')
  const entry = toolbar.getByRole('button', { name: '草稿編輯', exact: true })
  await entry.waitFor()
  await check('Current map keeps clear and draft actions separate at all toolbar widths',async()=>verifyToolbarLayout(map,true))
  assert.equal((await toolbar.boundingBox()).height, 36)
  const currentId = await page.getByLabel('切換組織版本', { exact: true }).inputValue()
  await entry.click()
  const drawer = page.getByRole('dialog', { name: '組織方案' })
  const draftName = drawer.getByRole('textbox', { name: '草稿名稱' })
  assert(await draftName.evaluate(element => document.activeElement === element))
  await draftName.fill('畫布操作驗收草稿')
  await drawer.getByRole('button', { name: '建立', exact: true }).click()
  await drawer.waitFor({ state: 'hidden' })
  const draftId = await page.getByLabel('切換組織版本', { exact: true }).inputValue()
  assert.notEqual(draftId, currentId)
  const original = source.state.dutyMap.memberships[0]
  const originalGroup = source.state.dutyMap.groups.find(group => group.id === original.groupId)
  const target = source.state.dutyMap.groups.find(group => group.departmentId !== originalGroup.departmentId)
  const targetDepartment = source.state.departments.find(department => department.id === target.departmentId)
  const selectNode = (key) => map.locator(`[data-duty-map-node="${key}"]`)
  const duty = selectNode('duty:' + original.dutyId)
  const dutyTitle = duty.locator('.duty-mind-map__node-title')
  const destination = selectNode('group:' + target.id)
  const mapViewport = map.locator('.duty-mind-map__viewport')
  const camera = () => mapViewport.evaluate(surface => {
    const scene = surface.querySelector('.duty-mind-map__scene')
    const scale = new DOMMatrixReadOnly(getComputedStyle(scene).transform).a
    const hub = scene.querySelector('[data-duty-map-company]').getBoundingClientRect()
    const view = surface.getBoundingClientRect()
    return { x: hub.left + hub.width / 2 - view.left, y: hub.top + hub.height / 2 - view.top, scale }
  })
  const assertCameraPreserved = async (before, action) => {
    const after = await camera()
    assert.equal(after.scale, before.scale, action + ' changed zoom')
    assert(Math.abs(after.x - before.x) <= 2 && Math.abs(after.y - before.y) <= 2,
      action + ' shifted the canvas: ' + JSON.stringify({ before, after }))
  }
  await selectNode('group:' + original.groupId).locator('.duty-mind-map__fold').click()
  await map.getByRole('button', { name: '全圖', exact: true }).click()
  await settle()
  const dragOver = async (targetNode, ratio) => {
    const origin = await duty.boundingBox(), end = await targetNode.boundingBox()
    const x = end.x + end.width / 2, y = end.y + end.height * ratio
    await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 14 })
    await page.mouse.move(x + 1, y)
  }
  const siblingId = source.state.dutyMap.memberships.find(item => item.groupId === original.groupId && item.dutyId !== original.dutyId).dutyId
  const sibling = selectNode('duty:' + siblingId)
  const siblings = map.locator(`[data-parent-key="group:${original.groupId}"]`)
  const siblingKeys = () => siblings.evaluateAll(elements => elements.map(element => element.getAttribute('data-duty-map-node')))
  const initialOrder = await siblingKeys()
  await dragOver(sibling, 0.9)
  await map.locator('[data-drop-position=after]').waitFor()
  assert.equal(await sibling.getAttribute('data-drop-position'), 'after')
  await page.mouse.up()
  await settle()
  const reordered = await siblingKeys()
  assert.equal(reordered.indexOf('duty:' + original.dutyId), reordered.indexOf('duty:' + siblingId) + 1)
  await mapViewport.focus()
  await page.keyboard.press('Control+z')
  await settle()
  assert.deepEqual(await siblingKeys(), initialOrder)

  const move = async (capture) => {
    const before = await camera()
    await dragOver(destination, 0.5)
    const preview = map.locator('.duty-mind-map__drop-preview')
    await preview.waitFor()
    assert.equal(await destination.getAttribute('data-drop-position'), 'child')
    assert.equal(await preview.innerText(), '移入 ' + target.title + ' · 移至 ' + targetDepartment.name)
    await assertCameraPreserved(before, 'drag preview')
    if (capture) await page.screenshot({ path: join(evidence, 'draft-drop-preview.png') })
    await page.mouse.up()
    await settle()
    assert.equal(await duty.getAttribute('data-parent-key'), 'group:' + target.id)
    assert.equal(await preview.count(), 0)
    await assertCameraPreserved(before, 'drop')
  }
  const beforeMove = await camera()
  await move(true)
  await mapViewport.focus()
  await page.keyboard.press('Control+z')
  await settle()
  assert.equal(await duty.getAttribute('data-parent-key'), 'group:' + original.groupId)
  await assertCameraPreserved(beforeMove, 'undo')
  await mapFilter(map,'職掌顯示層級','details')
  await map.getByRole('button', { name: '全圖', exact: true }).click()
  await settle()
  await move(false)
  assert.equal(await map.getByLabel('職掌顯示層級', { exact: true }).inputValue(), 'details')

  await dutyTitle.dblclick()
  const titleInput = map.getByRole('textbox', { name: '編輯職掌名稱' })
  await titleInput.fill('畫布操作驗收職掌')
  await titleInput.press('Enter')
  await map.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
  await map.getByRole('button', { name: '編輯說明', exact: true }).click()
  const description = '第一行：確認工作責任。\n第二行：交接資料由草稿保存。'
  const descriptionInput = map.getByRole('textbox', { name: '編輯職掌說明' })
  await descriptionInput.fill(description)
  await map.getByRole('button', { name: '套用說明', exact: true }).click()
  assert.equal(await map.locator('.duty-mind-map__description').textContent(), description)
  await map.getByRole('button', { name: '關閉職掌明細', exact: true }).click()
  await mapViewport.focus()
  await page.keyboard.press('Control+z')
  await map.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
  assert.notEqual(await map.locator('.duty-mind-map__description').textContent(), description)
  await map.getByRole('button', { name: '關閉職掌明細', exact: true }).click()
  await mapViewport.focus()
  await page.keyboard.press('Control+y')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(async ({ draftId, dutyId, targetId, description }) => {
    const projection = await (await fetch('/api/orgmaster/duty-map?versionId=' + draftId)).json()
    const duty = projection.duties?.find(item => item.id === dutyId)
    return duty?.title === '畫布操作驗收職掌' && duty.description === description &&
      projection.map.memberships.some(item => item.dutyId === dutyId && item.groupId === targetId)
  }, { draftId, dutyId: original.dutyId, targetId: target.id, description })
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.getByLabel('切換組織版本', { exact: true }).inputValue(), draftId)
  await mapFilter(map,'職掌顯示層級','details')
  assert.equal(await dutyTitle.textContent(), '畫布操作驗收職掌')
  assert.equal(await duty.getAttribute('data-parent-key'), 'group:' + target.id)
  const draftRead = await editContext.request.get(entryBase + '/api/orgmaster/duty-map?versionId=' + draftId)
  assert.equal((await draftRead.json()).duties.find(item => item.id === original.dutyId).description, description)
  const currentRead = await editContext.request.get(entryBase + '/api/orgmaster/duty-map?versionId=' + currentId)
  const unchanged = await currentRead.json()
  assert.equal(unchanged.duties.find(item => item.id === original.dutyId).title, source.state.duties.find(item => item.id === original.dutyId).title)
  assert.equal(unchanged.map.memberships.find(item => item.dutyId === original.dutyId).groupId, original.groupId)
  await editContext.close()
 })
 assert.deepEqual(errors,[])
 const clientEntry=(await readFile(join(project,'dist/index.html'),'utf8')).match(/src="([^"]+\.js)"/)?.[1]
 await writeFile(join(evidence,'result.json'),JSON.stringify({kind:'RD_LOCAL_SYNTHETIC_CANVAS',generatedAt:new Date().toISOString(),clientEntry,checks,writes,pageErrors:errors},null,2))
 console.log(JSON.stringify({result:'PASS',checks:checks.length,evidence}))
} catch(error) {
 if(page&&!page.isClosed()){await page.screenshot({path:join(evidence,'failure.png'),fullPage:true});await writeFile(join(evidence,'failure.txt'),await page.locator('body').innerText())}
 await writeFile(join(evidence,'failure.json'),JSON.stringify({checks,error:String(error),writes,pageErrors:errors},null,2));throw error
} finally {
 await browser?.close()
 if(entryServer) await new Promise(resolve=>{entryServer.close(resolve);entryServer.closeAllConnections()})
 if(server) await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
 assert(root.startsWith(tempBase+sep)); await rm(root,{recursive:true,force:true})
}
