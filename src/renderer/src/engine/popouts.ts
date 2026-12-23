import { create } from 'zustand'
import { allConsoles } from '../state/store'

// Which consoles are shown in windows of their own (chrome/Popouts.tsx) instead of on the board.
// Not saved: a reopened board has everything back in place.

export interface Popout {
  kind: 'console' | 'workspace'
  /** the console's or the workspace's id */
  key: string
}

export const usePopouts = create<{ open: Popout[] }>(() => ({ open: [] }))
export const windows = new Map<string, Window>()

export function popOut(kind: Popout['kind'], key: string) {
  if (usePopouts.getState().open.some((p) => p.key === key)) windows.get(key)?.focus()
  else usePopouts.setState((s) => ({ open: [...s.open, { kind, key }] }))
}
export const popIn = (key: string) => usePopouts.setState((s) => (s.open.some((p) => p.key === key) ? { open: s.open.filter((p) => p.key !== key) } : s))

/** The window a console is shown in, if any: its own before its workspace's. */
export const popoutOf = (open: Popout[], id: string): string | undefined => {
  if (!open.length) return undefined
  const ws = allConsoles().find((c) => c.id === id)?.workspaceId
  return (open.find((p) => p.key === id) ?? open.find((p) => p.key === ws))?.key
}
