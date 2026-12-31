import { Fragment, useEffect, useState, type ReactNode } from 'react'

export interface MarkdownContentProps {
  content: string
  cloakBold?: boolean
  cloakResetKey?: string | number
}

export interface ClozeTokenProps {
  active?: boolean
  resetKey?: string | number
  children: ReactNode
  className?: string
}

export function ClozeToken({ active = false, resetKey, children, className = '' }: ClozeTokenProps) {
  const [revealed, setRevealed] = useState(false)

  useEffect(() => {
    setRevealed(false)
  }, [active, resetKey])

  if (!active) return <>{children}</>

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        setRevealed((v) => !v)
      }}
      title={revealed ? '点击重新遮罩' : '点击揭晓重点'}
      className={`inline px-1 py-0.5 mx-0.5 font-bold rounded cursor-pointer transition align-baseline break-words text-left ${className}`}
      style={{
        backgroundColor: 'var(--accent-soft)',
        color: revealed ? 'var(--text-primary)' : 'transparent',
        border: revealed ? '1px solid var(--accent)' : '1.5px dashed var(--accent)',
        userSelect: revealed ? 'text' : 'none',
      }}
    >
      <span className={revealed ? '' : 'opacity-0'}>{children}</span>
    </button>
  )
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

function isIndentedSubItem(line: string): boolean {
  return /^\s{2,}(?:[-*]|\d+\.)\s+/.test(line)
}

function stripSubItemPrefix(line: string): string {
  return line.replace(/^\s+(?:[-*]|\d+\.)\s+/, '')
}

function isBlockquoteLine(trimmed: string): boolean {
  // Do not treat comparison operators like ">=85KB" as Markdown blockquotes
  return /^>(?!=)\s*/.test(trimmed) && !/^>=/.test(trimmed)
}

export function MarkdownContent({
  content,
  cloakBold = false,
  cloakResetKey,
}: MarkdownContentProps) {
  const [revealedMap, setRevealedMap] = useState<Record<number, boolean>>({})

  useEffect(() => {
    setRevealedMap({})
  }, [cloakBold, cloakResetKey])

  let cloakCounter = 0

  function renderCodeTokens(text: string, keyPrefix: string, insideBold = false): ReactNode[] {
    const nodes: ReactNode[] = []
    const codePattern = /(`[^`]+`)/g
    let lastIndex = 0
    let match: RegExpExecArray | null
    let k = 0

    while ((match = codePattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        nodes.push(text.slice(lastIndex, match.index))
      }
      const token = match[0].slice(1, -1)
      nodes.push(
        <code
          key={`${keyPrefix}-c-${k++}`}
          className="px-1.5 py-0.5 text-[12px] font-mono rounded"
          style={
            insideBold
              ? {
                  backgroundColor: 'var(--bg-surface)',
                  color: 'inherit',
                  border: '1px solid var(--border-color)',
                  fontWeight: 600,
                }
              : {
                  backgroundColor: 'var(--bg-surface-alt)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                }
          }
        >
          {token}
        </code>
      )
      lastIndex = codePattern.lastIndex
    }

    if (lastIndex < text.length) {
      nodes.push(text.slice(lastIndex))
    }
    return nodes
  }

  function renderInline(text: string): ReactNode[] {
    const nodes: ReactNode[] = []
    const pattern = /(\*\*(?:(?!\*\*).)+\*\*|`[^`]+`)/g
    let lastIndex = 0
    let match: RegExpExecArray | null
    let key = 0

    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        nodes.push(text.slice(lastIndex, match.index))
      }
      const token = match[0]
      if (token.startsWith('**') && token.endsWith('**')) {
        const inner = token.slice(2, -2)
        if (cloakBold) {
          const id = cloakCounter++
          const isRevealed = Boolean(revealedMap[id])
          const plainInner = inner.replace(/`([^`]+)`/g, '$1')
          nodes.push(
            <button
              key={`cloak-${key++}-${id}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setRevealedMap((prev) => ({ ...prev, [id]: !prev[id] }))
              }}
              title={isRevealed ? '点击重新遮罩' : '点击查看重点'}
              className="inline px-1 py-0.5 mx-0.5 font-bold rounded cursor-pointer transition align-baseline break-words text-left"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: isRevealed ? 'var(--text-primary)' : 'transparent',
                border: isRevealed
                  ? '1px solid var(--accent)'
                  : '1.5px dashed var(--accent)',
                userSelect: isRevealed ? 'text' : 'none',
              }}
            >
              <span className={isRevealed ? '' : 'opacity-0'}>
                {isRevealed ? renderCodeTokens(inner, `b-${id}`, true) : plainInner}
              </span>
            </button>
          )
        } else {
          const kIdx = key++
          nodes.push(
            <strong key={kIdx} className="font-bold" style={{ color: 'var(--text-primary)' }}>
              {renderCodeTokens(inner, `b-${kIdx}`, true)}
            </strong>
          )
        }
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

  const lines = (content ?? '').replace(/\r\n/g, '\n').split('\n')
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

    // Horizontal rule
    if (/^---+$/.test(trimmed)) {
      blocks.push(
        <hr
          key={key++}
          className="my-2 border-0 border-t"
          style={{ borderColor: 'var(--border-color)' }}
        />
      )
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
            backgroundColor: '#0F172A',
            color: '#E2E8F0',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-btn)',
          }}
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      )
      continue
    }

    // Blockquote (> ...), excluding comparison operators like ">=85KB"
    if (isBlockquoteLine(trimmed)) {
      const quoteLines: string[] = []
      while (i < lines.length && isBlockquoteLine(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s*/, ''))
        i++
      }
      blocks.push(
        <blockquote
          key={key++}
          className="px-3 py-2 text-sm leading-relaxed rounded-r"
          style={{
            borderLeft: '3px solid var(--accent)',
            backgroundColor: 'var(--bg-surface-alt)',
            color: 'var(--text-primary)',
          }}
        >
          {quoteLines.map((ql, qi) => (
            <Fragment key={qi}>
              {qi > 0 && <br />}
              {renderInline(ql)}
            </Fragment>
          ))}
        </blockquote>
      )
      continue
    }

    // Headings (# / ## / ### / ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = headingMatch[1].length
      const cls =
        level === 1
          ? 'text-base font-extrabold dt-heading pt-2'
          : level === 2
          ? 'text-[15px] font-extrabold dt-heading pt-2'
          : 'text-sm font-bold dt-heading pt-1.5'
      blocks.push(
        <div key={key++} className={cls} style={{ color: 'var(--accent)' }}>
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
                        className={`px-3 py-1.5 ${
                          isNumericCell(cell) ? 'font-mono tabular-nums text-right whitespace-nowrap' : 'text-left break-words'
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

    // Unordered list (with optional indented nested sub-items)
    if (/^[-*]\s+/.test(line)) {
      const items: { text: string; children: string[] }[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        const text = lines[i].replace(/^[-*]\s+/, '').trim()
        const children: string[] = []
        i++
        while (i < lines.length && isIndentedSubItem(lines[i])) {
          children.push(stripSubItemPrefix(lines[i]).trim())
          i++
        }
        items.push({ text, children })
      }
      blocks.push(
        <ul key={key++} className="space-y-1.5 pl-4 list-disc">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed break-words">
              {renderInline(item.text)}
              {item.children.length > 0 && (
                <ul className="mt-1.5 space-y-1 pl-4 list-disc">
                  {item.children.map((ch, ci) => (
                    <li key={ci} className="leading-relaxed break-words">
                      {renderInline(ch)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )
      continue
    }

    // Ordered list (with optional indented nested sub-items)
    if (/^\d+\.\s+/.test(line)) {
      const items: { text: string; children: string[] }[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        const text = lines[i].replace(/^\d+\.\s+/, '').trim()
        const children: string[] = []
        i++
        while (i < lines.length && isIndentedSubItem(lines[i])) {
          children.push(stripSubItemPrefix(lines[i]).trim())
          i++
        }
        items.push({ text, children })
      }
      blocks.push(
        <ol key={key++} className="space-y-1.5 pl-5 list-decimal">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed break-words">
              {renderInline(item.text)}
              {item.children.length > 0 && (
                <ul className="mt-1.5 space-y-1 pl-4 list-disc">
                  {item.children.map((ch, ci) => (
                    <li key={ci} className="leading-relaxed break-words">
                      {renderInline(ch)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )
      continue
    }

    // Paragraph (preserve single line breaks)
    const paraLines: string[] = []
    while (i < lines.length) {
      const raw = lines[i]
      const t = raw.trim()
      if (
        !t ||
        /^---+$/.test(t) ||
        t.startsWith('```') ||
        isBlockquoteLine(t) ||
        /^(#{1,4})\s+/.test(t) ||
        /^[-*]\s+/.test(raw) ||
        /^\d+\.\s+/.test(raw) ||
        (t.includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1]))
      ) {
        break
      }
      paraLines.push(t)
      i++
    }
    blocks.push(
      <p key={key++} className="leading-relaxed break-words" style={{ color: 'var(--text-primary)' }}>
        {paraLines.map((pl, pi) => (
          <Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl)}
          </Fragment>
        ))}
      </p>
    )
  }

  return <div className="space-y-2.5 text-sm break-words">{blocks}</div>
}
