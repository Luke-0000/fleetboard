// A console's own token limit: it is paused when it has used that much, and each Resume gives it as
// much again. Tokens are counted as everywhere else here (usage.ts): all of them, cache reads included.

export interface TokenLimit {
  tokens: number
  used: number
  /** the conversation `total` was read from, and what it came to then: /clear or a fork starts another */
  session?: string
  total?: number
  /** it was paused for reaching the limit, and has not been resumed */
  hit?: boolean
}

export const newLimit = (tokens: number): TokenLimit => ({ tokens, used: 0 })

/** The limit after a look at the conversation's total. `hit` turning true is when to pause. */
export function look(l: TokenLimit, session: string, total: number): TokenLimit {
  // a conversation first seen now may bring a history (resumed, forked): that was spent before the limit
  const since = l.session === session ? Math.max(0, total - (l.total ?? 0)) : 0
  const used = (l.hit ? 0 : l.used) + since
  return { tokens: l.tokens, used, session, total, ...(used >= l.tokens ? { hit: true } : {}) }
}

/** "500k", "2.5M" or a plain number, as typed; null for anything else or nothing. */
export function parseTokens(s: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*([kmb]?)$/i.exec(s.trim().replace(/,/g, ''))
  const n = m ? Math.round(Number(m[1]) * { '': 1, k: 1e3, m: 1e6, b: 1e9 }[m[2]!.toLowerCase() as '' | 'k' | 'm' | 'b']) : 0
  return n > 0 && Number.isSafeInteger(n) ? n : null
}
