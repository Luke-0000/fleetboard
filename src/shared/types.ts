import { DEFAULT_THEME } from './themes'

// Data model shared by the main process and the renderer.
// Everything here is persisted as JSON under ~/.fleetboard/.

export const SCHEMA_VERSION = 1

export type NodeType =
  | 'console'
  | 'web'
  | 'kanban'
  | 'calendar'
  | 'note'
  | 'text'
  | 'checklist'
  | 'image'
  | 'git'
  | 'file'
  | 'doc'
  | 'orchestrator'
  | 'plan'
  | 'brainstorm'

export interface BoardNode<D = any> {
  id: string
  type: NodeType
  x: number
  y: number
  w: number
  h: number
  z: number
  title?: string
  groupId?: string
  data: D
}

export type Role =
  | 'Frontend'
  | 'Backend'
  | 'Testers'
  | 'Reviewers'
  | 'Design'
  | 'Docs'
  | 'Security'
  | 'General'

export const ROLES: Role[] = ['Frontend', 'Backend', 'Testers', 'Reviewers', 'Design', 'Docs', 'Security', 'General']

export const ROLE_TINT: Record<Role, string> = {
  Frontend: '#ff7a45',
  Backend: '#ff4a2b',
  Testers: '#3ecf8e',
  Reviewers: '#f5b740',
  Design: '#c084fc',
  Docs: '#60a5fa',
  Security: '#f43f5e',
  General: '#a8a29e'
}

export interface Group {
  id: string
  name: string
  role: Role
  x: number
  y: number
  w: number
  h: number
  collapsed?: boolean
}

/** A connection between two board items (node or group ids). Used for orchestrator wires. */
export interface Wire {
  id: string
  from: string
  to: string
}

export type InkKind = 'path' | 'rect' | 'ellipse' | 'diamond' | 'line' | 'arrow' | 'label'

export interface InkItem {
  id: string
  kind: InkKind
  /** world-space points for path/line/arrow */
  points?: [number, number][]
  x: number
  y: number
  w: number
  h: number
  stroke: string
  fill?: string
  width: number
  opacity?: number
  dashed?: boolean
  sloppy?: boolean
  rounded?: boolean
  text?: string
  fontSize?: number
  /** ink drawn by the diagram studio carries the figure it belongs to */
  figureId?: string
}

export interface Camera {
  x: number
  y: number
  zoom: number
}

export interface Workspace {
  id: string
  name: string
  nodes: BoardNode[]
  groups: Group[]
  wires: Wire[]
  ink: InkItem[]
  camera: Camera
  /** free-form per-workspace state owned by feature modules */
  extras: Record<string, any>
}

/**
 * Every workspace replaced, keeping what Project says: a board always has at least one. Mapping a
 * tuple gives a plain array back, so without this each caller would have to state the invariant
 * again — and the one place that may remove a workspace (closeWorkspace) puts a fresh one there.
 */
export function mapWorkspaces(p: Project, f: (w: Workspace) => Workspace): [Workspace, ...Workspace[]] {
  const [first, ...rest] = p.workspaces
  return [f(first), ...rest.map(f)]
}

export interface Project {
  schema: number
  id: string
  name: string
  path: string
  workspaces: [Workspace, ...Workspace[]]
  activeWorkspaceId: string
  lastOpened: number
  /** free-form per-project state owned by feature modules (loops, memory, ...) */
  extras: Record<string, any>
}

export interface ProjectMeta {
  id: string
  name: string
  path: string
  lastOpened: number
  consoles: number
}

export type ConsoleStatus = 'starting' | 'working' | 'idle' | 'needs-you' | 'done' | 'paused' | 'exited'

export interface ConsoleData {
  agentId: string
  name: string
  cwd: string
  profileId?: string
  autoApprove?: boolean
  /** auto-accept file edits but keep asking before commands (agents with editsArgs) */
  acceptEdits?: boolean
  /** model, effort and permission mode this console starts with (agents with tune); unset leaves the CLI's own */
  model?: string
  effort?: string
  mode?: string
  /** start as a copy of this conversation, which stays as it is */
  forkFrom?: string
  /** the branch of the console's own worktree (its cwd), when it was given one */
  soloBranch?: string
  /** pause it when it has used this many tokens */
  limit?: import('./limit').TokenLimit
  extraArgs?: string[]
  /** true while the console had a live process when the board was last saved */
  wasRunning?: boolean
  /** how the next launch should start: fresh session or the CLI's native resume */
  launch?: 'fresh' | 'resume' | 'ask'
  /** this console's conversation, for CLIs that take one (AgentDef.session): what a resume picks up */
  sessionId?: string
  /** typed into the console once it can take input (spawnConsoles' initialPrompt, a handoff's brief), then cleared */
  pendingPrompt?: string
  /** run this shell command instead of the agent CLI (a preset's dev server or watcher) */
  command?: string
  createdAt: number
}

export interface AgentDef {
  id: string
  name: string
  bin: string
  args?: string[]
  color: string
  vendor: string
  resumeArgs?: string[]
  /** start a conversation under a given id / resume that conversation (instead of "the latest") */
  session?: {
    /** start under an id Fleetboard picks; without it the id is found after the first turn (Codex) */
    start?: (id: string) => string[]
    resume: (id: string) => string[]
    /** continue a copy of `from` under a new id */
    fork?: (from: string, id: string) => string[]
  }
  /** takes --model, --effort and --permission-mode, with these values (a model may be any name) */
  tune?: { models: string[]; efforts: string[]; modes: string[] }
  yoloArgs?: string[]
  /** middle permission level: file edits are auto-accepted, commands still ask */
  editsArgs?: string[]
  /** env var the CLI reads to move its config dir (enables profiles) */
  configEnv?: string
  /** supports headless one-shot prompts */
  headless?: (prompt: string) => string[]
  homepage?: string
  install?: string
}

export interface AgentAvailability {
  id: string
  path: string | null
  version?: string
}

export interface PtySpawnRequest {
  id: string
  agentId: string
  cwd: string
  cols: number
  rows: number
  resume?: boolean
  /** the conversation this console had, to resume (AgentDef.session) */
  sessionId?: string
  autoApprove?: boolean
  /** auto-accept file edits but keep asking before commands (agents with editsArgs) */
  acceptEdits?: boolean
  /** model, effort and permission mode this console starts with (agents with tune); unset leaves the CLI's own */
  model?: string
  effort?: string
  mode?: string
  /** start as a copy of this conversation, which stays as it is */
  forkFrom?: string
  profileId?: string
  extraArgs?: string[]
  /** shell command used by the custom agent */
  command?: string
}

/** What finishing a console's own worktree would bring into the user's checkout (main/solo.ts). */
export interface SoloPreview {
  branch: string
  /** the commit shown: what is merged or pushed, whatever is committed after */
  head: string
  /** the branch the user's checkout is on; '' when it is on none */
  into: string
  /** subjects, newest first */
  commits: string[]
  diff: string
}

/** A conversation of an agent CLI on this computer (main/transcripts.ts). */
export interface SessionSummary {
  id: string
  agentId: string
  title: string
  cwd: string
  /** the folder is still there */
  exists: boolean
  branch?: string
  profileId?: string
  /** last written to */
  at: number
  size: number
  /** the text around a search's first match */
  snippet?: string
}
export interface SessionContext {
  tokens: number
  model: string
}

export interface PtyInfo {
  id: string
  pid: number
  agentId: string
  status: ConsoleStatus
  startedAt: number
  /** the conversation id the CLI runs under, when known */
  sessionId?: string
  /** started with its auto-approval flag, which it keeps whatever the setting says later */
  autoApproves: boolean
}

export interface Settings {
  motion: import('./motion').MotionLevel
  autoApprove: boolean
  plannerAgent: string
  /** CLI used by new team leads; workers inherit it unless explicitly chosen. */
  teamAgent: string
  /** the model and effort each team role starts with (agents with tune); unset leaves the CLI's own */
  /** who the bar's text goes to: the selected or a new console (as in Claude Code), or a team */
  barTo?: 'claude' | 'team'
  /** the model and effort chosen in the bar for the consoles it starts */
  newTune?: { model?: string; effort?: string }
  teamTune?: Partial<Record<import('./fleet').FleetRole, { model?: string; effort?: string }>>
  speakReplies: boolean
  voiceName: string
  sttModel: string
  pushToTalkKey: 'Space' | 'AltSpace'
  defaultAgent: string
  fontSize: number
  confirmKill: boolean
  /** cad: wheel zooms at the cursor, middle-drag pans, left-drag selects (AutoCAD). trackpad: wheel pans, drag pans */
  navigation: 'cad' | 'trackpad'
  showMinimap: boolean
  /** Helm: the command bar reads the whole board and suggests the best route (playbook, team, message, actions) */
  helm: boolean
  names: string[]
  customAgents: AgentDef[]
  /** app theme id (src/shared/themes.ts) */
  theme: string
  /** the user's own accent color (#rrggbb), '' for the theme's */
  accent: string
}

export const DEFAULT_SETTINGS: Settings = {
  motion: 'subtle',
  autoApprove: false,
  plannerAgent: 'claude',
  teamAgent: 'claude',
  speakReplies: true,
  voiceName: 'af_heart',
  sttModel: 'onnx-community/whisper-base.en',
  pushToTalkKey: 'Space',
  defaultAgent: 'claude',
  fontSize: 12,
  confirmKill: true,
  navigation: 'cad',
  showMinimap: true,
  helm: true,
  names: [
    'Maya', 'Rafa', 'Iris', 'Zoe', 'Leo', 'Nova', 'Kai', 'Otto', 'Ada', 'Bex', 'Cy', 'Pip', 'Dax', 'Ren', 'Juno',
    'Milo', 'Ivy', 'Eli', 'Sol', 'Tess', 'Finn', 'Lux', 'Wren', 'Ash'
  ],
  customAgents: [],
  theme: DEFAULT_THEME,
  accent: ''
}

export interface CliRunRequest {
  runId: string
  agentId?: string
  prompt: string
  cwd: string
  model?: string
  profileId?: string
}

export interface MemoryCard {
  id: string
  scope: 'repo' | 'global'
  repoPath?: string
  category: 'Context' | 'Architecture' | 'Structure' | 'Commands' | 'Conventions' | 'Gotchas'
  title: string
  body: string
  createdAt: number
  updatedAt: number
}

export interface Profile {
  id: string
  agentId: string
  name: string
  dir: string
  createdAt: number
}

/** A state file that could not be read at startup or when a project opened (see src/main/store.ts). */
export interface Recovery {
  /** what could not be read: 'app' (settings and project list) or a project id */
  what: string
  /** where the unreadable file was moved, kept for rescue by hand */
  corruptCopy: string
  /** the history/ snapshot used instead, if there was one */
  snapshot?: string
  /**
   * The file was written by a newer Fleetboard (this is its schema number), so it was left exactly
   * as it was rather than opened and re-saved in an older shape. corruptCopy is empty here: nothing
   * was moved and nothing was damaged.
   */
  tooNew?: number
  /**
   * The file is there but could not be read (locked, no permission): it was neither set aside nor
   * written over, and changes this session are not saved to it. Nothing about it is known damaged.
   */
  unreadable?: boolean
}

/** fs:tree: a folder read level by level; a folder without `children` has not been read yet */
export interface TreeEntry {
  name: string
  path: string
  dir: boolean
  children?: TreeEntry[]
}

/** fs:stat */
export interface FileStat {
  size: number
  mtime: number
  dir: boolean
}

/** fs:write with a base: refused when the file no longer holds it (current: what it holds now, null if gone) */
export type WriteResult = { ok: true } | { ok: false; reason: 'changed'; current: string | null }

/** A first goal for a board, read from its repo (main/starter.ts) */
export interface GoalIdea {
  /** goes into the command bar as written */
  text: string
  /** why this one, in a few words */
  why: string
}
