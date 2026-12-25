function isHeadingLine(trimmedStart: string): boolean {
  return trimmedStart.startsWith('# ') || trimmedStart.startsWith('## ') || trimmedStart.startsWith('### ')
}

function getOpeningFence(trimmedStart: string): string | null {
  if (trimmedStart.startsWith('```')) {
    let count = 0
    while (count < trimmedStart.length && trimmedStart[count] === '`') count++
    return '`'.repeat(count)
  }
  if (trimmedStart.startsWith('~~~')) {
    let count = 0
    while (count < trimmedStart.length && trimmedStart[count] === '~') count++
    return '~'.repeat(count)
  }
  return null
}

function isClosingFence(trimmedStart: string, activeFence: string): boolean {
  const ch = activeFence[0]
  if (trimmedStart.length < activeFence.length || trimmedStart[0] !== ch) return false
  let count = 0
  while (count < trimmedStart.length && trimmedStart[count] === ch) count++
  return count >= activeFence.length && trimmedStart.slice(count).trim().length === 0
}

function splitIntoSections(lines: string[]): string[] {
  const sections: string[] = []
  let buf: string[] = []
  let activeFence: string | null = null

  for (const line of lines) {
    const trimmed = line.trimStart()
    if (activeFence !== null) {
      if (isClosingFence(trimmed, activeFence)) activeFence = null
    } else {
      const opening = getOpeningFence(trimmed)
      if (opening !== null) {
        activeFence = opening
      } else if (isHeadingLine(trimmed) && buf.length > 0) {
        const text = buf.join('\n').trim()
        if (text.length > 0) sections.push(text)
        buf = []
      }
    }
    buf.push(line)
  }

  if (buf.length > 0) {
    const text = buf.join('\n').trim()
    if (text.length > 0) sections.push(text)
  }
  return sections
}

function splitLargeSectionByBlankLines(section: string, limit: number): string[] {
  const lines = section.split('\n')
  const blocks: string[] = []
  let buf: string[] = []
  let activeFence: string | null = null

  for (const line of lines) {
    const trimmed = line.trimStart()
    if (activeFence !== null) {
      if (isClosingFence(trimmed, activeFence)) activeFence = null
      buf.push(line)
      continue
    }

    const opening = getOpeningFence(trimmed)
    if (opening !== null) {
      activeFence = opening
      buf.push(line)
      continue
    }

    if (line.trim().length === 0) {
      if (buf.length > 0) {
        blocks.push(buf.join('\n'))
        buf = []
      }
    } else {
      buf.push(line)
    }
  }

  if (buf.length > 0) blocks.push(buf.join('\n'))

  const result: string[] = []
  let current = ''
  for (const block of blocks) {
    if (current.length > 0 && current.length + 2 + block.length > limit) {
      result.push(current.trim())
      current = ''
    }
    current = current.length > 0 ? `${current}\n\n${block}` : block
  }
  if (current.length > 0) result.push(current.trim())
  return result
}

export function splitMarkdownChunks(markdown: string, maxCharsPerChunk = 3500): string[] {
  if (!markdown || !markdown.trim()) return []
  const limit = Math.max(200, maxCharsPerChunk)
  const normalized = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
  if (normalized.length <= limit) return [normalized]

  const sections = splitIntoSections(normalized.split('\n'))
  const chunks: string[] = []
  let current = ''

  for (const section of sections) {
    if (!section.trim()) continue
    if (section.length > limit) {
      if (current.length > 0) {
        chunks.push(current.trim())
        current = ''
      }
      for (const sub of splitLargeSectionByBlankLines(section, limit)) {
        if (sub.trim()) chunks.push(sub.trim())
      }
      continue
    }

    if (current.length > 0 && current.length + 2 + section.length > limit) {
      chunks.push(current.trim())
      current = ''
    }
    current = current.length > 0 ? `${current}\n\n${section}` : section
  }

  if (current.length > 0) chunks.push(current.trim())
  return chunks
}
