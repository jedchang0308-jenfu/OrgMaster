import {canonicalize} from './dev012-owner-release-runtime.mjs'
function fail(){throw Object.assign(new Error('UNSEALED_CANDIDATE_CLEANUP_INVALID'),{code:'UNSEALED_CANDIDATE_CLEANUP_INVALID'})}

const TEMPLATE_FIELDS = ['containers','executionEnvironment','maxInstanceRequestConcurrency','scaling','serviceAccount','timeout','vpcAccess','volumes']
const revisionName = value => String(value ?? '').split('/').at(-1)
const readyState = revision => revision?.conditions?.find(row => row.type === 'Ready')?.state
const same = (left,right) => canonicalize(left) === canonicalize(right)

function releaseOrigin(container,name) {
  const matches=(container?.env??[]).filter(row=>row?.name===name)
  if(matches.length!==1||typeof matches[0].value!=='string')fail()
  return matches[0]
}

function expectedRecoveryTemplate({before,previousRevision,candidateRevisionData,tag,recoveryRevision,candidateRevision,candidateImage,candidateOrigin,profile}) {
  const current=before.template, currentContainers=current?.containers
  const previousContainers=previousRevision?.containers, candidateContainers=candidateRevisionData?.containers
  if(!current||!Array.isArray(currentContainers)||!Array.isArray(previousContainers)||!Array.isArray(candidateContainers)||
    ![candidateRevision,recoveryRevision].includes(current.revision)||
    ![candidateRevision,recoveryRevision].includes(revisionName(before.latestCreatedRevision))||
    readyState(previousRevision)!=='CONDITION_SUCCEEDED')fail()
  const appName=profile.runtime?.containerName, proxyName=profile.runtime?.cloudSqlProxyContainer
  const app=currentContainers.find(row=>row.name===appName), candidateApp=candidateContainers.find(row=>row.name===appName)
  const previousApp=previousContainers.find(row=>row.name===appName), currentProxy=currentContainers.find(row=>row.name===proxyName)
  const candidateProxy=candidateContainers.find(row=>row.name===proxyName)
  if(currentContainers.length!==2||candidateContainers.length!==2||previousContainers.length!==2||
    !app||!candidateApp||!previousApp||!currentProxy||!candidateProxy||app.image!==candidateImage||
    candidateApp.image!==candidateImage)fail()
  const originName=profile.environment?.candidateOriginEnvironmentName
  const candidateEnv=releaseOrigin(candidateApp,originName)
  if(candidateEnv.value!==candidateOrigin)fail()
  if(current.revision===candidateRevision){
    const templateEnv=releaseOrigin(app,originName)
    if(templateEnv.value!==candidateOrigin)fail()
    const templateVsRevision=structuredClone(candidateContainers)
    templateVsRevision.find(row=>row.name===proxyName).image=currentProxy.image
    if(!same(currentContainers,templateVsRevision))fail()
  }else{
    const templateVsPrevious=structuredClone(previousContainers)
    templateVsPrevious.find(row=>row.name===proxyName).image=currentProxy.image
    if(!same(currentContainers,templateVsPrevious))fail()
  }
  const expectedCandidate=structuredClone(candidateContainers)
  const expectedApp=expectedCandidate.find(row=>row.name===appName)
  expectedApp.image=previousApp.image
  const priorOrigin=(previousApp.env??[]).filter(row=>row?.name===originName)
  if(priorOrigin.length>1)fail()
  expectedApp.env=(expectedApp.env??[]).filter(row=>row?.name!==originName)
  if(priorOrigin.length)expectedApp.env.push(priorOrigin[0])
  expectedApp.env.sort((a,b)=>a.name.localeCompare(b.name))
  const normalizedPrevious=structuredClone(previousContainers)
  normalizedPrevious.find(row=>row.name===appName).env=(normalizedPrevious.find(row=>row.name===appName).env??[]).sort((a,b)=>a.name.localeCompare(b.name))
  if(!same(expectedCandidate,normalizedPrevious))fail()
  for(const field of TEMPLATE_FIELDS.filter(field=>field!=='containers')){
    if(Object.hasOwn(current,field)!==Object.hasOwn(previousRevision,field)||
      !same(current[field]??null,previousRevision[field]??null))fail()
  }
  const template={revision:recoveryRevision}
  for(const field of TEMPLATE_FIELDS){
    if(Object.hasOwn(current,field))template[field]=previousRevision[field]
  }
  if(!Object.hasOwn(template,'containers'))fail()
  return template
}

/** Read-only proof for a failed candidate that was created before its tag receipt. */
export async function inspectUnsealedCandidateTemplate({transport,profile,tag,candidateRevision,previousRevision,candidateImage,candidateOrigin,recoveryRevision}) {
  if(!/^candidate-[a-f0-9]{12}$/u.test(tag??'')||candidateRevision!==profile.target.serviceName+'-'+tag.slice(10)||
    !previousRevision||previousRevision===candidateRevision||!/^.+@sha256:[a-f0-9]{64}$/u.test(candidateImage??'')||
    typeof candidateOrigin!=='string'||recoveryRevision!==profile.target.serviceName+'-recover-'+tag.slice(-10))fail()
  const before=await transport.getService(profile)
  const serviceName='projects/'+profile.target.projectId+'/locations/'+profile.target.region+'/services/'+profile.target.serviceName
  if(before.name!==serviceName||!before.etag||before.generation==null||
    (before.reconciling!==true&&String(before.generation)!==String(before.observedGeneration))||
    !Array.isArray(before.traffic)||!Array.isArray(before.trafficStatuses)||before.traffic.length!==1||before.trafficStatuses.length!==1||
    before.traffic.some(row=>row.tag)||before.trafficStatuses.some(row=>row.tag))fail()
  const active=transport.effectiveRevision(before)
  const configured=before.traffic[0],observed=before.trafficStatuses[0]
  if(active!==previousRevision||configured.revision!==previousRevision||Number(configured.percent)!==100||
    observed.revision!==previousRevision||Number(observed.percent)!==100)fail()
  const [failed,previous]=await Promise.all([transport.getRevision(profile,candidateRevision),transport.getRevision(profile,previousRevision)])
  if(revisionName(failed.name)!==candidateRevision||readyState(failed)!=='CONDITION_FAILED')fail()
  const origin=transport.candidateOrigin(profile,tag)
  if(origin!==candidateOrigin)fail()
  const template=expectedRecoveryTemplate({before,previousRevision:previous,candidateRevisionData:failed,tag,recoveryRevision,candidateRevision,
    candidateImage,candidateOrigin,profile})
  return {before,previous,failed,template,active,recoveryRevision,phase:before.reconciling===true?'RESTORE_PENDING':
    before.terminalCondition?.state==='CONDITION_FAILED'?'NEEDS_RESTORE':
      before.terminalCondition?.state==='CONDITION_SUCCEEDED'&&before.template?.revision===recoveryRevision?'RESTORED':'INVALID'}
}

async function restoreFailedCandidateTemplate({transport,profile,tag,candidateRevision,previousRevision,candidateImage,candidateOrigin,recoveryRevision,deadlineAt}) {
  if(!Number.isFinite(Date.parse(deadlineAt))||Date.now()>=Date.parse(deadlineAt))fail()
  const plan=await inspectUnsealedCandidateTemplate({transport,profile,tag,candidateRevision,previousRevision,candidateImage,candidateOrigin,recoveryRevision})
  if(plan.phase==='INVALID')fail()
  let operationRef=null,after=plan.before
  if(plan.phase==='NEEDS_RESTORE'){
    const result=await transport.patchService(profile,{name:plan.before.name,etag:plan.before.etag,template:plan.template},'template',deadlineAt)
    operationRef=result.operationRef;after=await transport.getService(profile)
  } else if(plan.phase==='RESTORE_PENDING') {
    while(Date.now()<Date.parse(deadlineAt)){
      after=await transport.getService(profile)
      if(after.reconciling!==true)break
      await new Promise(resolve=>setTimeout(resolve,1000))
    }
  }
  transport.assertServiceSettled(after,'UNSEALED_CANDIDATE_CLEANUP_INVALID')
  if(after.template?.revision!==recoveryRevision||!same(after.template,plan.template)||
    transport.effectiveRevision(after)!==previousRevision||canonicalize(after.traffic)!==canonicalize(plan.before.traffic)||
    after.traffic?.some(row=>row.tag)||after.trafficStatuses?.some(row=>row.tag)||
    revisionName(after.latestCreatedRevision)!==recoveryRevision)fail()
  const recovered=await transport.getRevision(profile,recoveryRevision)
  const previousApp=plan.previous.containers?.find(row=>row.name===profile.runtime.containerName)
  const recoveredApp=recovered.containers?.find(row=>row.name===profile.runtime.containerName)
  if(readyState(recovered)!=='CONDITION_SUCCEEDED'||recoveredApp?.image!==previousApp?.image)fail()
  return {changed:plan.phase!=='RESTORED',service:after,revision:recoveryRevision,operationRef,
    failedRevision:candidateRevision,previousRevision}
}
/** Cleanup only an exact deterministic zero-traffic unsealed candidate. A
 * missing status projection must not hide a configured failed candidate. */
export async function cleanupUnsealedCandidateTag({transport,profile,tag,candidateRevision,allowedActiveRevisions,deadlineAt,
  previousRevision=null,candidateImage=null,candidateOrigin=null,recoveryRevision=null}) {
  if(!Number.isFinite(Date.parse(deadlineAt))||Date.now()>=Date.parse(deadlineAt)
    ||!Array.isArray(allowedActiveRevisions)||!allowedActiveRevisions.length
    ||allowedActiveRevisions.includes(candidateRevision)
    ||!/^candidate-[a-f0-9]{12}$/u.test(tag??'') || candidateRevision!==profile.target.serviceName+'-'+tag.slice(10))fail()
  const before=await transport.getService(profile)
  if(before.name!=='projects/'+profile.target.projectId+'/locations/'+profile.target.region+'/services/'+profile.target.serviceName
    ||!before.etag||before.generation==null||String(before.generation)!==String(before.observedGeneration)
    ||!Array.isArray(before.traffic)||!Array.isArray(before.trafficStatuses))fail()
  const active=transport.effectiveRevision(before)
  if(!allowedActiveRevisions.includes(active))fail()
  const configured=before.traffic.filter(row=>row.tag), observed=before.trafficStatuses.filter(row=>row.tag)
  const matches=row=>row.tag===tag && row.revision===candidateRevision && Number(row.percent??0)===0 && row.latestRevision!==true
  if(!configured.length){
    if(observed.length)fail()
    if(previousRevision&&candidateImage&&candidateOrigin&&recoveryRevision){
      const failedTemplate=before.terminalCondition?.state==='CONDITION_FAILED'||
        before.template?.revision===recoveryRevision||revisionName(before.latestCreatedRevision)===candidateRevision
      if(failedTemplate){
        if(!allowedActiveRevisions.includes(previousRevision))fail()
        const restored=await restoreFailedCandidateTemplate({transport,profile,tag,candidateRevision,previousRevision,candidateImage,
          candidateOrigin,recoveryRevision,deadlineAt})
        return {changed:restored.changed,service:restored.service,templateRecovery:restored}
      }
    }
    if(before.reconciling===true)fail()
    transport.assertServiceSettled(before,'UNSEALED_CANDIDATE_CLEANUP_INVALID')
    return {changed:false,service:before}
  }
  if(before.reconciling===true||!['CONDITION_SUCCEEDED','CONDITION_FAILED'].includes(before.terminalCondition?.state))fail()
  if(configured.length!==1||!matches(configured[0])||observed.length>1||observed.some(row=>!matches(row))
    ||before.traffic.length!==2||before.trafficStatuses.length!==1+observed.length)fail()
  if(before.terminalCondition.state==='CONDITION_FAILED'){
    const candidate=await transport.getRevision(profile,candidateRevision)
    if(candidate.conditions?.find(row=>row.type==='Ready')?.state!=='CONDITION_FAILED')fail()
  }
  const traffic=before.traffic.filter(row=>!row.tag)
  const patch=await transport.patchService(profile,{name:before.name,etag:before.etag,traffic},'traffic',deadlineAt)
  const after=await transport.getService(profile)
  transport.assertServiceSettled(after,'UNSEALED_CANDIDATE_CLEANUP_INVALID')
  if(after.traffic?.some(row=>row.tag)||after.trafficStatuses?.some(row=>row.tag)
    ||canonicalize(after.traffic)!==canonicalize(traffic)||transport.effectiveRevision(after)!==active)fail()
  return {changed:true,service:after,providerOperationRef:patch.operationRef}
}
