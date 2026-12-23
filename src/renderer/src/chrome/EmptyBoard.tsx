import { useEffect, useState } from 'react'
import type { SessionSummary } from '@shared/types'
import { request } from '../lib/api'
import { useApp } from '../state/store'
import { agentLabel } from '../engine/consoles'
import { draftInBar, startOne } from '../voice/bar'
import { sameFolder } from '../workbench/paths'
import { useGoalIdeas } from './goalIdeas'

/**
 * An empty board starts like a terminal does: a new conversation, the last one had here, or one looked
 * up. Below that, goals taken from the repo (goalIdeas.ts), and the ways to start several agents.
 */
export function EmptyBoard() {
  const app = useApp.getState()
  const ideas = useGoalIdeas()
  const root = useApp((s) => s.project?.path)
  const agent = useApp((s) => agentLabel(s.settings.defaultAgent))
  const [last, setLast] = useState<SessionSummary | null>(null)
  useEffect(() => {
    let alive = true
    setLast(null)
    if (root) request('sessions:list').then((all) => alive && setLast(all.filter((s) => sameFolder(s.cwd, root)).sort((a, b) => b.at - a.at)[0] ?? null), () => {})
    return () => {
      alive = false
    }
  }, [root])
  return (
    <div className="empty-board">
      <div className="empty-title">
        What do you want to <em>work on?</em>
      </div>
      <div className="row" style={{ justifyContent: 'center', gap: 8, marginBottom: 18 }}>
        <button className="btn primary" onClick={() => startOne(undefined, true)}>
          Start {agent}
        </button>
        {last && (
          // through Sessions, which says when it may still be open somewhere else
          <button className="btn" title={`Continue “${last.title}”`} style={{ maxWidth: 280 }} onClick={() => app.openPanel('sessions', { only: last.id })}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Continue “{last.title}”</span>
          </button>
        )}
        <button className="btn" onClick={() => app.openPanel('sessions')}>
          Resume…
        </button>
      </div>
      {ideas.length > 0 && (
        <div className="eb-ideas">
          {ideas.map((g) => (
            <button key={g.text} className="eb-idea" onClick={() => draftInBar(g.text)}>
              <span className="eb-idea-text">{g.text}</span>
              <span className="eb-idea-why">{g.why}</span>
            </button>
          ))}
          <div className="dim eb-note">Pick one to put it in the bar, or type your own there.</div>
        </div>
      )}
      <div className="row dim" style={{ justifyContent: 'center', gap: 6, fontSize: 12 }}>
        Several agents at once:
        <button className="btn ghost sm" onClick={() => app.openPanel('composer')}>
          Compose a team
        </button>
        <button className="btn ghost sm" onClick={() => app.openPanel('presets')}>
          Presets
        </button>
      </div>
      <div className="dim" style={{ marginTop: 14, fontSize: 12 }}>
        Scroll to zoom · Middle-drag to pan · Double-middle-click to fit · <span className="kbd">?</span> for what you know from Claude Code
      </div>
    </div>
  )
}
