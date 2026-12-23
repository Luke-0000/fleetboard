import { useEffect, useState } from 'react'
import { GitFork, History, RotateCcw } from 'lucide-react'
import type { SessionSummary } from '@shared/types'
import { errorText, request } from '../lib/api'
import { allConsoles, useApp } from '../state/store'
import { agentLabel, showConsole, spawnConsoles } from '../engine/consoles'
import { agentById } from '@shared/agents'
import { isInside } from '../workbench/paths'
import { Modal, Seg } from '../ui/Modal'

/** Written to this recently: probably open in another app, where the two would not see each other's turns. */
const ACTIVE_MS = 3 * 60_000

const ago = (t: number) => {
  const min = Math.floor((Date.now() - t) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 48 * 60) return `${Math.floor(min / 60)}h ago`
  return new Date(t).toLocaleDateString()
}

/** Every Claude Code, Codex and Gemini CLI conversation on this computer, whichever app started it: find one, then resume it or fork it here. */
export default function SessionsPanel({ only, find }: { only?: string; find?: string }) {
  const project = useApp((s) => s.project)
  const [query, setQuery] = useState(find ?? '')
  const [scope, setScope] = useState<'project' | 'all'>(project && !only ? 'project' : 'all')
  const [list, setList] = useState<SessionSummary[] | null>(null)
  const [error, setError] = useState('')
  const q = query.trim()

  useEffect(() => {
    let alive = true
    setList(null)
    setError('')
    const t = setTimeout(
      () => {
        ;(q.length > 1 ? request('sessions:search', q) : request('sessions:list')).then(
          (r) => alive && setList(r),
          (e) => alive && setError(errorText(e))
        )
      },
      q.length > 1 ? 350 : 0
    )
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q])

  const mine = (s: SessionSummary) =>
    !!project && (isInside(project.path, s.cwd) || s.cwd.includes(`/worktrees/${project.id}/`))
  const shown = (list ?? []).filter((s) => (only && !q ? s.id === only : scope === 'all' || mine(s))).slice(0, 200)

  const open = (s: SessionSummary, fork: boolean) => {
    if (!project) return
    const app = useApp.getState()
    const [id] = spawnConsoles({
      agentId: s.agentId,
      profileId: s.profileId,
      places: [{ cwd: s.exists ? s.cwd : project.path }],
      ...(fork ? { forkFrom: s.id } : { sessionId: s.id })
    })
    if (!s.exists) app.toast('That conversation’s folder is gone, so it opens in this project’s folder.', 'warn')
    app.closePanel()
    if (id) setTimeout(() => useApp.getState().focusItem(id), 60)
  }

  return (
    <Modal
      title="Sessions"
      sub="Claude Code, Codex and Gemini CLI conversations on this computer, whichever app started them."
      icon={<History size={17} />}
      width={760}
      height="78vh"
    >
      <div className="row" style={{ gap: 8, marginBottom: 10 }}>
        <input className="input grow" autoFocus aria-label="Search sessions" placeholder="Search what was said" value={query} onChange={(e) => setQuery(e.target.value)} />
        {project && (
          <Seg
            value={scope}
            onChange={setScope}
            options={[
              { value: 'project', label: 'This project' },
              { value: 'all', label: 'All' }
            ]}
          />
        )}
      </div>
      <div role="status">
        {error ? <div className="empty">{error}</div> : !list ? <div className="empty">{q.length > 1 ? 'Searching…' : 'Reading sessions…'}</div> : !shown.length && <div className="empty">{list.length ? `Nothing in this project. ${list.length} elsewhere: switch to All.` : 'No sessions found.'}</div>}
      </div>
      <div className="settings-rows">
        {shown.map((s) => {
          const here = allConsoles().find((c) => c.data.sessionId === s.id)
          const forks = !!agentById(s.agentId)?.session?.fork
          // Gemini CLI looks for a conversation only in the folder it was had in
          const lost = s.agentId === 'gemini' && !s.exists
          const active = !here && Date.now() - s.at < ACTIVE_MS
          return (
            <div className="settings-row" key={`${s.agentId}${s.profileId ?? ''}${s.id}`} data-session={s.id}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.title}>
                  {s.title}
                </div>
                {s.snippet && <div className="small" style={{ overflowWrap: 'anywhere' }}>{s.snippet}</div>}
                <div className="muted small" title={s.cwd} style={{ overflowWrap: 'anywhere' }}>
                  {[agentLabel(s.agentId), ago(s.at), s.cwd + (s.exists ? '' : ' (gone)'), s.branch].filter(Boolean).join(' · ')}
                </div>
                {active && <div className="small" style={{ color: 'var(--warn)' }}>Active moments ago. {forks ? 'If it is open in another app, fork it: the two would not see each other’s turns.' : 'Close it in the other app first, if it is open there: the two would not see each other’s turns.'}</div>}
              </div>
              {here ? (
                <button
                  className="btn sm"
                  onClick={() => {
                    useApp.getState().closePanel()
                    showConsole(here.id)
                  }}
                >
                  Show
                </button>
              ) : (
                <button className={`btn sm ${active ? '' : 'primary'}`} disabled={!project || lost} title={lost ? 'Its folder is gone, and Gemini CLI resumes a conversation only there' : undefined} onClick={() => open(s, false)}>
                  <RotateCcw size={12} /> Resume
                </button>
              )}
              {forks && <button className={`btn sm ${active ? 'primary' : ''}`} disabled={!project} title="Continue a copy; the original stays as it is" onClick={() => open(s, true)}>
                <GitFork size={12} /> Fork
              </button>}
            </div>
          )
        })}
      </div>
      {!project && <div className="muted small" style={{ marginTop: 10 }}>Open a project to resume a session on its board.</div>}
    </Modal>
  )
}
