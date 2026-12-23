// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { test, expect, vi } from 'vitest'
import StagingFinancialCatalog from './StagingFinancialCatalog'

test('preview renders six roles and only an explicit second click confirms the bound five fields',async()=>{
  const node=document.createElement('div')
  const root=createRoot(node)
  const proof={operationId:'operation',contentSha256:'hash',expectedGovernanceRevision:'g',expectedOrganizationRevision:'o',previewHash:'p'}
  const roles=Array.from({length:6},(_,i)=>({stableRoleId:String(i),displayName:'角色'+i,capabilityIds:['test']}))
  const send=vi.fn().mockResolvedValueOnce(Response.json({...proof,roles}))
    .mockResolvedValueOnce(Response.json({...proof,assignmentVersion:'version'}))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  vi.stubGlobal('fetch',send)
  try {
    await act(async()=>root.render(<StagingFinancialCatalog/>))
    expect(send).not.toHaveBeenCalled()
    await act(async()=>node.querySelector('button')!.click())
    expect(send).toHaveBeenCalledOnce()
    expect(node.querySelectorAll('summary')).toHaveLength(6)
    expect(send.mock.calls[0][1].body).toBe('{}')
    await act(async()=>node.querySelector('button')!.click())
    expect(send.mock.calls[1][0]).toMatch(/staging-first\/activate$/)
    expect(JSON.parse(send.mock.calls[1][1].body)).toEqual(proof)
    expect(node.querySelector('button')).toBeNull()
    expect(node.textContent).toContain('已採用')
  } finally {
    await act(async()=>root.unmount())
    vi.unstubAllGlobals()
  }
})
