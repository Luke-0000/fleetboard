import { capabilitiesOf } from '@shared/capabilities'
import { useEffect, useMemo, useState } from 'react'
import { Bot, Check, Download, Minus, Plus, RefreshCw } from 'lucide-react'
import type { Profile } from '@shared/types'
import { AGENTS, validModel } from '@shared/agents'
import { parseTokens } from '@shared/limit'
import { countsTokens } from '../continuity/usageStore'
import { errorText, invoke } from '../lib/api'
import { useApp } from '../state/store'
import { showConsole, spawnConsoles, spawnIsolated } from '../engine/consoles'
import { Modal, Switch } from '../ui/Modal'

const PERMS: Record<string, [string, string]> = {
  ask: ['Ask', 'Asks before it edits or runs things, except what your own settings allow.'],
  edits: ['Accept edits', 'Edits files without asking. Commands still ask.'],
  plan: ['Plan', 'Reads and proposes a plan. Changes nothing until you approve it.'],
  auto: ['Auto', 'Claude Code’s classifier approves what looks safe and stops the rest. Needs a model that supports it.'],
  yolo: ['Skip all prompts', 'Never asks. Use only on work you can throw away.']
}

/** "New console": pick an agent CLI (installed ones first), how many, profile and auto-approval. */
export default function SpawnPanel({ agentId: initial, count: initialCount }: { agentId?: string; count?: number }) {
  const agents = useApp((s) => s.agents)
  const settings = useApp((s) => s.settings)
  const [agentId, setAgentId] = useState(initial ?? settings.defaultAgent)
  const [count, setCount] = useState(initialCount ?? 1)
  const [yolo, setYolo] = useState(settings.autoApprove)
  const [perm, setPerm] = useState(settings.autoApprove ? 'yolo' : 'ask')
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  const [isolated, setIsolated] = useState(false)
  const [limit, setLimit] = useState('')
  const [busy, setBusy] = useState(false)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [profileId, setProfileId] = useState<string>('')
  const [showAll, setShowAll] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    invoke<Profile[]>('profiles:list').then(setProfiles)
  }, [])

  const installed = useMemo(() => new Map(agents.filter((a) => a.path).map((a) => [a.id, a])), [agents])
  const list = useMemo(() => {
    const all = [...AGENTS, ...settings.customAgents]
    const sorted = all.sort((a, b) => Number(installed.has(b.id)) - Number(installed.has(a.id)))
    return showAll ? sorted : sorted.filter((a) => installed.has(a.id))
  }, [installed, showAll, settings.customAgents])
  const agentProfiles = profiles.filter((p) => p.agentId === agentId)
  const selected = list.find((a) => a.id === agentId)

  const tune = selected?.tune
  const limitable = countsTokens(agentId)
  const badLimit = limitable && !!limit.trim() && !parseTokens(limit)
  const spawn = async () => {
    if (busy || badLimit) return
    const opts = {
      agentId,
      count,
      profileId: profileId || undefined,
      limit: limitable ? parseTokens(limit) ?? undefined : undefined,
      ...(tune
        ? { autoApprove: perm === 'yolo', acceptEdits: perm === 'edits', mode: tune.modes.includes(perm) ? perm : undefined, model: model.trim() || undefined, effort: effort || undefined }
        : { autoApprove: yolo })
    }
    let ids: string[]
    setBusy(true)
    try {
      ids = isolated ? await spawnIsolated(opts) : spawnConsoles(opts)
    } catch (e) {
      useApp.getState().toast(errorText(e), 'warn')
      return
    } finally {
      setBusy(false)
    }
    const [first] = ids
    useApp.getState().closePanel()
    if (first) count === 1 ? showConsole(first) : setTimeout(() => useApp.getState().fitAll(), 60)
  }

  return (
    <Modal
      title="New console"
      sub="Each console is the agent's real CLI in a real terminal, on the plan you're already signed into."
      icon={<Bot size={17} />}
      width={620}
      headerRight={
        <button
          className="icon-btn"
          title="Rescan PATH"
          onClick={async () => {
            setRefreshing(true)
            await useApp.getState().refreshAgents(true)
            setRefreshing(false)
          }}
        >
          <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
        </button>
      }
      footer={
        <>
          <div className="row">
            <span className="muted">Count</span>
            <button className="icon-btn" onClick={() => setCount(Math.max(1, count - 1))}>
              <Minus size={14} />
            </button>
            <span className="mono" style={{ width: 18, textAlign: 'center' }}>
              {count}
            </span>
            <button className="icon-btn" onClick={() => setCount(Math.min(12, count + 1))}>
              <Plus size={14} />
            </button>
          </div>
          <span className="spacer" />
          <button className="btn primary" disabled={busy || badLimit || (!!model.trim() && !!tune && !validModel(model.trim())) || (!installed.has(agentId) && agentId !== 'shell')} onClick={spawn}>
            Start {count > 1 ? count : ''} {selected?.name ?? ''}
          </button>
        </>
      }
    >
      <div className="label" style={{ margin: '4px 0 8px' }}>
        Agent
      </div>
      <div className="agent-grid">
        {list.map((a) => {
          const have = installed.get(a.id)
          return (
            <button
              key={a.id}
              className={`agent-card ${agentId === a.id ? 'on' : ''} ${have ? '' : 'missing'}`}
              onClick={() => setAgentId(a.id)}
              onDoubleClick={() => have && (setAgentId(a.id), setTimeout(spawn))}
            >
              <span className="agent-badge" style={{ background: a.color }}>
                {a.name.slice(0, 1)}
              </span>
              <span className="grow" style={{ textAlign: 'left', minWidth: 0 }}>
                <span className="agent-name">{a.name}</span>
                <span className="agent-meta">{have ? have.version ?? a.vendor : 'not installed'}</span>
              </span>
              {agentId === a.id && <Check size={14} color="var(--accent)" />}
            </button>
          )
        })}
      </div>
      <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setShowAll(!showAll)}>
        {showAll ? 'Only installed agents' : `All ${AGENTS.length} agents`}
      </button>
      <div className="small muted" style={{ marginTop: 12 }} role="status"><b>{capabilitiesOf(agentId).tier}:</b> {capabilitiesOf(agentId).detail}</div>
      {selected && !installed.has(selected.id) && selected.install && (
        <div className="hint-box">
          <Download size={14} />
          <span>
            Install with <code className="mono">{selected.install}</code>, sign in once in a console, then rescan.
          </span>
        </div>
      )}

      <div className="settings-rows" style={{ marginTop: 16 }}>
        {agentProfiles.length > 0 && (
          <div className="settings-row">
            <div className="grow">
              <div>Account profile</div>
              <div className="muted small">Each profile has its own sign-in and sessions.</div>
            </div>
            <select className="select" style={{ width: 200 }} value={profileId} onChange={(e) => setProfileId(e.target.value)}>
              <option value="">Default sign-in</option>
              {agentProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {tune && (
          <>
            <div className="settings-row">
              <div className="grow">
                <div>Model and effort</div>
                <div className="muted small">Leave as they are for {selected.name}’s own defaults. Any full model name works too.</div>
              </div>
              <input className="input" style={{ width: 150 }} aria-label="Model" list="spawn-models" placeholder="Default model" value={model} onChange={(e) => setModel(e.target.value)} />
              <datalist id="spawn-models">
                {tune.models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <select className="select" style={{ width: 130 }} aria-label="Effort" value={effort} onChange={(e) => setEffort(e.target.value)}>
                <option value="">Default effort</option>
                {tune.efforts.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <div className="settings-row">
              <div className="grow">
                <div>Permissions</div>
                <div className="muted small">{PERMS[perm]?.[1]}</div>
              </div>
              <select className="select" style={{ width: 200 }} aria-label="Permissions" value={perm} onChange={(e) => setPerm(e.target.value)}>
                {Object.entries(PERMS).map(([id, [label]]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <div className="settings-row">
          <div className="grow">
            <div>Own worktree</div>
            <div className="muted small">Works on a copy of your last commit, on its own branch. Closing the console keeps the work.</div>
          </div>
          <Switch title="Give each console its own git worktree" on={isolated} onChange={setIsolated} />
        </div>
        {limitable && (
          <div className="settings-row">
            <div className="grow">
              <div>Token limit</div>
              <div className="muted small">{badLimit ? 'Type a number such as 500k or 5M.' : 'Pauses the console once it has used this many, cache reads included. Resume gives it as many again.'}</div>
            </div>
            <input className="input" style={{ width: 130 }} aria-label="Token limit" aria-invalid={badLimit} placeholder="No limit" value={limit} onChange={(e) => setLimit(e.target.value)} />
          </div>
        )}
        {selected?.yoloArgs && !tune && (
          <div className="settings-row">
            <div className="grow">
              <div>Auto-approve</div>
              <div className="muted small">
                Starts with <code className="mono">{selected.yoloArgs.join(' ')}</code>. The agent stops asking before it edits or runs things.
              </div>
            </div>
            <Switch title="Automatically approve this console" on={yolo} onChange={setYolo} />
          </div>
        )}
      </div>
    </Modal>
  )
}
