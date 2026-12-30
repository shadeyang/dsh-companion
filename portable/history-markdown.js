import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfm } from 'micromark-extension-gfm'
import { gfmFromMarkdown } from 'mdast-util-gfm'

const options = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }
const tags = {
  paragraph: 'p', emphasis: 'em', strong: 'strong', delete: 'del',
  blockquote: 'blockquote', listItem: 'li', break: 'br', thematicBreak: 'hr',
  inlineCode: 'code', tableRow: 'tr', tableCell: 'td',
}

// Build a read-only DOM. Never load remote content or interpret message HTML.
window.historyMarkdown = (source, highlight) => {
  const literal = value => highlight(document.createElement('span'), value)
  function render(node) {
    switch (node.type) {
      case 'text':
      case 'html':
        return literal(node.value)
      case 'image':
      case 'imageReference':
        return literal(node.alt || '[图片]')
      case 'code': {
        const pre = document.createElement('pre')
        pre.append(highlight(document.createElement('code'), node.value))
        return pre
      }
      case 'table': {
        const table = document.createElement('table')
        const head = table.createTHead().insertRow()
        for (const cell of node.children[0].children) {
          const th = document.createElement('th')
          th.append(...cell.children.map(render))
          head.append(th)
        }
        table.createTBody().append(...node.children.slice(1).map(render))
        return table
      }
    }
    let tag = tags[node.type]
    if (node.type === 'heading') tag = 'h' + node.depth
    if (node.type === 'list') tag = node.ordered ? 'ol' : 'ul'
    const el = document.createElement(tag || 'span')
    if (tag === 'ol') el.start = node.start
    if (node.type === 'link' || node.type === 'linkReference') {
      el.className = 'md-link'
      el.title = node.url || node.label || ''
    }
    if (node.checked != null) el.append(node.checked ? '☑ ' : '☐ ')
    if (node.value) return highlight(el, node.value)
    if (node.children) el.append(...node.children.map(render))
    return el
  }
  return fromMarkdown(source, options).children.map(render)
}
