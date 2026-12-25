import { type ReactNode } from 'react'

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-bold" style={{ color: 'var(--text-primary)' }}>
          {token.slice(2, -2)}
        </strong>
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 text-[12px] font-mono rounded"
          style={{
            backgroundColor: 'var(--bg-surface-alt)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-color)',
          }}
        >
          {token.slice(1, -1)}
        </code>
      )
    }
    lastIndex = pattern.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function isSeparatorRow(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return false
  return /^\|?[\s:\-|]+\|?$/.test(trimmed) && trimmed.includes('-')
}

function isNumericCell(value: string): boolean {
  return /^\d+([.,]\d+)?\s*(%|天|题|条|次|分)?$/.test(value.trim())
}

export function MarkdownContent({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let key = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push(
        <pre
          key={key++}
          className="p-3 overflow-x-auto text-xs font-mono leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-surface-alt)',
            color: 'var(--text-primary)',
            border: '1.5px solid var(--border-color)',
            borderRadius: 'var(--radius-btn)',
          }}
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      )
      continue
    }

    // Headings (# / ## / ###)
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = headingMatch[1].length
      const cls =
        level === 1
          ? 'text-base font-extrabold dt-heading pt-1'
          : level === 2
          ? 'text-[15px] font-extrabold dt-heading pt-1'
          : 'text-sm font-bold dt-heading pt-0.5'
      blocks.push(
        <div key={key++} className={cls} style={{ color: 'var(--text-primary)' }}>
          {renderInline(headingMatch[2])}
        </div>
      )
      i++
      continue
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
      const headers = splitTableRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      blocks.push(
        <div
          key={key++}
          className="overflow-x-auto"
          style={{
            border: '1.5px solid var(--border-color)',
            borderRadius: 'var(--radius-btn)',
          }}
        >
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-surface-alt)' }}>
                {headers.map((h, ci) => (
                  <th
                    key={ci}
                    className="px-3 py-2 text-left font-bold whitespace-nowrap border-b"
                    style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className={ri > 0 ? 'border-t' : ''}
                  style={{ borderColor: 'var(--border-color)' }}
                >
                  {headers.map((_, ci) => {
                    const cell = row[ci] ?? ''
                    return (
                      <td
                        key={ci}
                        className={`px-3 py-1.5 whitespace-nowrap ${
                          isNumericCell(cell) ? 'font-mono tabular-nums text-right' : 'text-left'
                        }`}
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {renderInline(cell)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''))
        i++
      }
      blocks.push(
        <ul key={key++} className="space-y-1.5 pl-4 list-disc">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ul>
      )
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i++
      }
      blocks.push(
        <ol key={key++} className="space-y-1.5 pl-5 list-decimal">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ol>
      )
      continue
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = []
    while (i < lines.length) {
      const t = lines[i].trim()
      if (
        !t ||
        t.startsWith('```') ||
        /^(#{1,3})\s+/.test(t) ||
        /^[-*]\s+/.test(t) ||
        /^\d+\.\s+/.test(t) ||
        (t.includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1]))
      ) {
        break
      }
      paraLines.push(t)
      i++
    }
    blocks.push(
      <p key={key++} className="leading-relaxed">
        {renderInline(paraLines.join(' '))}
      </p>
    )
  }

  return <div className="space-y-2.5 text-sm">{blocks}</div>
}
