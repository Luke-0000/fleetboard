import { LayoutGrid, Lightbulb, Map as MapIcon, Minus, Plus, Scan } from 'lucide-react'
import { draftInBar } from '../voice/bar'
import { zoomToSelection } from '../board/Board'
import { useApp, activeWs } from '../state/store'
import { consoleNodes, pauseAll, resumeAll, spawnConsoles } from '../engine/consoles'
import { CommandBar } from '../voice/CommandBar'
import { BranchBadge } from './BranchBadge'
import { CiBadge } from './CiBadge'
import { InboxTray } from '../fleet/InboxTray'
import { clearFinished, finishedConsoles, tidyBoard } from '../board/tidy'
import { AmbientLine } from '../fleet/AmbientLine'
import { useGoalIdeas } from './goalIdeas'
import { useInbox } from '../fleet/inboxModel'

/** Group the selected consoles into a new team (or open the composer when nothing is selected). */
export function groupSelection() {
  const app = useApp.getState()
  const ws = activeWs()
  if (!ws) return
  const sel = ws.nodes.filter((n) => app.selection.includes(n.id) && n.type === 'console')
  if (!sel.length) return app.openPanel('composer')
  const pad = 24
  const x = Math.min(...sel.map((n) => n.x)) - pad
  const y = Math.min(...sel.map((n) => n.y)) - pad - 34
  const id = app.addGroup({ name: `Group ${ws.groups.length + 1}`, role: 'General', x, y, w: 10, h: 10 })
  sel.forEach((n) => app.updateNode(n.id, { groupId: id }))
  app.fitGroup(id)
  app.setSelection([id])
}

export function BottomBar() {
  const app = useApp.getState()
  const hint = useApp((s) => s.project?.extras.hintDismissed)
  const tray = useInbox((s) => s.items.length > 0)
  // a selector that ignores its argument still runs on every change to the app store, which is where
  // statuses and the board live; the bar re-renders only when the count changes
  const finished = useApp(() => finishedConsoles().length)
  const idea = useGoalIdeas()[0]
  const picked = useApp((s) => consoleNodes().some((n) => s.selection.includes(n.id)))
  const running = useApp((s) => consoleNodes().some((n) => s.live[n.id] && s.statuses[n.id] !== 'paused'))
  const paused = useApp((s) => consoleNodes().some((n) => s.statuses[n.id] === 'paused'))
  return (
    <div className={`bottombar ${tray ? 'with-tray' : ''}`}>
      {!hint && !tray && (
        <div className="try-hint">
          Try{' '}
          <button className="try-idea" title="Put it in the bar" onClick={() => draftInBar(idea?.text ?? 'add tests for the parser')}>
            "{idea?.text ?? 'add tests for the parser'}"
          </button>{' '}
          · or press <span className="kbd">?</span> for what you know from Claude Code
          <button className="ws-x" onClick={() => app.setProjectExtra('hintDismissed', true)}>
            ×
          </button>
        </div>
      )}
      <div className="chip-row" style={tray ? { display: 'none' } : undefined}>
        <button className="chip" onClick={() => app.openPanel('spawn')}>
          New console
        </button>
        <button className="chip" title="Find any Claude Code, Codex or Gemini CLI conversation on this computer, and resume it here" onClick={() => app.openPanel('sessions')}>
          Sessions
        </button>
        <button
          className="chip"
          onClick={() => {
            const ids = spawnConsoles({ count: 4 })
            if (ids.length) setTimeout(() => useApp.getState().fitAll(), 50)
          }}
        >
          Start 4
        </button>
        <button className="chip" title={picked ? 'Make the selected consoles a group' : 'Pick up to 12 consoles and what each is for'} onClick={groupSelection}>
          {picked ? 'Group' : 'New team'}
        </button>
        <button
          className="chip"
          title="A panel of three agents brainstorms a topic; Oracle ranks the ideas"
          onClick={() => draftInBar('brainstorm ', true)}
        >
          <Lightbulb size={12} /> Brainstorm
        </button>
        <button className="chip" onClick={() => app.openPanel('presets')}>
          Presets
        </button>
        {running && (
          <button className="chip" onClick={() => pauseAll()}>
            Pause all
          </button>
        )}
        {paused && (
          <button className="chip" title="Let the paused consoles go on" onClick={() => resumeAll()}>
            Unpause all
          </button>
        )}
        <button className="chip" onClick={() => app.openPanel('memory')}>
          Memory
        </button>
        <button className="chip" title="Pack the board into rows, keeping teams and groups together (one Undo)" onClick={tidyBoard}>
          <LayoutGrid size={12} /> Tidy
        </button>
        {finished > 0 && (
          <button className="chip" title="Remove the consoles whose programs have ended" onClick={clearFinished}>
            Clear {finished} finished
          </button>
        )}
      </div>
      <div className="bar-stack">
        <AmbientLine />
        <InboxTray />
        <CommandBar />
      </div>
    </div>
  )
}

export function ZoomControl() {
  const zoom = useApp((s) => s.project?.workspaces.find((w) => w.id === s.project?.activeWorkspaceId)?.camera.zoom ?? 1)
  const showMap = useApp((s) => s.settings.showMinimap)
  const app = useApp.getState()
  return (
    <div className="zoom-control">
      <button className="icon-btn sm" title="Zoom out" onClick={() => app.zoomAt(1 / 1.25)}>
        <Minus size={13} />
      </button>
      <button
        className="zoom-val"
        onClick={() => (app.selection.length ? zoomToSelection() : app.zoomAt(1 / zoom))}
        title="100% (or zoom to the selection)"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button className="icon-btn sm" title="Zoom in" onClick={() => app.zoomAt(1.25)}>
        <Plus size={13} />
      </button>
      <button className="icon-btn sm" title="Zoom extents (Z E · Home · double-middle-click)" onClick={() => app.fitAll()}>
        <Scan size={13} />
      </button>
      <button
        className={`icon-btn sm ${showMap ? 'on' : ''}`}
        title="Minimap"
        onClick={() => app.setSettings({ showMinimap: !showMap })}
      >
        <MapIcon size={13} />
      </button>
    </div>
  )
}

export function BottomLeft() {
  return (
    <div className="bottom-left">
      <BranchBadge />
      <CiBadge />
    </div>
  )
}
