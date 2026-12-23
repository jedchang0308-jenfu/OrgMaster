import { GoogleAuth } from 'google-auth-library'
import { publicationSnapshotHash } from '../src/governance/commands'
import type { GovernanceActorContext } from '../src/governance/types'
import { ApplicationEntitlementError } from './applicationEntitlementCommon'
import { validateAndNormalizeFinancialCatalogRelease } from './financialCatalogReleaseStore'
import { assertStagingCatalogTarget } from './stagingFinancialCatalogGate'

const ORIGIN = 'https://jf-fms-stg-1055054506544.asia-east1.run.app'
const PATH = '/api/internal/staging/fms-catalog/v1/'
const nativeId = /^fms-catalog-[a-f0-9]{64}$/u
const BASELINE_ROLES = '47be5bb3e340afd775a200f3f792c85078fdbef3e3bed1ea41a4f8d910857e05'
export const operationUuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u
function unavailable(): never { throw new ApplicationEntitlementError('FINANCIAL_CATALOG_UNAVAILABLE') }


// Only the pinned owner response reaches this parser. No uploaded artifacts or peer URLs.
export function verifyStagingCatalogReceipt(value: unknown, operationId: string, actor: GovernanceActorContext) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).sort().join(',') !== 'operationId,publishReceiptId,receiptBodySha256,release') unavailable()
  const { operationId: issued, publishReceiptId, receiptBodySha256, release } = value as Record<string, unknown>
  if (!operationUuid.test(operationId) || issued !== operationId || typeof publishReceiptId !== 'string' ||
    !/^[a-f0-9]{64}$/.test(publishReceiptId) || typeof receiptBodySha256 !== 'string' ||
    receiptBodySha256 !== publicationSnapshotHash({ operationId, publishReceiptId, release })) unavailable()
  const catalog = validateAndNormalizeFinancialCatalogRelease(release, actor)
  const artifact = JSON.parse((release as { artifactUtf8: string }).artifactUtf8)
  if (catalog.registryVersion !== 'fms.configuration.registry.v1' ||
    publicationSnapshotHash(artifact.roles) !== BASELINE_ROLES ||
    !catalog.catalogVersion.startsWith('financial-management-system.catalog.') ||
    !nativeId.test(catalog.catalogVersion.slice('financial-management-system.catalog.'.length)) ||
    !nativeId.test(catalog.sourceDraftId ?? '') || catalog.sourceDraftRevision !== 0) unavailable()
  return { operationId, publishReceiptId, receiptBodySha256, catalog }
}

async function callOwner(path:'preview'|'confirm'|'readback', body:object) {
  assertStagingCatalogTarget()
  const signal = AbortSignal.timeout(8000)
  try {
    const token = await Promise.race([
      new GoogleAuth().getIdTokenClient(ORIGIN).then(client => client.getRequestHeaders(ORIGIN))
        .then(headers => headers.get('authorization')),
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    ])
    if (!token || signal.aborted) unavailable()
    // Cloud Run consumes X-Serverless-Authorization. The owner checks the original OIDC JWT.
    const response = await fetch(ORIGIN + PATH + path, { method:'POST', cache:'no-store', redirect:'error', signal,
      headers: { Authorization: token, 'X-Serverless-Authorization': token, 'Content-Type':'application/json' },
      body: JSON.stringify(body) })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) unavailable()
    const reader = response.body?.getReader()
    if (!reader) unavailable()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 64 * 1024) { await reader.cancel(); unavailable() }
        chunks.push(chunk.value)
      }
    } finally { reader.releaseLock() }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch { return unavailable() }
}

export async function previewStagingCatalog(identity:object) {
  const result = await callOwner('preview', identity)
  if (!result || Object.keys(result).sort().join(',')!=='contentSha256,operationId,roles' ||
    typeof result.operationId!=='string' || !operationUuid.test(result.operationId) ||
    typeof result.contentSha256!=='string' || !/^[a-f0-9]{64}$/.test(result.contentSha256) ||
    !Array.isArray(result.roles) || publicationSnapshotHash(result.roles)!==BASELINE_ROLES) unavailable()
  return result as { operationId:string; contentSha256:string; roles:{stableRoleId:string;displayName:string}[] }
}
export async function confirmStagingCatalog(identity:object, operationId:string, contentSha256:string, actor:GovernanceActorContext) {
  const issued = verifyStagingCatalogReceipt(await callOwner('confirm',{...identity,operationId,contentSha256}),operationId,actor)
  const receipt = verifyStagingCatalogReceipt(await callOwner('readback',{...identity,operationId}),operationId,actor)
  if (issued.receiptBodySha256!==receipt.receiptBodySha256 || receipt.catalog.contentSha256!==contentSha256) unavailable()
  return receipt
}
