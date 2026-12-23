import fs from 'node:fs'
import path from 'node:path'
import type { SessionContext, SessionSummary } from '@shared/types'
import type { MainContext } from './context'
import { loginEnv } from './env'
import { homeOf, toRendererPath } from './platform'
import { listProfiles } from './profiles'
import { validSessionId } from './sessions'

// Every Claude Code conversation on this computer, whichever app started it (a terminal, the Claude
// desktop app, an editor, this board): they all write <config>/projects/<folder>/<id>.jsonl. Read only.
// The record format is Claude Code's own and can change, so anything unrecognised is passed over.

const EDGE = 256 * 1024
/** small, because looking through one holds up the main process, and with it every console's output */
const CHUNK = 1024 * 1024
/** a single record longer than this (a pasted image, say) is not searched */
const MAX_LINE = 32 * 1024 * 1024
const MAX_HITS = 50

type Rec = Record<string, any>
const parse = (line: string): Rec | null => {
  try {
    const r = JSON.parse(line)
    return r && typeof r === 'object' ? r : null
  } catch {
    return null // cut off at the edge of what was read
  }
}
const records = (text: string) => text.split('\n').map(parse).filter((r): r is Rec => !!r)

/** What a person or Claude said in a record; '' for tool traffic, injected context and bookkeeping. */
export function said(r: Rec): string {
  if ((r.type !== 'user' && r.type !== 'assistant') || r.isMeta || r.isSidechain) return ''
  const c = r.message?.content
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (b?.type === 'text' ? b.text : '')).filter(Boolean).join('\n') : ''
  return r.type === 'user' && /^\s*</.test(text) ? '' : text
}

const oneLine = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

export function summarize(head: string, tail: string): Pick<SessionSummary, 'title' | 'cwd' | 'branch'> | null {
  const first = records(head)
  const last = records(tail).reverse()
  const cwd = first.find((r) => typeof r.cwd === 'string')?.cwd ?? last.find((r) => typeof r.cwd === 'string')?.cwd
  const pick = (type: string, key: string) => [...last, ...[...first].reverse()].find((r) => r.type === type && typeof r[key] === 'string' && r[key].trim())?.[key]
  const title =
    pick('custom-title', 'customTitle') ?? pick('ai-title', 'aiTitle') ?? pick('summary', 'summary') ?? first.filter((r) => r.type === 'user').map(said).find(Boolean) ?? pick('last-prompt', 'lastPrompt')
  if (!cwd || !title) return null
  return { title: oneLine(title, 120), cwd: toRendererPath(cwd), branch: last.find((r) => typeof r.gitBranch === 'string' && r.gitBranch)?.gitBranch }
}

async function edges(file: string, size: number): Promise<[string, string]> {
  const fh = await fs.promises.open(file, 'r')
  try {
    const at = async (pos: number) => {
      const b = Buffer.alloc(Math.min(EDGE, size))
      return b.subarray(0, (await fh.read(b, 0, b.length, pos)).bytesRead).toString('utf8')
    }
    const head = await at(0)
    return [head, size > EDGE ? await at(size - EDGE) : head]
  } finally {
    await fh.close()
  }
}

/** The config dirs Claude Code keeps conversations in: the default sign-in's and each profile's. */
async function bases(): Promise<{ dir: string; profileId?: string }[]> {
  const env = await loginEnv()
  return [{ dir: env.CLAUDE_CONFIG_DIR || path.join(homeOf(env), '.claude') }, ...listProfiles().filter((p) => p.agentId === 'claude').map((p) => ({ dir: p.dir, profileId: p.id }))]
}
const names = (dir: string) => fs.promises.readdir(dir).catch(() => [] as string[])

interface Found extends SessionSummary {
  file: string
}
const cache = new Map<string, { key: string; found: Found | null }>()

export async function listSessions(from: { dir: string; profileId?: string }[]): Promise<Found[]> {
  const out: Found[] = []
  const seen = new Set<string>()
  for (const { dir, profileId } of from) {
    const root = path.join(dir, 'projects')
    for (const folder of await names(root))
      for (const f of await names(path.join(root, folder))) {
        const id = f.replace(/\.jsonl$/, '')
        if (id === f || !validSessionId(id)) continue
        const file = path.join(root, folder, f)
        seen.add(file)
        try {
          const st = await fs.promises.stat(file)
          const key = `${st.mtimeMs}:${st.size}`
          let hit = cache.get(file)
          if (hit?.key !== key) {
            const s = summarize(...(await edges(file, st.size)))
            hit = { key, found: s && { ...s, id, profileId, at: st.mtimeMs, size: st.size, exists: false, file } }
            cache.set(file, hit)
          }
          if (hit.found) out.push({ ...hit.found, exists: fs.existsSync(hit.found.cwd) })
        } catch {
          /* deleted while listing, or unreadable */
        }
      }
  }
  for (const f of cache.keys()) if (!seen.has(f)) cache.delete(f)
  return out.sort((a, b) => b.at - a.at)
}

/** The text around the first place `query` was said in a conversation, or null. Reads it a piece at a time. */
export async function findIn(file: string, query: string, stale: () => boolean = () => false): Promise<string | null> {
  const find = (s: string) => new RegExp(s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), 'i')
  const q = find(query)
  // as it reads inside the JSON, so a piece without it needs no parsing
  const raw = find(JSON.stringify(query).slice(1, -1))
  const look = (text: string): string | null => {
    if (!raw.test(text)) return null
    for (const line of text.split('\n')) {
      if (!raw.test(line)) continue
      const r = parse(line)
      const t = r ? said(r).replace(/\s+/g, ' ') : ''
      const i = t.search(q)
      if (i >= 0) return `${i > 60 ? '…' : ''}${t.slice(Math.max(0, i - 60), i + query.length + 100)}${t.length > i + query.length + 100 ? '…' : ''}`
    }
    return null
  }
  const fh = await fs.promises.open(file, 'r')
  try {
    const buf = Buffer.allocUnsafe(CHUNK)
    // the record still being read: only new bytes are looked through for its end, however long it gets
    let open: Buffer[] = []
    let size = 0
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, CHUNK, null)
      if (!bytesRead || stale()) break
      const got = buf.subarray(0, bytesRead)
      const end = got.lastIndexOf(10) + 1
      if (end) {
        const hit = look(Buffer.concat([...open, got.subarray(0, end)]).toString('utf8'))
        if (hit) return hit
        open = []
        size = 0
      }
      size += bytesRead - end
      if (size > MAX_LINE) open = []
      else open.push(Buffer.from(got.subarray(end)))
    }
    return stale() ? null : look(Buffer.concat(open).toString('utf8'))
  } finally {
    await fh.close()
  }
}

/** Tokens the last reply was given to read: what fills the context window. Not a share of it: the window's size is not in the log. */
export function contextOf(tail: string): SessionContext | null {
  const r = records(tail).reverse().find((x) => x.type === 'assistant' && !x.isSidechain && x.message?.usage && x.message.model !== '<synthetic>')
  if (!r) return null
  const u = r.message.usage
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return { tokens: n(u.input_tokens) + n(u.cache_creation_input_tokens) + n(u.cache_read_input_tokens), model: String(r.message.model ?? '') }
}

const publicOf = ({ file: _file, ...s }: Found): SessionSummary => s
let search = 0

export function register({ ipc }: MainContext) {
  ipc.handle('sessions:list', async () => (await listSessions(await bases())).map(publicOf))
  /** newest first; a newer search ends an older one, which then answers with what it had */
  ipc.handle('sessions:search', async (_e, query: string) => {
    const mine = ++search
    const stale = () => mine !== search
    const q = query.trim().replace(/\s+/g, ' ')
    const out: SessionSummary[] = []
    if (q.length < 2) return out
    // ponytail: reads whole logs each time (about 3.5 s per GB); an index if that gets slow
    for (const s of await listSessions(await bases())) {
      if (stale() || out.length >= MAX_HITS) break
      const snippet = await findIn(s.file, q, stale).catch(() => null)
      if (snippet || s.title.toLowerCase().includes(q.toLowerCase())) out.push({ ...publicOf(s), snippet: snippet ?? undefined })
    }
    return out
  })
  ipc.handle('sessions:context', async (_e, id: string, profileId?: string) => {
    if (!validSessionId(id)) return null
    const base = (await bases()).find((b) => b.profileId === (profileId || undefined))
    if (!base) return null
    const root = path.join(base.dir, 'projects')
    for (const folder of await names(root)) {
      const file = path.join(root, folder, `${id}.jsonl`)
      const st = await fs.promises.stat(file).catch(() => null)
      if (st) return contextOf((await edges(file, st.size))[1])
    }
    return null
  })
}
