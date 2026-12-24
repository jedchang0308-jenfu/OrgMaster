import { describe, expect, it, beforeEach } from 'vitest'
import { canonicalizeEditorDocument } from './canonicalize'
import { collectManagementMethodHeadings, hasUsefulManagementMethodChapterNavigation, managementMethodHeadingId } from './headings'
import type { EditorDocumentV1 } from './types'
import { JSDOM } from 'jsdom'
import { sanitizeGoogleDocsHtml, plainTextDocument } from './pasteSanitizer'
import { collectMediaIds, validateEditorDocument, validateEditorSemantics } from './schema'

// canonicalize
describe('management method canonicalization', () => {
  it('normalizes key order, undefined attrs and color casing without changing content order', () => {
    const document = { type: 'doc' as const, content: [{ type: 'paragraph' as const, attrs: { z: 1, color: '#AABBCC', ignored: undefined }, content: [{ type: 'text' as const, text: '第一行', marks: [{ type: 'textStyle' as const, attrs: { color: '#AABBCC' } }, { type: 'bold' as const }] }] }] }
    const normalized = canonicalizeEditorDocument(document)
    expect(normalized.content[0].attrs).toEqual({ color: '#aabbcc', z: 1 })
    expect(normalized.content[0].content?.[0].marks?.map((mark) => mark.type)).toEqual(['bold', 'textStyle'])
    expect(normalized.content[0].content?.[0].marks?.[1].attrs?.color).toBe('#aabbcc')
  })
})

// headings
describe('management method headings', () => {
  it('collects only authored non-empty headings in document order', () => {
    const document: EditorDocumentV1 = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '前言' }] },
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '原則' }] },
        {
          type: 'heading',
          attrs: { level: 3 },
          content: [
            { type: 'text', text: '例外', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' 處理' },
          ],
        },
        { type: 'heading', attrs: { level: 2 }, content: [] },
      ],
    }

    expect(collectManagementMethodHeadings(document)).toEqual([
      { id: 'management-method-heading-1', level: 1, text: '原則' },
      { id: 'management-method-heading-2', level: 3, text: '例外 處理' },
    ])
  })

  it('does not show chapter navigation for a short one-heading document', () => {
    expect(hasUsefulManagementMethodChapterNavigation([
      { id: managementMethodHeadingId(0), level: 1, text: '原則' },
    ])).toBe(false)
    expect(hasUsefulManagementMethodChapterNavigation([
      { id: managementMethodHeadingId(0), level: 1, text: '原則' },
      { id: managementMethodHeadingId(1), level: 2, text: '例外' },
    ])).toBe(true)
  })
})

// pasteSanitizer
describe('Google Docs paste sanitizer', () => {
  beforeEach(() => { const dom = new JSDOM('<!doctype html><body></body>'); Object.assign(globalThis, { DOMParser: dom.window.DOMParser, Element: dom.window.Element }) })
  it('keeps heading, table and safe link while reporting remote image', () => {
    const result = sanitizeGoogleDocsHtml('<h2>標題</h2><p><a href="https://example.com">連結</a><script>alert(1)</script></p><table><tr><th>A</th><td>B</td></tr></table><img src="https://example.com/x.png">')
    expect(result.document.content.map((node) => node.type)).toEqual(['heading', 'paragraph', 'table'])
    expect(result.remoteImages).toEqual(['https://example.com/x.png'])
    expect(JSON.stringify(result.document)).not.toContain('script')
  })
})

// schema
describe('management method editor schema', () => {
  it('accepts free rich text and collects media references', () => {
    const document = { type: 'doc' as const, content: [{ type: 'heading' as const, attrs: { level: 2 }, content: [{ type: 'text' as const, text: '原則' }] }, { type: 'methodImage' as const, attrs: { mediaId: 'media-1', altText: '圖' } }] }
    expect(validateEditorDocument(document).ok).toBe(true)
    expect(validateEditorSemantics(document)).toEqual([])
    expect(collectMediaIds(document)).toEqual(['media-1'])
  })
  it('rejects unsafe links and unsupported heading levels', () => {
    const document = { type: 'doc' as const, content: [{ type: 'heading' as const, attrs: { level: 4 }, content: [] }, { type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'x', marks: [{ type: 'link' as const, attrs: { href: 'javascript:alert(1)' } }] }] }] }
    expect(validateEditorSemantics(document).length).toBe(2)
    expect(plainTextDocument('a\nb').content).toHaveLength(2)
  })
})
