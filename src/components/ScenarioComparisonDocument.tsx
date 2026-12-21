import { Fragment, type ReactNode } from 'react'
import type { EditorNodeV1 } from '../managementMethods/types'
import { managementMethodImageWidth } from '../managementMethods/imageEditing'
import { scenarioMethodsClient, type ScenarioMethodContent } from '../scenarioMethods'

function renderNode(node: EditorNodeV1, imageUrl: (id: string) => string): ReactNode {
  const children = node.content?.map((child, index) => <Fragment key={index}>{renderNode(child, imageUrl)}</Fragment>)
  switch (node.type) {
    case 'text': {
      let value: ReactNode = node.text
      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case 'bold': value = <strong>{value}</strong>; break
          case 'italic': value = <em>{value}</em>; break
          case 'underline': value = <u>{value}</u>; break
          case 'strike': value = <s>{value}</s>; break
          case 'code': value = <code>{value}</code>; break
          case 'textStyle': value = <span style={{ color: mark.attrs?.color ?? undefined }}>{value}</span>; break
          case 'link': {
            const href = mark.attrs?.href
            if (href && /^(https?:\/\/|mailto:)/i.test(href)) value = <a href={href} target="_blank" rel="noreferrer">{value}</a>
            break
          }
        }
      }
      return value
    }
    case 'doc': return children
    case 'paragraph': return <p>{children}</p>
    case 'heading': {
      const Tag = node.attrs?.level === 1 ? 'h4' : node.attrs?.level === 2 ? 'h5' : 'h6'
      return <Tag>{children}</Tag>
    }
    case 'blockquote': return <blockquote>{children}</blockquote>
    case 'bulletList': return <ul>{children}</ul>
    case 'orderedList': return <ol start={Number(node.attrs?.start) || 1}>{children}</ol>
    case 'listItem': return <li>{children}</li>
    case 'table': return <table><tbody>{children}</tbody></table>
    case 'tableRow': return <tr>{children}</tr>
    case 'tableCell':
    case 'tableHeader': {
      const Cell = node.type === 'tableCell' ? 'td' : 'th'
      return <Cell colSpan={Number(node.attrs?.colspan) || 1} rowSpan={Number(node.attrs?.rowspan) || 1}>{children}</Cell>
    }
    case 'horizontalRule': return <hr />
    case 'hardBreak': return <br />
    case 'methodImage': {
      const attrs = node.attrs ?? {}
      return <figure><img src={imageUrl(String(attrs.mediaId))} alt={String(attrs.altText ?? '')}
        width={managementMethodImageWidth(attrs.width) ?? undefined} />
        {attrs.caption ? <figcaption>{String(attrs.caption)}</figcaption> : null}</figure>
    }
  }
}

export function ScenarioComparisonDocument({ content, methodId, versionId, live }: {
  content: ScenarioMethodContent; methodId: string; versionId: string; live: boolean
}) {
  const imageUrl = (id: string) => live
    ? '/api/orgmaster/management-methods/media/' + encodeURIComponent(id) + '?' + new URLSearchParams({ methodId, view: 'readable' })
    : scenarioMethodsClient.mediaUrl(versionId, methodId, id)
  return <article className="scenario-comparison-document"><strong>{content.title}</strong>{renderNode(content.body, imageUrl)}</article>
}
