import type { AgentDef } from './types'

// Catalog of terminal coding agents. Each runs as its real interactive CLI in a PTY.
// resumeArgs: the CLI's native "pick up the last conversation" flags.
// session: start a conversation under an id Fleetboard picks, and resume exactly that one later.
// yoloArgs: the CLI's auto-approval flag, only used when the global opt-in is on.
/**
 * A prompt as a safe argv entry.
 *
 * A prompt is prose, but it is routinely built from model output and console scrollback, so it can
 * begin with "-" — and then the CLI reads it as a flag instead of as the prompt, which for some of
 * these CLIs means re-arming the very flags that turn their sandbox off. A preceding flag is not
 * enough on its own: parsers disagree, and Python's argparse for one reads "-p --model=x" as two
 * options. A leading space is invisible to a model and removes the question entirely.
 *
 * Claude Code does not need it (cli.ts sends its prompt on stdin), but it costs nothing there.
 */
export const promptArg = (p: string) => (p.startsWith('-') ? ' ' + p : p)

/**
 * The CLIs whose headless runs Fleetboard can hold to reading: Claude Code by its tool list
 * (cli.ts), Codex by its read-only sandbox, Gemini CLI by its plan mode. The planner, Oracle, loop
 * judges and brainstorms feed a run console output, PR comments and model replies, any of which can
 * carry instructions; another CLI's headless mode may edit files or run commands on them.
 */
export const TEAM_AGENTS = ['claude', 'codex', 'gemini', 'antigravity', 'freebuff']
const READS_ONLY = new Set(['claude', 'codex', 'gemini', 'antigravity'])
export const readsOnly = (agentId: string | undefined) => !!agentId && READS_ONLY.has(agentId)
/** `agentId` when its headless run reads only, else Claude Code: a planner chosen before this was enforced. */
export const readOnlyAgent = (agentId: string | undefined) => (readsOnly(agentId) ? agentId! : 'claude')

export const AGENTS: AgentDef[] = [
  {
    id: 'claude', name: 'Claude Code', vendor: 'Anthropic', bin: 'claude', color: '#d97757',
    resumeArgs: ['--continue'], yoloArgs: ['--dangerously-skip-permissions'], editsArgs: ['--permission-mode', 'acceptEdits'], configEnv: 'CLAUDE_CONFIG_DIR',
    session: { start: (id) => ['--session-id', id], resume: (id) => ['--resume', id], fork: (from, id) => ['--resume', from, '--fork-session', '--session-id', id] },
    tune: { models: ['fable', 'opus', 'sonnet', 'haiku'], efforts: ['low', 'medium', 'high', 'xhigh', 'max'], modes: ['plan', 'auto'] },
    headless: (p) => ['-p', promptArg(p)], homepage: 'https://claude.com/product/claude-code',
    install: 'npm i -g @anthropic-ai/claude-code'
  },
  {
    id: 'codex', name: 'Codex', vendor: 'OpenAI', bin: 'codex', color: '#6b7cff',
    resumeArgs: ['resume', '--last'], yoloArgs: ['--dangerously-bypass-approvals-and-sandbox'], editsArgs: ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'], configEnv: 'CODEX_HOME',
    session: { resume: (id) => ['resume', id] },
    headless: (p) => ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', promptArg(p)], homepage: 'https://openai.com/codex/', install: 'npm i -g @openai/codex'
  },
  {
    id: 'gemini', name: 'Gemini CLI', vendor: 'Google', bin: 'gemini', color: '#4f8df7',
    resumeArgs: ['--resume', 'latest'], yoloArgs: ['--yolo'], editsArgs: ['--approval-mode', 'auto_edit'], headless: (p) => ['--approval-mode', 'plan', '-p', promptArg(p)],
    session: { start: (id) => ['--session-id', id], resume: (id) => ['--resume', id] },
    homepage: 'https://github.com/google-gemini/gemini-cli', install: 'npm i -g @google/gemini-cli'
  },
  { id: 'antigravity', name: 'Antigravity CLI', vendor: 'Google', bin: 'agy', color: '#4285f4', editsArgs: ['--mode', 'accept-edits'], headless: (p) => ['--mode', 'plan', '--disable-slash-commands', '--output-format', 'stream-json', '--print-timeout', '10m', '-p', promptArg(p)], homepage: 'https://antigravity.google/docs/getting-started', install: 'irm https://antigravity.google/cli/install.ps1 | iex' },
  { id: 'grok', name: 'Grok', vendor: 'xAI', bin: 'grok', color: '#e5e5e5', headless: (p) => ['-p', promptArg(p)], homepage: 'https://x.ai/' },
  {
    id: 'opencode', name: 'OpenCode', vendor: 'sst', bin: 'opencode', color: '#f5b740', resumeArgs: ['--continue'],
    headless: (p) => ['run', promptArg(p)], homepage: 'https://opencode.ai', install: 'curl -fsSL https://opencode.ai/install | bash'
  },
  {
    id: 'aider', name: 'Aider', vendor: 'Aider', bin: 'aider', color: '#3ecf8e', resumeArgs: ['--restore-chat-history'],
    yoloArgs: ['--yes-always'], headless: (p) => ['--message', promptArg(p), '--yes-always'], homepage: 'https://aider.chat'
  },
  { id: 'amp', name: 'Amp', vendor: 'Sourcegraph', bin: 'amp', color: '#ff5543', resumeArgs: ['threads', 'continue'], yoloArgs: ['--dangerously-allow-all'], headless: (p) => ['-x', promptArg(p)], homepage: 'https://ampcode.com' },
  { id: 'goose', name: 'Goose', vendor: 'Block', bin: 'goose', args: ['session'], color: '#a3a3a3', resumeArgs: ['-r'], headless: (p) => ['run', '-t', promptArg(p)], homepage: 'https://block.github.io/goose/' },
  { id: 'cline', name: 'Cline', vendor: 'Cline', bin: 'cline', color: '#60a5fa', homepage: 'https://cline.bot' },
  { id: 'cursor', name: 'Cursor CLI', vendor: 'Anysphere', bin: 'cursor-agent', color: '#d4d4d4', resumeArgs: ['resume'], yoloArgs: ['--force'], headless: (p) => ['-p', promptArg(p)], homepage: 'https://cursor.com/cli' },
  { id: 'copilot', name: 'Copilot CLI', vendor: 'GitHub', bin: 'copilot', color: '#8b5cf6', resumeArgs: ['--continue'], yoloArgs: ['--allow-all-tools'], headless: (p) => ['-p', promptArg(p)], homepage: 'https://github.com/features/copilot/cli' },
  { id: 'droid', name: 'Droid', vendor: 'Factory', bin: 'droid', color: '#f97316', headless: (p) => ['exec', promptArg(p)], homepage: 'https://factory.ai' },
  { id: 'crush', name: 'Crush', vendor: 'Charm', bin: 'crush', color: '#ec4899', yoloArgs: ['--yolo'], headless: (p) => ['run', promptArg(p)], homepage: 'https://github.com/charmbracelet/crush' },
  { id: 'codebuff', name: 'Codebuff', vendor: 'Codebuff', bin: 'codebuff', color: '#22c55e', homepage: 'https://www.codebuff.com' },
  { id: 'freebuff', name: 'Freebuff', vendor: 'Codebuff', bin: 'freebuff', color: '#16a34a', resumeArgs: ['--continue'], homepage: 'https://freebuff.com', install: 'npm i -g freebuff' },
  { id: 'continue', name: 'Continue', vendor: 'Continue', bin: 'cn', color: '#e2e8f0', headless: (p) => ['-p', promptArg(p)], homepage: 'https://continue.dev' },
  { id: 'kilocode', name: 'Kilo Code', vendor: 'Kilo', bin: 'kilocode', color: '#facc15', homepage: 'https://kilocode.ai' },
  { id: 'qwen', name: 'Qwen Code', vendor: 'Alibaba', bin: 'qwen', color: '#7c3aed', yoloArgs: ['--yolo'], headless: (p) => ['-p', promptArg(p)], homepage: 'https://github.com/QwenLM/qwen-code' },
  { id: 'kimi', name: 'Kimi CLI', vendor: 'Moonshot', bin: 'kimi', color: '#38bdf8', homepage: 'https://github.com/MoonshotAI/kimi-cli' },
  { id: 'auggie', name: 'Auggie', vendor: 'Augment', bin: 'auggie', color: '#4ade80', headless: (p) => ['--print', promptArg(p)], homepage: 'https://www.augmentcode.com/product/CLI' },
  { id: 'q', name: 'Amazon Q', vendor: 'AWS', bin: 'q', args: ['chat'], color: '#a855f7', resumeArgs: ['--resume'], yoloArgs: ['--trust-all-tools'] },
  { id: 'kiro', name: 'Kiro CLI', vendor: 'AWS', bin: 'kiro-cli', args: ['chat'], color: '#9d6bff' },
  { id: 'jules', name: 'Jules', vendor: 'Google', bin: 'jules', color: '#818cf8' },
  { id: 'plandex', name: 'Plandex', vendor: 'Plandex', bin: 'plandex', color: '#14b8a6' },
  { id: 'gptme', name: 'gptme', vendor: 'gptme', bin: 'gptme', color: '#84cc16', headless: (p) => ['--non-interactive', promptArg(p)] },
  { id: 'openhands', name: 'OpenHands', vendor: 'All Hands', bin: 'openhands', color: '#fbbf24' },
  { id: 'ra-aid', name: 'RA.Aid', vendor: 'RA.Aid', bin: 'ra-aid', color: '#f87171' },
  { id: 'aichat', name: 'AIChat', vendor: 'sigoden', bin: 'aichat', color: '#2dd4bf', headless: (p) => [promptArg(p)] },
  { id: 'mods', name: 'Mods', vendor: 'Charm', bin: 'mods', color: '#f472b6', headless: (p) => [promptArg(p)] },
  { id: 'llm', name: 'LLM', vendor: 'Simon Willison', bin: 'llm', args: ['chat'], color: '#94a3b8' },
  { id: 'ollama', name: 'Ollama', vendor: 'Ollama', bin: 'ollama', args: ['run', 'llama3.2'], color: '#f5f5f4' },
  { id: 'open-interpreter', name: 'Open Interpreter', vendor: 'OI', bin: 'interpreter', color: '#facc15' },
  { id: 'warp', name: 'Warp Agent', vendor: 'Warp', bin: 'warp-cli', color: '#01a4ff' },
  { id: 'trae', name: 'Trae Agent', vendor: 'ByteDance', bin: 'trae-cli', color: '#ef4444' },
  { id: 'shell', name: 'Shell', vendor: 'Default', bin: '$SHELL', color: '#78716c' }
]

/** A model name as typed: an alias or a full id, never something a CLI or cmd.exe could read as more than that. */
export const validModel = (m: unknown): m is string => typeof m === 'string' && /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/.test(m)

/** The flags for the model, effort and permission mode chosen for a console. Anything the agent does not take is left out. */
export function tuneArgs(agent: AgentDef, t: { model?: string; effort?: string; mode?: string }): string[] {
  if (!agent.tune) return []
  return [
    ...(validModel(t.model) ? ['--model', t.model] : []),
    ...(t.effort && agent.tune.efforts.includes(t.effort) ? ['--effort', t.effort] : []),
    ...(t.mode && agent.tune.modes.includes(t.mode) ? ['--permission-mode', t.mode] : [])
  ]
}

export const agentById = (id: string, custom: AgentDef[] = []): AgentDef | undefined =>
  AGENTS.find((a) => a.id === id) ?? custom.find((a) => a.id === id)

/** Freebuff's MCP runtime requires its exact server-prefixed function names. Only role
 * instructions go through this formatter, never user goals, filenames or task text. */
export function fleetPromptFor(agentId: string, text: string): string {
  return agentId === 'freebuff'
    ? text.replace('mcp__fleet__*', 'fleet__fleet_*').replace(/\bfleet_(?!_)[a-z_]+\b/g, (tool) => 'fleet__' + tool)
    : text
}

/** Names people say out loud for an agent, used by the voice / command parser. */
export const AGENT_ALIASES: Record<string, string> = {
  claude: 'claude', 'claude code': 'claude', clod: 'claude', cloud: 'claude', 'cloud code': 'claude',
  codex: 'codex', 'codecs': 'codex', 'code x': 'codex', gemini: 'gemini', 'gemini cli': 'gemini', antigravity: 'antigravity', 'antigravity cli': 'antigravity', agy: 'antigravity', grok: 'grok',
  opencode: 'opencode', 'open code': 'opencode', aider: 'aider', amp: 'amp', goose: 'goose', cline: 'cline',
  cursor: 'cursor', copilot: 'copilot', droid: 'droid', crush: 'crush', codebuff: 'codebuff', freebuff: 'freebuff', 'free buff': 'freebuff', qwen: 'qwen',
  kimi: 'kimi', auggie: 'auggie', shell: 'shell', terminal: 'shell', bash: 'shell'
}
