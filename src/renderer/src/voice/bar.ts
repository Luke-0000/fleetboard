import { create } from 'zustand'
import { agentById } from '@shared/agents'
import { allConsoles, useApp } from '../state/store'
import { isLive, spawnConsoles, typeInto } from '../engine/consoles'
import { useHelm } from './helm/helm'
import { useThread } from './thread'
import { nameOf, runAction, selectedConsoles } from './actions'
import { parseSlash } from './slash'

// Who the bar talks to. As in Claude Code, what you type goes to Claude: the console that is selected,
// or a new one. Switched to Team it goes to Oracle and the Lead (planner.ts), as speech always does.

/** `once`: what is in the bar now was written for a team (a drafted goal), whatever the setting says. */
export const useBar = create<{ once: boolean }>(() => ({ once: false }))

export const toTeam = () => useBar.getState().once || useApp.getState().settings.barTo === 'team'
export function useToTeam(): boolean {
  const once = useBar((s) => s.once)
  return useApp((s) => s.settings.barTo === 'team') || once
}
export function switchBar() {
  const team = toTeam()
  useBar.setState({ once: false })
  void useApp.getState().setSettings({ barTo: team ? 'claude' : 'team' })
}

/** The one console that is selected or fills the screen; null when a new one would be started. */
export function barConsole(): string | null {
  const focused = useApp.getState().focusedNode
  if (focused && allConsoles().some((c) => c.id === focused)) return focused
  const [id, ...more] = selectedConsoles()
  return id && !more.length ? id : null
}

/** Put text in the bar, for the user to change and send. */
export const draftInBar = (text: string, team = false) => useHelm.setState((s) => ({ draft: { text, team, n: (s.draft?.n ?? 0) + 1 } }))

/** Start a console, select it (so the next message goes to it) and show it. */
export function startOne(prompt?: string, keys = false) {
  const { defaultAgent, newTune } = useApp.getState().settings
  const [id] = spawnConsoles({ initialPrompt: prompt || undefined, ...(agentById(defaultAgent)?.tune && newTune) })
  if (!id) return
  setTimeout(() => {
    useApp.getState().focusItem(id)
    if (keys) typeInto(id)
  }, 60)
}

export async function tellClaude(text: string) {
  const id = barConsole()
  useThread.getState().add('user', id ? `→ ${nameOf(id)}: ${text}` : text, 'typed', text)
  if (!id) return startOne(text)
  if (!isLive(id)) return useApp.getState().toast(`${nameOf(id)} is not running. Start it again on its tile, or select nothing to start a new one.`, 'warn')
  const r = await runAction({ type: 'send', targets: [id], text, submit: true })
  if (!r.ok) useApp.getState().toast(r.line, 'warn')
}

/** Run a slash command typed in the bar; false when the text is not one. */
export function runSlash(text: string): boolean {
  const s = parseSlash(text)
  if (!s) return false
  const app = useApp.getState()
  const id = barConsole()
  if (s.by === 'cli') {
    if (!id) app.toast(`Select the console to run /${s.name} in.`, 'warn')
    else {
      void tellClaude(text)
      // many of them answer with a menu in the terminal
      app.focusItem(id)
      typeInto(id)
    }
    return true
  }
  const run: Record<string, () => void> = {
    new: () => startOne(s.rest, true),
    resume: () => app.openPanel('sessions', s.rest ? { find: s.rest } : undefined),
    diff: () => app.openDrawer('git', { path: allConsoles().find((c) => c.id === id)?.data.cwd ?? app.project?.path }),
    usage: () => app.openDrawer('usage', {}),
    memory: () => app.openPanel('memory'),
    skills: () => app.openPanel('skills'),
    login: () => app.openDrawer('accounts', {}),
    config: () => app.openPanel('settings'),
    help: () => app.openPanel('help')
  }
  run[s.name]?.()
  return true
}
