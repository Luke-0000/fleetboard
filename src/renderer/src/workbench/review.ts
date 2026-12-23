// Comments on lines of a diff, and the one message that carries them to an agent.

export interface DiffLine {
  text: string
  cls: '' | 'meta' | 'hunk' | 'add' | 'del'
  /** line number in the new file, or in the old one for a removed line; none for headers */
  line?: number
  /** the file a numbered line is in: `file` when given, else as the diff's own headers name it */
  path?: string
}

export function diffLines(diff: string, file = ''): DiffLine[] {
  let path = file
  let from = 0
  let to = 0
  // inside a hunk "--- x" is a removed line that starts with "-- ", not a header
  let left = 0
  let right = 0
  return diff.split('\n').map((text): DiffLine => {
    if (left > 0 || right > 0) {
      if (text.startsWith('+')) return right--, { text, cls: 'add', line: to++, path }
      if (text.startsWith('-')) return left--, { text, cls: 'del', line: from++, path }
      if (text.startsWith('\\')) return { text, cls: 'meta' }
      left--
      right--
      from++
      return { text, cls: '', line: to++, path }
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text)
    if (!h) {
      if (!file && text.startsWith('diff ')) path = ''
      // the new name comes second and wins; a deleted file's is /dev/null, which leaves the old one
      const named = file ? null : /^(?:---|\+\+\+) "?[a-z]\/(.+?)"?\t?$/.exec(text)
      if (named?.[1]) path = named[1]
      return { text, cls: text ? 'meta' : '' }
    }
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
  /** the commit it was made on; none for changes not committed, or a whole branch */
  commit?: string
}

/** Whether a comment belongs under this line of a diff. */
export const sameSpot = (c: Comment, l: DiffLine, commit?: string) =>
  !!l.line && c.path === l.path && c.line === l.line && c.removed === (l.cls === 'del') && c.code === l.text.slice(1) && c.commit === commit

/** One line whatever is in it: text the board types into a console has its line breaks made spaces (main/pty.ts pasteText). */
export function reviewMessage(comments: Comment[]): string {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
  const items = comments.map((c, i) => `(${i + 1}) ${c.path}:${c.line}${c.removed ? ' (removed line)' : ''}${c.commit ? ` in commit ${c.commit}` : ''} \`${flat(c.code).slice(0, 160)}\`: ${flat(c.text)}`)
  return `Review comments on the changes in this repository. Address each one, then say what you did for each. ${items.join(' ')}`
}
