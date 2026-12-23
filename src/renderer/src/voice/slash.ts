// The slash commands of the bar. No React and no store here, so node:test can run it.

export interface Slash {
  name: string
  about: string
  /** 'app' opens something of the board's own; 'cli' is Claude Code's, and goes to the console it is for */
  by: 'app' | 'cli'
}

const SLASHES: Slash[] = [
  { name: 'new', about: 'Start a new conversation', by: 'app' },
  { name: 'resume', about: 'Find and resume a conversation', by: 'app' },
  { name: 'diff', about: 'Look at what changed', by: 'app' },
  { name: 'usage', about: 'Tokens used', by: 'app' },
  { name: 'memory', about: 'What agents are told about this repo', by: 'app' },
  { name: 'skills', about: 'Skills', by: 'app' },
  { name: 'login', about: 'Accounts', by: 'app' },
  { name: 'config', about: 'Settings', by: 'app' },
  { name: 'help', about: 'What you know from Claude Code, and shortcuts', by: 'app' },
  { name: 'clear', about: 'Clear the conversation', by: 'cli' },
  { name: 'compact', about: 'Summarize the conversation to free context', by: 'cli' },
  { name: 'model', about: 'Change the model', by: 'cli' },
  { name: 'permissions', about: 'Allowed and denied tools', by: 'cli' },
  { name: 'mcp', about: 'MCP servers', by: 'cli' },
  { name: 'init', about: 'Write a CLAUDE.md', by: 'cli' },
  { name: 'review', about: 'Review a pull request', by: 'cli' }
]

const ALIASES: Record<string, string> = { continue: 'resume', cost: 'usage', settings: 'config' }

/** What "/name rest" asks for; null when it is not a slash command (a path such as /usr/bin is not). */
export function parseSlash(text: string): { name: string; rest: string; by: Slash['by']; known: boolean } | null {
  const m = /^\/([a-z][\w:-]*)(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!m) return null
  const typed = m[1]!.toLowerCase()
  const name = ALIASES[typed] ?? typed
  const listed = SLASHES.find((s) => s.name === name)
  const own = listed?.by === 'app'
  // one the board does not know may be a command or skill of the user's own: the CLI knows
  return { name: own ? name : m[1]!, rest: m[2]?.trim() ?? '', by: own ? 'app' : 'cli', known: !!listed }
}

/** What to offer while "/na" is being typed. The CLI's own only when a console would get them. */
export function slashOptions(text: string, toConsole: boolean): Slash[] {
  const m = /^\/([\w:-]*)$/.exec(text)
  if (!m) return []
  const q = m[1]!.toLowerCase()
  return SLASHES.filter((s) => (toConsole || s.by === 'app') && s.name.startsWith(q))
}
