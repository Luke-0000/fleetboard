// What the quick switcher offers for what was typed. No React here, so node:test can run it.

export interface Target {
  key: string
  kind: 'Console' | 'Workspace' | 'Panel' | 'File' | 'Session'
  label: string
  /** also searched */
  sub?: string
  run: () => void
}

/** Every word typed must be in the name or the line under it; a name that starts with the first word comes first, then in the order given. */
export function rank(targets: Target[], query: string, max = 60): Target[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const [first] = words
  if (!first) return targets.filter((t) => t.kind !== 'File' && t.kind !== 'Session').slice(0, max)
  const tiers: Target[][] = [[], [], []]
  for (const t of targets) {
    const label = t.label.toLowerCase()
    const all = `${label} ${t.sub?.toLowerCase() ?? ''}`
    if (words.every((w) => all.includes(w))) tiers[label.startsWith(first) ? 0 : label.includes(first) ? 1 : 2]!.push(t)
  }
  return tiers.flat().slice(0, max)
}
