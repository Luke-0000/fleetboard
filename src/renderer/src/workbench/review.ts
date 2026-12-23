// Comments on lines of a diff, and the one message that carries them to an agent.

export interface DiffLine {
  text: string
  cls: '' | 'meta' | 'hunk' | 'add' | 'del'
  /** line number in the new file, or in the old one for a removed line; none for headers */
  line?: number
}

export function diffLines(diff: string): DiffLine[] {
  let from = 0
  let to = 0
  // inside a hunk "--- x" is a removed line that starts with "-- ", not a header
  let left = 0
  let right = 0
  return diff.split('\n').map((text): DiffLine => {
    if (left > 0 || right > 0) {
      if (text.startsWith('+')) return right--, { text, cls: 'add', line: to++ }
      if (text.startsWith('-')) return left--, { text, cls: 'del', line: from++ }
      if (text.startsWith('\\')) return { text, cls: 'meta' }
      left--
      right--
      from++
      return { text, cls: '', line: to++ }
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text)
    if (!h) return { text, cls: text ? 'meta' : '' }
    from = Number(h[1])
    left = Number(h[2] ?? 1)
    to = Number(h[3])
    right = Number(h[4] ?? 1)
    return { text, cls: 'hunk' }
  })
}

export interface Comment {
  path: string
  line: number
  removed: boolean
  code: string
  text: string
}

/** One line whatever is in it: text the board types into a console has its line breaks made spaces (main/pty.ts pasteText). */
export function reviewMessage(comments: Comment[]): string {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
  const items = comments.map((c, i) => `(${i + 1}) ${c.path}:${c.line}${c.removed ? ' (removed line)' : ''} \`${flat(c.code).slice(0, 160)}\`: ${flat(c.text)}`)
  return `Review comments on your uncommitted changes. Address each one, then say what you did for each. ${items.join(' ')}`
}
