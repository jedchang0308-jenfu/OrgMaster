import { useEffect, useRef, useState } from 'react'
import { Maximize2, HeartHandshake, X } from 'lucide-react'
import { WorkspacePortal } from './workspace/WorkspaceOverlayHosts'

export function CompanySpirit({ companyName }: { companyName: string }) {
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [open])
  return <>
    <section className="company-spirit" aria-label="職掌精神">
      <div className="company-spirit-quote"><HeartHandshake size={19} aria-hidden="true" /><span className="company-spirit-lines"><span>做好自己的工作，</span><span>幫助別人把工作做得更好，</span><span>讓下一次比這一次更好。</span></span></div>
      <button type="button" aria-label="展開職掌精神" title="展開職掌精神" aria-haspopup="dialog" onClick={() => setOpen(true)}><Maximize2 size={14} aria-hidden="true" /></button>
    </section>
    {open && <WorkspacePortal scope="global"><dialog ref={dialog} className="company-spirit-dialog" aria-label={companyName + '・職掌精神'} onClose={() => setOpen(false)} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
      <header><strong>{companyName}・職掌精神</strong><button type="button" aria-label="關閉" onClick={() => dialog.current?.close()}><X size={18} /></button></header>
      <p>做好自己的工作，幫助別人把工作做得更好，讓下一次比這一次更好。</p>
      <h3>我們共同的工作態度</h3>
      <dl><dt>主動銜接</dt><dd>發現問題，主動告知並確認對方收到資訊。</dd><dt>彼此補位</dt><dd>看見同仁需要，主動提供能力所及的協助。</dd><dt>共同成就</dt><dd>關心下一位同仁能否用我的成果順利完成工作。</dd><dt>持續改善</dt><dd>分享經驗，讓下一次工作更好。</dd></dl>
      <h3>主管對同仁的三項承諾</h3>
      <ul><li>不因你提出問題，就指定你負責解決。</li><li>不因你協助一次，就要求你永久接手。</li><li>跨部門補位時，主管會協調工作優先順序與負荷。</li></ul>
    </dialog></WorkspacePortal>}
  </>
}
