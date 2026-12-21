import { Node, mergeAttributes, type Editor } from '@tiptap/core'
import { Color } from '@tiptap/extension-color'
import { FileHandler } from '@tiptap/extension-file-handler'
import { Link } from '@tiptap/extension-link'
import { TableKit } from '@tiptap/extension-table'
import { TextStyle } from '@tiptap/extension-text-style'
import { Underline } from '@tiptap/extension-underline'
import StarterKit from '@tiptap/starter-kit'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { ManagementMethodImageNodeView } from '../components/managementMethods/ManagementMethodImageNodeView'

interface MethodImageOptions {
  methodId: string
  previewFor: (mediaId: string) => string | null
  snapshotImageUrl?: (mediaId: string) => string
}

export const MethodImage = Node.create<MethodImageOptions>({
  name: 'methodImage',
  group: 'block',
  atom: true,
  draggable: true,
  addOptions() { return { methodId: '', previewFor: () => null } },
  addAttributes() { return { mediaId: { default: null }, altText: { default: '' }, caption: { default: '' }, width: { default: null } } },
  parseHTML() { return [{ tag: 'figure[data-method-image]' }] },
  renderHTML({ HTMLAttributes }) { return ['figure', mergeAttributes(HTMLAttributes, { 'data-method-image': 'true' }), ['img', { alt: HTMLAttributes.altText ?? '' }], ['figcaption', {}, HTMLAttributes.caption ?? '']] },
  addNodeView() {
    const snapshotUrl = this.options.snapshotImageUrl
    if (!snapshotUrl) return ReactNodeViewRenderer(ManagementMethodImageNodeView)
    return ({ node }) => {
      const dom = document.createElement('figure')
      const image = document.createElement('img')
      image.src = snapshotUrl(String(node.attrs.mediaId))
      image.alt = String(node.attrs.altText ?? '')
      image.style.maxWidth = '100%'
      if (typeof node.attrs.width === 'number') image.width = node.attrs.width
      dom.appendChild(image)
      if (node.attrs.caption) {
        const caption = document.createElement('figcaption')
        caption.textContent = String(node.attrs.caption)
        dom.appendChild(caption)
      }
      return { dom }
    }
  },
})

export function createManagementMethodExtensions(onFile?: (editor: Editor, files: File[], position: number) => void, imageOptions?: Partial<MethodImageOptions>) {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: false, underline: false }),
    Underline,
    TextStyle,
    Color,
    Link.configure({ openOnClick: false, protocols: ['http', 'https', 'mailto'] }),
    TableKit.configure({ table: { resizable: false } }),
    MethodImage.configure(imageOptions ?? {}),
    FileHandler.configure({ onPaste: onFile ? (editor, files) => onFile(editor, files, editor.state.selection.from) : undefined, onDrop: onFile ? (editor, files, position) => onFile(editor, files, position) : undefined }),
  ]
}
