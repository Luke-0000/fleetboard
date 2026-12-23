import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { AppWindow, Copy, FileDiff, Gauge, GitFork, GitMerge, Pause, Play, RotateCcw } from 'lucide-react'
import type { ConsoleData, SessionContext } from '@shared/types'
import { agentById } from '@shared/agents'
import { request, errorText, invoke, IS_WIN } from '../lib/api'
import { useApp } from '../state/store'
import { agentColor, agentLabel, onConsoleData, spawnConsoles, startConsole } from '../engine/consoles'
import type { NodeProps } from './types'
import { useFleet } from '../engine/fleet'
import { useActivity } from '../engine/activity'
import { delivering, restarting, useModels } from '../engine/tune'
import { popIn, popOut, popoutOf, usePopouts, windows } from '../engine/popouts'
import { diffLabel } from '@shared/live'
import { currentTerminalTheme } from '../ui/theme'
import { STATUS_TEXT } from '../orchestration/fleet'
import { newLimit, parseTokens } from '@shared/limit'
import { countsTokens } from '../continuity/usageStore'
import { fmtTokens } from '../continuity/format'

type Props = Pick<NodeProps<ConsoleData>, 'node'>

/** The console on the board, or a note of which window it is in: one terminal at a time, or the two would fight over its size. */
export default function ConsoleNode({ node }: Props) {
  const out = usePopouts((s) => popoutOf(s.open, node.id))
  if (!out) return <ConsoleTerminal node={node} />
  return (
    <div className="console-body">
      <div className="console-overlay">
        <div className="console-ask">
          <div>Open in its own window.</div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn sm" onClick={() => popIn(out)}>
              Bring back
            </button>
            <button className="btn sm primary" onClick={() => windows.get(out)?.focus()}>
              Show it
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ConsoleTerminal({ node }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const live = useApp((s) => !!s.live[node.id])
  const status = useApp((s) => s.statuses[node.id])
  const fontSize = useApp((s) => s.settings.fontSize)
  const themeKey = useApp((s) => `${s.settings.theme}|${s.settings.accent}`)
  const [phase, setPhase] = useState<'boot' | 'ask' | 'running' | 'exited'>('boot')
  const agent = agentById(node.data.agentId, useApp.getState().settings.customAgents)

  // Create the terminal once and attach to (or start) the PTY.
  useEffect(() => {
    const term = new Terminal({
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', monospace",
      fontSize,
      lineHeight: 1.15,
      theme: currentTerminalTheme(),
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 8000,
      macOptionIsMeta: true,
      drawBoldTextInBrightColors: false
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((_e, uri) => invoke('shell:openExternal', uri)))
    term.open(host.current!)
    termRef.current = term
    fitRef.current = fit
    try {
      fit.fit()
    } catch {
      /* not laid out yet */
    }

    // Let the CLI see Shift+Enter as a newline the way it does in common terminals.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown' && e.key === 'Enter' && e.shiftKey) {
        window.fb.send('pty:write', node.id, '\x1b\r')
        return false
      }
      const key = e.ctrlKey && !e.altKey && !e.metaKey ? e.key.toLowerCase() : ''
      // Copy and paste as in the terminals people come from: Ctrl+Shift+C / V, and on Windows Ctrl+C
      // with text selected and Ctrl+V. Anything else, Ctrl+C with nothing selected included, is the CLI's.
      if (key === 'c' && (e.shiftKey || (IS_WIN && term.hasSelection()))) {
        if (e.type === 'keydown' && term.hasSelection()) {
          // the clipboard of the window it is in: the board's refuses while another window has the focus
          void term.element?.ownerDocument.defaultView?.navigator.clipboard.writeText(term.getSelection()).catch(() => useApp.getState().toast('Could not copy.', 'warn'))
          term.clearSelection()
        }
        e.preventDefault()
        return false
      }
      // left to the browser, which pastes: xterm would send ^V
      if (key === 'v' && (e.shiftKey || IS_WIN)) return false
      return true
    })
    // a picture has no text to paste: Claude Code reads it off the clipboard itself, on its own key
    const onPaste = (e: ClipboardEvent) => {
      const d = e.clipboardData
      if (node.data.agentId !== 'claude' || !d || d.getData('text/plain') || ![...d.items].some((i) => i.type.startsWith('image/'))) return
      e.preventDefault()
      e.stopPropagation()
      window.fb.send('pty:write', node.id, IS_WIN ? '\x1bv' : '\x16')
    }
    const box = host.current!
    box.addEventListener('paste', onPaste, true)
    const offInput = term.onData((d) => window.fb.send('pty:write', node.id, d))
    const offResize = term.onResize(({ cols, rows }) => window.fb.send('pty:resize', node.id, cols, rows))
    // Output that arrives while the buffer is being fetched is held, not written ahead of it: written
    // straight away it came out before the replay and then again inside it.
    let held: string[] | null = []
    const offData = onConsoleData(node.id, (d) => (held ? held.push(d) : term.write(d)))
    /** the replay is in: what was held is written, less what the buffer already ends with */
    const release = (buffer: string | null) => {
      const pendingOut = (held ?? []).join('')
      held = null
      if (pendingOut && !(buffer ?? '').endsWith(pendingOut)) term.write(pendingOut)
    }

    let cancelled = false
    ;(async () => {
      const buffer = await request('pty:buffer', node.id)
      if (cancelled) return
      if (buffer !== null) term.write(buffer)
      release(buffer)
      if (buffer !== null) {
        setPhase('running')
        // started elsewhere, or before a reload: how it was started is the main process's to say
        const info = await request('pty:info', node.id)
        if (cancelled) return
        useApp.getState().setLive(node.id, true, !!info?.autoApproves)
        // started elsewhere (a team console the fleet launched): a reopened board asks before resuming it too
        if (node.data.launch !== 'ask') useApp.getState().updateNodeData(node.id, { launch: 'ask' })
        return
      }
      if (node.data.launch === 'resume') launch(true)
      else if (node.data.launch === 'ask') setPhase('ask')
      else launch(false)
    })()

    // the window the terminal is in, which may not be this one: an observer reports with its own window's frames
    const view = host.current!.ownerDocument.defaultView as (Window & typeof globalThis) | null
    const ro = new (view ?? window).ResizeObserver(() => {
      try {
        fit.fit()
      } catch {
        /* hidden */
      }
    })
    ro.observe(host.current!)
    return () => {
      cancelled = true
      box.removeEventListener('paste', onPaste, true)
      ro.disconnect()
      offInput.dispose()
      offResize.dispose()
      offData()
      term.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id])

  useEffect(() => {
    if (termRef.current && termRef.current.options.fontSize !== fontSize) {
      termRef.current.options.fontSize = fontSize
      fitRef.current?.fit()
    }
  }, [fontSize])
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = currentTerminalTheme()
  }, [themeKey])

  // The top bar's "Resume all conversations?" answers for every waiting console.
  useEffect(() => {
    if (phase !== 'ask') return
    if (node.data.launch === 'resume') launch(true)
    else if (node.data.launch === 'fresh') launch(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.data.launch, phase])

  useEffect(() => {
    if (status === 'exited' && phase === 'running') setPhase('exited')
    // ended to change its model or effort: straight back to the same conversation
    if (phase === 'exited' && restarting.has(node.id)) launch(true)
    // started again, and what was heard of the last one's end came late
    else if (phase === 'exited' && live && status !== 'exited') setPhase('running')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, phase, live])

  // Deliver a queued first prompt (spawn with a prompt, a handoff's brief). The main process waits until
  // the CLI can take input and makes sure Enter took: typed at the first "idle", Claude Code could drop it.
  useEffect(() => {
    const pending = node.data.pendingPrompt
    if (!pending || !live) return
    useApp.getState().updateNodeData(node.id, { pendingPrompt: undefined })
    delivering.add(node.id)
    // a moment longer: it is typed, then submitted
    const sent = () => setTimeout(() => delivering.delete(node.id), 3000)
    invoke<boolean>('pty:deliver', node.id, pending.trim()).finally(sent).then(
      (ok) => !ok && useApp.getState().toast(`${node.data.name} did not start in time; its first message was not sent`, 'warn'),
      () => {}
    )
  }, [live, node.id, node.data])

  async function launch(resume: boolean) {
    const term = termRef.current!
    restarting.delete(node.id)
    setPhase('running')
    if (resume) term.write('\x1b[38;2;255;106;69m⟳ Restoring console, picking up the last conversation…\x1b[0m\r\n')
    try {
      await startConsole(node, term.cols, term.rows, resume)
      // From now on a reopened board asks before resuming.
      useApp.getState().updateNodeData(node.id, { launch: 'ask', forkFrom: undefined })
    } catch (e) {
      const why = errorText(e)
      term.write(`\r\n\x1b[31mCould not start ${agentLabel(node.data.agentId)}: ${why}\x1b[0m\r\n`)
      setPhase('exited')
    }
  }

  return (
    <div className="console-body no-board-wheel" onMouseDown={() => termRef.current?.focus()}>
      {/* a live terminal is left alone: xterm paints into a canvas, and the glyph grid would
          redraw it character by character every launch */}
      <div ref={host} className="console-term" data-terminal data-ascii="skip" />
      {phase === 'ask' && (
        <div className="console-overlay">
          <div className="console-ask">
            <div className="row" style={{ gap: 10 }}>
              <RotateCcw size={16} color="var(--accent)" />
              <div>
                <div style={{ fontWeight: 600 }}>{agent?.resumeArgs ? 'Resume last conversation?' : 'Start this console?'}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {agent?.resumeArgs ? `${agentLabel(node.data.agentId)} can pick up where it left off.` : 'This console waits for you to start a new session.'}
                </div>
              </div>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn sm" onClick={() => launch(false)}>
                New session
              </button>
              {agent?.resumeArgs && <button className="btn sm primary" onClick={() => launch(true)}>Resume</button>}
            </div>
          </div>
        </div>
      )}
      {phase === 'exited' && (
        <div className="console-exited">
          <span className="muted">Process exited.</span>
          <button className="btn sm" onClick={() => launch(false)}>
            Restart
          </button>
          {agent?.resumeArgs && (
            <button className="btn sm" onClick={() => launch(true)}>
              Resume
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function ConsoleHeader({ node }: Props) {
  const status = useApp((s) => s.statuses[node.id]) ?? (useApp.getState().live[node.id] ? 'idle' : 'exited')
  const [editing, setEditing] = useState(false)
  // what it is doing, while it works: a CLI whose output does not say keeps the plain status
  const doing = useActivity((s) => (status === 'working' ? s.of[node.id] : undefined))
  // what its process was started with while it runs; what it would be started with otherwise
  const approving = useApp((s) => (s.live[node.id] ? !!s.approving[node.id] : undefined))
  // auto mode counts as approving too (main/pty.ts), and is named for what it is
  const auto = node.data.mode === 'auto' && !node.data.autoApprove
  const yolo = auto ? false : approving ?? node.data.autoApprove ?? useApp.getState().settings.autoApprove
  return (
    <div className={`row grow st-${status}`} style={{ gap: 7, minWidth: 0 }}>
      <span className="agent-dot" style={{ background: agentColor(node.data.agentId) }} />
      {editing ? (
        <input
          className="title-input"
          autoFocus
          defaultValue={node.data.name}
          onBlur={(e) => {
            useApp.getState().updateNodeData(node.id, { name: e.target.value.trim() || node.data.name })
            setEditing(false)
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          onMouseDown={(e) => e.stopPropagation()}
        />
      ) : (
        <span className="node-title" onDoubleClick={() => setEditing(true)}>
          {node.data.name}
        </span>
      )}
      <span className="node-sub">{[agentLabel(node.data.agentId), node.data.model !== 'default' && node.data.model, node.data.effort].filter(Boolean).join(' · ')}</span>
      <FleetBadge id={node.id} />
      {yolo && agentById(node.data.agentId)?.yoloArgs && <span className="pill yolo">yolo</span>}
      {!yolo && node.data.acceptEdits && agentById(node.data.agentId)?.editsArgs && <span className="pill">edits</span>}
      {!yolo && !node.data.acceptEdits && node.data.mode && <span className="pill">{node.data.mode}</span>}
      {node.data.soloBranch && (
        <span className="pill" title={`Its own worktree, on branch ${node.data.soloBranch}\n${node.data.cwd}`}>
          worktree
        </span>
      )}
      <span className="spacer" />
      <ContextMeter node={node} status={status} />
      <LimitPill node={node} />
      <span className="status-pill" title={doing}>
        <span className="status-dot" />
        {doing ? <span className="status-doing">{doing}</span> : STATUS_TEXT[status]}
      </span>
    </div>
  )
}

/** How much this conversation has in context, read from Claude Code's own log after each turn. */
function ContextMeter({ node, status }: { node: NodeProps<ConsoleData>['node']; status: string }) {
  const { agentId, sessionId, profileId } = node.data
  const [ctx, setCtx] = useState<SessionContext | null>(null)
  useEffect(() => {
    if (agentId !== 'claude' || !sessionId) return setCtx(null)
    let alive = true
    const read = () => request('sessions:context', sessionId, profileId).then((c) => {
      if (!alive) return
      setCtx(c)
      if (c) useModels.setState({ [node.id]: c.model })
    }, () => {})
    void read()
    // a long turn grows it too
    const t = status === 'working' ? setInterval(read, 30_000) : undefined
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [node.id, agentId, sessionId, profileId, status])
  if (!ctx) return null
  return (
    <span className="node-sub" title={`${ctx.tokens.toLocaleString()} tokens in context at the last reply (${ctx.model})`}>
      {ctx.tokens < 1000 ? ctx.tokens : `${Math.round(ctx.tokens / 1000)}k`} ctx
    </span>
  )
}

/** What it has used of its token limit; click to set, change or clear one. */
function LimitPill({ node }: Props) {
  const [editing, setEditing] = useState(false)
  const { agentId, limit, command } = node.data
  if (!countsTokens(agentId) || command) return null
  if (editing) {
    const shown = limit ? fmtTokens(limit.tokens) : ''
    const done = (value: string | null) => {
      setEditing(false)
      // the field shows a rounded figure: left as it was, it changes nothing
      if (value === null || value === shown) return
      const tokens = parseTokens(value)
      if (value.trim() && !tokens) return useApp.getState().toast('Type a number such as 500k or 5M, or nothing for no limit.', 'warn')
      if (tokens !== limit?.tokens) useApp.getState().updateNodeData(node.id, { limit: tokens ? newLimit(tokens) : undefined })
    }
    return (
      <input
        className="title-input"
        style={{ width: 70 }}
        autoFocus
        aria-label="Token limit"
        placeholder="500k, 5M"
        defaultValue={shown}
        onMouseDown={(e) => e.stopPropagation()}
        onBlur={(e) => done(e.target.value)}
        onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' && (e.stopPropagation(), done(null)))}
      />
    )
  }
  return (
    <button
      className={limit ? `pill ${limit.hit ? 'yolo' : ''}` : 'icon-btn sm'}
      aria-label="Set a token limit"
      title={limit ? `${limit.used.toLocaleString()} of ${limit.tokens.toLocaleString()} tokens used, cache reads included.${limit.hit ? ' Paused: Resume gives it as many again.' : ''} Click to change.` : 'Set a token limit'}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={() => setEditing(true)}
    >
      {limit ? `${fmtTokens(limit.used)} / ${fmtTokens(limit.tokens)}` : <Gauge size={12} />}
    </button>
  )
}

export function ConsoleActions({ node }: NodeProps<ConsoleData>) {
  const status = useApp((s) => s.statuses[node.id])
  const live = useApp((s) => !!s.live[node.id])
  // a team member's conversation is about its role in the team, which a copy would not have
  const member = useFleet((s) => !!s.state?.members[node.id])
  return (
    <>
      {live && (
        <button
          className="icon-btn sm"
          title={status === 'paused' ? 'Resume' : 'Pause'}
          onClick={() => invoke(status === 'paused' ? 'pty:resume' : 'pty:pause', node.id)}
        >
          {status === 'paused' ? <Play size={13} /> : <Pause size={13} />}
        </button>
      )}
      <button
        className="icon-btn sm"
        title="Review its changes"
        onClick={() => useApp.getState().openDrawer('git', { path: node.data.cwd })}
      >
        <FileDiff size={13} />
      </button>
      {node.data.soloBranch && (
        <button className="icon-btn sm" title="Finish its worktree: merge it, or open a pull request" onClick={() => useApp.getState().openPanel('finish', { id: node.id })}>
          <GitMerge size={13} />
        </button>
      )}
      <button className="icon-btn sm" title="Open in its own window" onClick={() => popOut('console', node.id)}>
        <AppWindow size={13} />
      </button>
      {!member && node.data.sessionId && agentById(node.data.agentId)?.session?.fork && (
        <button
          className="icon-btn sm"
          title="Fork: a new console with a copy of this conversation"
          onClick={() => {
            const { agentId, profileId, model, effort, mode, acceptEdits, autoApprove, cwd, soloBranch, sessionId, limit } = node.data
            spawnConsoles({ agentId, profileId, model, effort, mode, acceptEdits, autoApprove, limit: limit?.tokens, places: [{ cwd, soloBranch }], forkFrom: sessionId, at: { x: node.x + node.w + 24, y: node.y } })
          }}
        >
          <GitFork size={13} />
        </button>
      )}
      <button
        className="icon-btn sm"
        title="Duplicate"
        onClick={() =>
          spawnConsoles({ agentId: node.data.agentId, profileId: node.data.profileId, model: node.data.model, effort: node.data.effort, mode: node.data.mode, limit: node.data.limit?.tokens, group: node.groupId, at: { x: node.x + node.w + 24, y: node.y } })
        }
      >
        <Copy size={13} />
      </button>
    </>
  )
}

/**
 * LEAD / WORKER / REVIEWER badge with the member's task as a tooltip, and a working worker's changes
 * so far: its worktree is invisible until Ready otherwise, and Ready should confirm, not reveal.
 */
function FleetBadge({ id }: { id: string }) {
  const m = useFleet((s) => s.state?.members[id])
  if (!m || m.status === 'closed') return null
  const diff = m.role === 'worker' && m.status === 'working' ? diffLabel(m.diff) : ''
  return (
    <>
      <span className={`pill fleet-${m.role}`} title={m.task}>
        {m.role}
      </span>
      {diff && (
        <span className="fleet-diff" title="Changed in its worktree so far, not yet reported">
          {diff}
        </span>
      )}
    </>
  )
}
