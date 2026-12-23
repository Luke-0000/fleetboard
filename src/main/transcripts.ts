import fs from 'node:fs'
import path from 'node:path'
import type { SessionContext, SessionSummary } from '@shared/types'
import type { MainContext } from './context'
import { loginEnv } from './env'
import { homeOf, toRendererPath } from './platform'
import { listProfiles } from './profiles'
import { rollouts, validSessionId } from './sessions'

// Every Claude Code, Codex and Gemini CLI conversation on this computer, whichever app started it (a
// terminal, a desktop app, an editor, this board): each CLI writes one JSON-lines file per conversation.
//   Claude Code  <config>/projects/<folder>/<id>.jsonl
//   Codex        <CODEX_HOME>/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl
//   Gemini CLI   ~/.gemini/tmp/<project>/chats/session-<time>-<short id>.jsonl, the folder in .project_root
// Read only. The formats are the CLIs' own and can change, so anything unrecognised is passed over.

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
  if (r.isMeta || r.isSidechain) return ''
  const by = speaker(r)
  if (!by) return ''
  const c = r.type === 'response_item' ? r.payload.content : r.message ? r.message.content : (r.displayContent ?? r.content)
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (typeof b?.text === 'string' && !b.thought ? b.text : '')).filter(Boolean).join('\n') : ''
  return by === 'user' && /^\s*(<|# AGENTS\.md instructions)/.test(text) ? '' : text
}

/** Claude Code: a user or assistant record. Codex: a message among its response items. Gemini CLI: a user or gemini record. */
function speaker(r: Rec): 'user' | 'agent' | null {
  if (r.type === 'response_item') return r.payload?.type !== 'message' ? null : r.payload.role === 'user' ? 'user' : r.payload.role === 'assistant' ? 'agent' : null
  return r.type === 'user' ? 'user' : r.type === 'assistant' || r.type === 'gemini' ? 'agent' : null
}

const oneLine = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** `folder`: where it ran, when the log itself does not say (Gemini CLI). */
export function summarize(head: string, tail: string, folder?: string): Pick<SessionSummary, 'title' | 'cwd' | 'branch'> | null {
  const first = records(head)
  const last = records(tail).reverse()
  // Codex says where it is once, in its first record; one started by another session is that one's work
  const meta = first.find((r) => r.type === 'session_meta')?.payload
  if (meta && typeof meta.source === 'object' && meta.source) return null
  const cwd = folder ?? meta?.cwd ?? first.find((r) => typeof r.cwd === 'string')?.cwd ?? last.find((r) => typeof r.cwd === 'string')?.cwd
  const pick = (type: string, key: string) => [...last, ...[...first].reverse()].find((r) => r.type === type && typeof r[key] === 'string' && r[key].trim())?.[key]
  const title =
    pick('custom-title', 'customTitle') ??
    pick('ai-title', 'aiTitle') ??
    pick('summary', 'summary') ??
    last.find((r) => typeof r.$set?.summary === 'string' && r.$set.summary.trim())?.$set.summary ??
    first.filter((r) => speaker(r) === 'user').map(said).find(Boolean) ??
    pick('last-prompt', 'lastPrompt')
  if (typeof cwd !== 'string' || !cwd || !title) return null
  const branch = meta?.git?.branch ?? last.find((r) => typeof r.gitBranch === 'string' && r.gitBranch)?.gitBranch
  return { title: oneLine(title, 120), cwd: toRendererPath(cwd), branch: typeof branch === 'string' ? branch : undefined }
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

interface Base {
  agentId: string
  dir: string
  profileId?: string
}
/** The config dirs the CLIs keep conversations in: the default sign-in's and each profile's. */
async function bases(): Promise<Base[]> {
  const env = await loginEnv()
  const home = homeOf(env)
  return [
    { agentId: 'claude', dir: env.CLAUDE_CONFIG_DIR || path.join(home, '.claude') },
    { agentId: 'codex', dir: env.CODEX_HOME || path.join(home, '.codex') },
    { agentId: 'gemini', dir: path.join(home, '.gemini') },
    ...listProfiles().filter((p) => p.agentId === 'claude' || p.agentId === 'codex').map((p) => ({ agentId: p.agentId, dir: p.dir, profileId: p.id }))
  ]
}
const names = (dir: string) => fs.promises.readdir(dir).catch(() => [] as string[])

/** One CLI's conversation files. `id` when the name has it (Gemini CLI's has only its start: the first record says). */
async function filesOf({ agentId, dir }: Base): Promise<{ file: string; id?: string; folder?: string }[]> {
  if (agentId === 'codex')
    return rollouts(path.join(dir, 'sessions')).flatMap((file) => {
      const id = file.slice(-42, -6)
      return validSessionId(id) ? [{ file, id }] : []
    })
  const out: { file: string; id?: string; folder?: string }[] = []
  if (agentId === 'gemini') {
    const root = path.join(dir, 'tmp')
    for (const slug of await names(root)) {
      // ponytail: a project from before Gemini CLI kept .project_root is left out: its log has only a hash of the folder
      const at = (await fs.promises.readFile(path.join(root, slug, '.project_root'), 'utf8').catch(() => '')).trim()
      if (!at) continue
      // kept in lower case on Windows; a resume looks for the folder as it is really spelled
      const folder = await fs.promises.realpath(at).catch(() => at)
      for (const f of await names(path.join(root, slug, 'chats'))) if (/^session-.+\.jsonl$/.test(f)) out.push({ file: path.join(root, slug, 'chats', f), folder })
    }
    return out
  }
  const root = path.join(dir, 'projects')
  for (const folder of await names(root))
    for (const f of await names(path.join(root, folder))) {
      const id = f.replace(/\.jsonl$/, '')
      if (id !== f && validSessionId(id)) out.push({ file: path.join(root, folder, f), id })
    }
  return out
}

interface Found extends SessionSummary {
  file: string
}
const cache = new Map<string, { key: string; found: Found | null }>()

export async function listSessions(from: Base[]): Promise<Found[]> {
  const out: Found[] = []
  const seen = new Set<string>()
  for (const base of from)
    for (const { file, id: named, folder } of await filesOf(base)) {
      seen.add(file)
      try {
        const st = await fs.promises.stat(file)
        const key = `${st.mtimeMs}:${st.size}`
        let hit = cache.get(file)
        if (hit?.key !== key) {
          const [head, tail] = await edges(file, st.size)
          const s = summarize(head, tail, folder)
          const id = named ?? parse(head.split('\n', 1)[0]!)?.sessionId
          hit = { key, found: s && validSessionId(id) ? { ...s, id, agentId: base.agentId, profileId: base.profileId, at: st.mtimeMs, size: st.size, exists: false, file } : null }
          cache.set(file, hit)
        }
        if (hit.found) out.push({ ...hit.found, exists: fs.existsSync(hit.found.cwd) })
      } catch {
        /* deleted while listing, or unreadable */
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
    const base = (await bases()).find((b) => b.agentId === 'claude' && b.profileId === (profileId || undefined))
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
