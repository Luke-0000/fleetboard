import type { ConsoleData } from '@shared/types'
import { look } from '@shared/limit'
import { fmtTokens } from '../continuity/format'
import { on, request } from '../lib/api'
import { allConsoles, useApp } from '../state/store'
import { registerEngine } from './engines'

// Pauses a console that has used its token limit (shared/limit.ts), on any workspace.
// ponytail: read from the CLIs' logs every 20 s (rescanned at most every 15 s), so one long reply can
// run past the limit before it is paused; the CLIs offer no hard cap for an interactive session.
const EVERY_MS = 20_000

async function check() {
  const app = useApp.getState()
  const of = (id: string) => allConsoles().find((c) => c.id === id)?.data as ConsoleData | undefined
  const due = allConsoles().filter((c) => c.data.limit && c.data.sessionId && app.live[c.id] && app.statuses[c.id] !== 'paused')
  if (!due.length) return
  const totals = await request('usage:sessions', due.map((c) => c.data.sessionId!))
  for (const { id, data } of due) {
    // as it is now: the limit, the conversation or the pause may have changed while the logs were read
    const now = of(id)
    if (!now?.limit || now.sessionId !== data.sessionId || useApp.getState().statuses[id] === 'paused') continue
    const next = look(now.limit, data.sessionId!, totals[data.sessionId!] ?? 0)
    if (next.hit) {
      await request('pty:pause', id)
      useApp.getState().toast(`${now.name} used its ${fmtTokens(next.tokens)} tokens and is paused. Resume gives it as many again.`, 'warn')
    }
    if (JSON.stringify(next) !== JSON.stringify(now.limit)) useApp.getState().updateNodeData(id, { limit: next })
  }
}

registerEngine(() => {
  let busy = false
  const run = () => {
    if (busy) return
    busy = true
    check()
      .catch(() => {})
      .finally(() => (busy = false))
  }
  setInterval(run, EVERY_MS)
  // a new conversation: what it has used is counted from its start, not from the next look
  on('pty:session', () => setTimeout(run, 1000))
})
