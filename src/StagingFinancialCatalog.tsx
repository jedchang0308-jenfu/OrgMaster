import { useState } from 'react'

const endpoint = '/api/orgmaster/governance/applications/financial-management-system/catalog/staging-first/'
type Preview = {
  operationId: string
  roles: { stableRoleId: string; displayName: string; capabilityIds: string[] }[]
  contentSha256: string
  previewHash: string
  expectedGovernanceRevision: string
  expectedOrganizationRevision: string
}

export default function StagingFinancialCatalog() {
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState(false)

  async function submit() {
    setBusy(true)
    setMessage('')
    const { roles, ...body } = preview ?? { roles: [] }
    try {
      const response = await fetch(endpoint + (preview ? 'activate' : 'preview'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), credentials: 'same-origin', redirect: 'error',
      })
      if (!response.ok) throw new Error()
      const result = await response.json()
      if (preview) {
        if (result.operationId !== preview.operationId || result.contentSha256 !== preview.contentSha256 || !result.assignmentVersion) throw new Error()
        setDone(true)
        setMessage('已採用角色目錄，本次沒有授予任何人財務權限。')
      } else {
        if (!Array.isArray(result.roles) || result.roles.length !== 6) throw new Error()
        setPreview(result)
      }
    } catch {
      setMessage(preview ? '無法確認採用結果。請保留此畫面並由管理者核對發行紀錄。'
        : '無法預覽。請確認尚未採用，並於重新登入 Google 後五分鐘內從平台進入組織管理。')
    } finally { setBusy(false) }
  }

  return <main style={{ maxWidth: 680, margin: '0 auto', padding: 24, height: '100dvh', overflow: 'auto' }}>
    <p>測試環境 · JF-FMS</p>
    <h1>首次採用財務角色目錄</h1>
    <p>僅限指定的平台超級管理員本人。只會新增六個角色的定義，既有人員任用維持不變。採用後此操作即失效。</p>
    {preview && <>
      {preview.roles.map(role => <details key={role.stableRoleId} style={{ padding: '10px 0' }}>
        <summary>{role.displayName}（{role.capabilityIds.length} 項權限）</summary>
        <ul>{role.capabilityIds.map(key => <li key={key}>{key}</li>)}</ul>
      </details>)}
      <p style={{ overflowWrap: 'anywhere' }}>目錄 SHA-256<br /><code>{preview.contentSha256}</code></p>
      <p>操作編號 {preview.operationId}</p>
    </>}
    <p role="status">{message}</p>
    {!done && <button type="button" disabled={busy || !!(message && preview)} onClick={submit}
      style={{ padding: '12px 18px', background: '#066970', border: 0, borderRadius: 8, color: 'white' }}>
      {busy ? '處理中…' : preview ? '確認採用這六個角色' : '預覽六個角色'}
    </button>}
    <p><a href="/">返回組織管理</a></p>
  </main>
}
