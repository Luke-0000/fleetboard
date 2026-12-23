import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { SessionSummary, TreeEntry } from '@shared/types'
import { request } from '../lib/api'
import { mayDropUnsaved } from '../lib/unsaved'
import { allConsoles, useApp } from '../state/store'
import { agentLabel, showConsole } from '../engine/consoles'
import { STATUS_TEXT } from '../orchestration/fleet'
import { relativeTo } from '../workbench/paths'
import { Modal } from '../ui/Modal'
import type { DrawerName, ModalName } from './names'
import { isDrawer } from './names'
import { rank, type Target } from './switcher'

const PANELS: Partial<Record<ModalName | DrawerName, string>> = {
  spawn: 'New console', sessions: 'Sessions', presets: 'Presets and playbooks', composer: 'Compose a team', missionMap: 'Mission map', git: 'Source control', ci: 'CI and reviews', loops: 'Loops',
  code: 'Code', markdown: 'Markdown', documents: 'Documents', diagrams: 'Diagrams', memory: 'Memory', knowledge: 'Knowledge', skills: 'Skills', usage: 'Usage', accounts: 'Accounts',
  orchestrator: 'Orchestrator', chat: 'Chat', journal: 'Journal', sweep: 'Morning sweep', settings: 'Settings', help: 'Help: coming from Claude Code'
}

/** Ctrl+Shift+K, from anywhere: a terminal has the keys too, so it is caught before one sees it. */
export function wireSwitcher() {
  window.addEventListener(
    'keydown',
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
      const app = useApp.getState()
      if (!app.project || app.confirms.length) return
      e.preventDefault()
      e.stopPropagation()
      if (app.panel?.name === 'switcher') return app.closePanel()
      // it takes the place of the open panel, which may be an editor
      void (app.panel ? mayDropUnsaved('Close') : Promise.resolve(true)).then((ok) => ok && useApp.getState().openPanel('switcher'))
    },
    true
  )
}

const filesIn = (t: TreeEntry[]): TreeEntry[] => t.flatMap((e) => (e.dir ? filesIn(e.children ?? []) : [e]))

/** One box to get to any console, workspace, panel, file or past conversation. */
export default function SwitcherPanel() {
  const project = useApp((s) => s.project)
  const statuses = useApp((s) => s.statuses)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const [files, setFiles] = useState<TreeEntry[]>([])
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const list = useRef<HTMLDivElement>(null)
  const root = project?.path

  useEffect(() => {
    let alive = true
    if (root) request('fs:tree', root, 8).then((t) => alive && setFiles(filesIn(t)), () => {})
    request('sessions:list').then((s) => alive && setSessions(s), () => {})
    return () => {
      alive = false
    }
  }, [root])

  const targets = useMemo((): Target[] => {
    const app = useApp.getState()
    const consoles = allConsoles()
    return [
      ...consoles
        .map((c): Target => ({ key: c.id, kind: 'Console', label: c.data.name, sub: [agentLabel(c.data.agentId), STATUS_TEXT[statuses[c.id] ?? 'exited'], project?.workspaces.find((w) => w.id === c.workspaceId)?.name].join(' · '), run: () => showConsole(c.id) }))
        .sort((a, b) => Number(statuses[b.key] === 'needs-you') - Number(statuses[a.key] === 'needs-you')),
      ...(project?.workspaces ?? []).map((w): Target => ({ key: w.id, kind: 'Workspace', label: w.name, run: () => app.switchWorkspace(w.id) })),
      ...Object.entries(PANELS).map(([name, label]): Target => ({ key: name, kind: 'Panel', label, run: () => (isDrawer(name) ? app.openDrawer(name, {}) : app.openPanel(name)) })),
      ...files.map((f): Target => ({ key: f.path, kind: 'File', label: f.name, sub: root ? relativeTo(root, f.path) : f.path, run: () => app.openPanel('code', { path: f.path }) })),
      ...sessions.map((s): Target => {
        const here = consoles.find((c) => c.data.sessionId === s.id)
        return { key: `${s.agentId}${s.profileId ?? ''}${s.id}`, kind: 'Session', label: s.title, sub: `${agentLabel(s.agentId)} · ${s.cwd}`, run: () => (here ? showConsole(here.id) : app.openPanel('sessions', { only: s.id })) }
      })
    ]
    // the board itself changes with every camera frame: what is listed is as it was on opening, but for statuses and what loads
  }, [files, sessions, statuses, root]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => rank(targets, query), [targets, query])
  const active = Math.min(at, shown.length - 1)

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active, shown])

  const go = (t: Target | undefined) => {
    if (!t) return
    useApp.getState().closePanel()
    t.run()
  }

  return (
    <Modal title="Go to" icon={<Search size={17} />} width={620} height="60vh">
      <input
        className="input"
        style={{ width: '100%', marginBottom: 8 }}
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="switcher-list"
        aria-activedescendant={shown[active] ? `switch-${active}` : undefined}
        aria-label="Go to a console, workspace, panel, file or session"
        placeholder="Console, workspace, panel, file or session"
        value={query}
        onChange={(e) => (setQuery(e.target.value), setAt(0))}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setAt((active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length))
          else if (e.key === 'Enter') go(shown[active])
          else return
          e.preventDefault()
        }}
      />
      <div id="switcher-list" role="listbox" aria-label="Results" ref={list}>
        {shown.map((t, i) => (
          <div key={t.kind + t.key} id={`switch-${i}`} role="option" aria-selected={i === active} className={`menu-item ${i === active ? 'on' : ''}`} onClick={() => go(t)}>
            <span className="grow" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t.label} <span className="muted small">{t.sub}</span>
            </span>
            <span className="dim small">{t.kind}</span>
          </div>
        ))}
        {!shown.length && <div className="empty">Nothing by that name.</div>}
      </div>
    </Modal>
  )
}
