import { agentById } from '@shared/agents'
import type { ConsoleData } from '@shared/types'
import { prettyModel } from '../continuity/format'
import { useFleet } from '../engine/fleet'
import { tuneConsole, useModels } from '../engine/tune'
import { allConsoles, useApp } from '../state/store'
import { barConsole } from './bar'

const family = (m: string) => prettyModel(`claude-${m}`)

/** The model and effort of the console the bar talks to, or of the next one it starts. */
export function ModelPicker() {
  const id = useApp(() => barConsole())
  const data = useApp(() => (id ? (allConsoles().find((c) => c.id === id)?.data as ConsoleData | undefined) : undefined))
  const next = useApp((s) => s.settings.newTune)
  const agentId = useApp((s) => data?.agentId ?? s.settings.defaultAgent)
  const last = useModels((s) => (id ? s[id] : undefined))
  // a team's models are its roles' (Settings)
  const member = useFleet((s) => !!id && !!s.state?.members[id])
  const tune = agentById(agentId)?.tune
  if (!tune || member || data?.command) return null

  const now = (id ? data : next) ?? {}
  const model = now.model === 'default' ? '' : (now.model ?? '')
  const set = (patch: { model?: string; effort?: string }) =>
    id ? tuneConsole(id, patch) : void useApp.getState().setSettings({ newTune: { ...next, ...patch } })
  // an alias is whatever the installed Claude Code takes it for: once it has replied, say which
  const label = (m: string) => (m === model && last?.includes(m) ? prettyModel(last) : tune.models.includes(m) ? family(m) : prettyModel(m))
  const about = id ? 'this console. It starts again on the same conversation, once it is idle' : 'consoles started from here'
  return (
    <>
      <select
        className="cb-reply cb-to cb-tune"
        aria-label="Model it uses"
        title={`Model of ${about}`}
        value={model}
        // a resumed conversation keeps its model unless told otherwise, so its default has to be said
        onChange={(e) => set({ model: e.target.value || (id ? 'default' : undefined) })}
      >
        <option value="">{last && !now.model ? `Default (${prettyModel(last)})` : 'Default model'}</option>
        {[...new Set([...tune.models, model])].filter(Boolean).map((m) => (
          <option key={m} value={m}>
            {label(m)}
          </option>
        ))}
      </select>
      <select className="cb-reply cb-to cb-tune" aria-label="Effort it uses" title={`Effort of ${about}`} value={now.effort ?? ''} onChange={(e) => set({ effort: e.target.value || undefined })}>
        <option value="">Default effort</option>
        {tune.efforts.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </>
  )
}
