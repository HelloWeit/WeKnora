interface Run {
  text: string
  strong: boolean
}
export interface MarkdownBlock {
  tag: 'p' | 'ol' | 'ul'
  start?: number
  lines: Run[][]
}

function inline(text: string): Run[] {
  // Link and image destinations have no interactive representation here.
  const labels = text.replace(/!?\[([^\]\r\n]*)\]\((?:[^()\r\n]|\([^()\r\n]*\))*\)/g, '$1')
  return labels.split(/(\*\*[^*\n]+\*\*)/u).filter(Boolean).map(part => {
    const strong = part.startsWith('**') && part.endsWith('**') && part.length > 4
    return { text: strong ? part.slice(2, -2) : part, strong }
  })
}

export function guideMarkdown(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = []
  let current: MarkdownBlock | undefined
  // The UI renders only these block elements and interpolates every text run.
  for (const raw of source.split(/\r?\n/u)) {
    const line = raw.trim()
    if (!line) {
      current = undefined
      continue
    }
    const bullet = /^(?:([-•*·])\s+|(\d{1,4})[.、)]\s+)(.+)$/u.exec(line)
    const tag = bullet ? (bullet[2] ? 'ol' : 'ul') : 'p'
    if (!current || current.tag !== tag) {
      current = { tag, start: bullet?.[2] ? Number(bullet[2]) : undefined, lines: [] }
      blocks.push(current)
    }
    current.lines.push(inline(bullet?.[3] || line))
  }
  return blocks
}
