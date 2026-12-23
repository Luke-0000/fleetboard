import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AppWindow, ArrowLeft, ArrowUpCircle, Briefcase, ChevronDown, Folder, Minus, Plus, Settings, Smartphone, Square, X } from 'lucide-react'
import type { UpdateCheck } from '../../../main/update'
import { invoke, on, IS_WIN } from '../lib/api'
import { allConsoles, useApp } from '../state/store'
import { UsagePill } from './UsagePill'
import { closeWorkspaceAsking } from './closeWorkspace'
import { popOut } from '../engine/popouts'

/** A workspace tab as a string (id, name, its console ids): the project object is new on every camera frame, and a string only changes when the tab does. */
const SEP = '\u0001'
const tabOf = (w: { id: string; name: string; nodes: { id: string; type: string }[] }) => [w.id, w.name, w.nodes.filter((n) => n.type === 'console').map((n) => n.id).join(',')].join(SEP)

export function TopBar() {
  const projectId = useApp((s) => s.project?.id ?? '')
  const projectName = useApp((s) => s.project?.name ?? '')
  const activeWorkspaceId = useApp((s) => s.project?.activeWorkspaceId ?? '')
  const tabs = useApp(useShallow((s) => (s.project?.workspaces ?? []).map(tabOf))).map((t) => {
    const [id = '', name = '', consoles = ''] = t.split(SEP)
    return { id, name, consoles: consoles ? consoles.split(',') : [] }
  })
  const projects = useApp((s) => s.projects)
  const live = useApp((s) => s.live)
  const statuses = useApp((s) => s.statuses)
  const liveCount = Object.keys(live).length
  const needsYou = Object.entries(statuses).filter(([id, st]) => st === 'needs-you' && live[id]).length
  const [projMenu, setProjMenu] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const app = useApp.getState()
  const pendingResume = allConsoles().filter((c) => !live[c.id] && c.data.launch === 'ask').length

  return (
    <div className="topbar">
      <button className="btn ghost sm no-drag" onClick={() => app.closeProject()}>
        <ArrowLeft size={14} /> Back to home
      </button>
      <div className="no-drag" style={{ position: 'relative' }}>
        <button className="btn ghost sm" onClick={() => setProjMenu(!projMenu)}>
          <Folder size={13} /> {projectName} <ChevronDown size={12} />
        </button>
        {projMenu && (
          <div className="menu" style={{ top: 32, left: 0, width: 280 }} onMouseLeave={() => setProjMenu(false)}>
            <div className="menu-label label">Projects</div>
            {projects.map((p) => (
              <button
                key={p.id}
                className={`menu-item ${p.id === projectId ? 'on' : ''}`}
                onClick={() => {
                  setProjMenu(false)
                  // it asks about unsaved work and saves this board itself: one question, not two
                  void app.openProject(p.path)
                }}
              >
                <Folder size={13} className="ic" />
                <span className="grow">{p.name}</span>
                <span className="dim mono" style={{ fontSize: 11 }}>
                  {p.consoles}
                </span>
              </button>
            ))}
            <div className="menu-sep" />
            <button
              className="menu-item"
              onClick={async () => {
                setProjMenu(false)
                const dir = await invoke<string | null>('dialog:openFolder')
                if (dir) void app.openProject(dir)
              }}
            >
              <Plus size={13} className="ic" /> Open folder…
            </button>
          </div>
        )}
      </div>
      <div className="ws-tabs no-drag">
        {tabs.map((w) => {
          const active = w.id === activeWorkspaceId
          const count = w.consoles.filter((id) => live[id]).length
          return (
            <div
              key={w.id}
              className={`ws-tab ${active ? 'on' : ''}`}
              onClick={() => app.switchWorkspace(w.id)}
              onDoubleClick={() => setRenaming(w.id)}
            >
              {renaming === w.id ? (
                <RenameInput
                  value={w.name}
                  onDone={(v) => {
                    app.renameWorkspace(w.id, v || w.name)
                    setRenaming(null)
                  }}
                />
              ) : (
                <span>{w.name}</span>
              )}
              {count > 0 && <span className="ws-badge">{count}</span>}
              {active && w.consoles.length > 0 && (
                <button
                  className="ws-x"
                  title="Show this workspace's consoles in their own window"
                  onClick={(e) => {
                    e.stopPropagation()
                    popOut('workspace', w.id)
                  }}
                >
                  <AppWindow size={11} />
                </button>
              )}
              {tabs.length > 1 && (
                <button
                  className="ws-x"
                  title="Close workspace"
                  onClick={(e) => {
                    e.stopPropagation()
                    void closeWorkspaceAsking(w.id)
                  }}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          )
        })}
        <button className="icon-btn sm" title="New workspace" onClick={() => app.addWorkspace()}>
          <Plus size={14} />
        </button>
      </div>
      <button className="btn ghost sm no-drag" onClick={() => app.closeProject()}>
        <X size={13} /> Close
      </button>

      <div className="spacer drag" />
      <PhoneInboxChip />

      {pendingResume > 0 && (
        <div className="resume-banner no-drag">
          <span>
            Resume {pendingResume === 1 ? 'the last conversation' : `all ${pendingResume} conversations`}?
          </span>
          <button className="btn sm primary" onClick={() => resumeAll(true)}>
            Yes
          </button>
          <button className="btn sm" onClick={() => resumeAll(false)}>
            No
          </button>
        </div>
      )}
      {needsYou > 0 && (
        <button className="needs-badge no-drag" onClick={() => app.openPanel('missionMap', { filter: 'needs-you' })}>
          <span className="dot" style={{ background: 'var(--warn)' }} /> {needsYou} need{needsYou === 1 ? 's' : ''} you
        </button>
      )}
      <div className="live-count no-drag" title="Consoles with a running process" onClick={() => app.openPanel('missionMap')}>
        <span className="dot live" /> {liveCount} live
      </div>
      <div className="no-drag">
        <UsagePill />
      </div>
      <button className="icon-btn no-drag" title="Accounts" onClick={() => app.openDrawer('accounts')}>
        <Briefcase size={15} />
      </button>
      <UpdateChip />
      <button className="icon-btn no-drag" title="Settings" onClick={() => app.openPanel('settings')}>
        <Settings size={15} />
      </button>
      <WindowControls />
    </div>
  )
}

/**
 * Shown only when a release newer than this build exists. Checked once a launch — a release does not
 * appear often enough to poll for — and it opens the release page, since the installer is unsigned and
 * the repo is private: downloading it is the user's own signed-in browser's job, not ours.
 */
function UpdateChip() {
  const [out, setOut] = useState<UpdateCheck | null>(null)
  useEffect(() => {
    invoke<UpdateCheck>('update:check').then(setOut, () => {})
  }, [])
  const rel = out?.newer
  if (!rel) return null
  return (
    <button
      className="needs-badge no-drag"
      title={`${rel.tag} is out. You are running ${out?.current}. Opens its release page.`}
      onClick={() => (rel.url ? void invoke('shell:openExternal', rel.url) : useApp.getState().openPanel('settings'))}
    >
      <ArrowUpCircle size={12} /> {rel.tag}
    </button>
  )
}

/** Answer the reopen prompt for every console waiting on it. */
function resumeAll(yes: boolean) {
  const app = useApp.getState()
  for (const c of allConsoles()) {
    if (!app.live[c.id] && c.data.launch === 'ask') {
      // the console node (now or when its workspace is shown) launches accordingly
      updateConsoleLaunch(c.workspaceId, c.id, yes ? 'resume' : 'fresh')
    }
  }
}

function updateConsoleLaunch(workspaceId: string, id: string, launch: 'resume' | 'fresh') {
  // it is a choice about a console in another workspace, and it used to be live only: nothing saved it
  useApp.getState().mutateWsById(workspaceId, (w) => ({ ...w, nodes: w.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, launch } } : n)) }))
}

function RenameInput({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.select(), [])
  return (
    <input
      ref={ref}
      className="title-input"
      defaultValue={value}
      onBlur={(e) => onDone(e.target.value.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      onClick={(e) => e.stopPropagation()}
    />
  )
}

export function WindowControls() {
  // Windows draws its own buttons (titleBarOverlay); this leaves room for them
  if (IS_WIN) return <div className="win-overlay-space" />
  return (
    <div className="win-controls no-drag">
      <button className="icon-btn sm" onClick={() => invoke('win:minimize')}>
        <Minus size={13} />
      </button>
      <button className="icon-btn sm" onClick={() => invoke('win:maximize')}>
        <Square size={11} />
      </button>
      <button className="icon-btn sm close" onClick={() => invoke('win:close')}>
        <X size={14} />
      </button>
    </div>
  )
}

/** Shown while the phone Inbox is serving, so it is never on unnoticed. */
function PhoneInboxChip() {
  const [running, setRunning] = useState(false)
  useEffect(() => {
    invoke<{ running: boolean }>('remote:status').then((s) => setRunning(s.running), () => {})
    return on('remote:status', (s: { running: boolean }) => setRunning(s.running))
  }, [])
  if (!running) return null
  return (
    <button className="needs-badge no-drag" title="The Inbox is open to your phone. Settings → Phone Inbox" onClick={() => useApp.getState().openPanel('settings')}>
      <Smartphone size={12} /> Phone
    </button>
  )
}
