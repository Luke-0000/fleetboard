import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { HEAVY_DIRS, LINKED_DIRS } from '@shared/fleet'
import type { MainContext } from './context'
import { containedIn, createWorktree, slugify, treesDir, unlinkHeavyDirs } from './fleet'
import { toRendererPath } from './platform'
import { allowedPath, outsideMessage } from './roots'
import { git as runGit, NO_HOOKS } from './run'

// A worktree of its own for one console, without a team. Closing the console never removes it: a
// closed tile has an Undo, and the work in it may be all there is. What is left over is cleared when
// the project is next opened, and only when nothing at all would go with it (removable).

const PREFIX = 'solo-'
const git = async (cwd: string, args: string[]) => {
  const r = await runGit(cwd, args, { timeout: 60_000, gitOpts: NO_HOOKS })
  return { ok: r.code === 0, stdout: r.stdout }
}

export async function createSolo(projectPath: string, projectId: string, name: string): Promise<{ cwd: string; branch: string }> {
  // the project may be a folder inside its repository: the console works in the same folder of the copy
  const at = await git(projectPath, ['rev-parse', '--show-prefix'])
  if (!at.ok) throw new Error('A worktree needs a git repository.')
  if (!(await git(projectPath, ['rev-parse', '--verify', 'HEAD'])).ok) throw new Error('A worktree needs a repository with at least one commit.')
  const tag = `${slugify(name)}-${crypto.randomBytes(3).toString('hex')}`
  const dir = await createWorktree(projectPath, projectPath, projectId, PREFIX + tag, `solo/${tag}`)
  return { cwd: toRendererPath(path.join(dir, at.stdout.trim())), branch: `solo/${tag}` }
}

/** Nothing changed, nothing new, nothing ignored but dependency folders, and every commit already in the checkout. */
export async function removable(projectPath: string, dir: string): Promise<boolean> {
  const st = await git(dir, ['status', '--porcelain', '--ignored', '--untracked-files=normal', '-z'])
  if (!st.ok) return false
  for (const e of st.stdout.split('\0').filter(Boolean)) {
    const file = e.slice(3).replace(/\/$/, '')
    const link = (LINKED_DIRS as readonly string[]).includes(file) && fs.lstatSync(path.join(dir, file), { throwIfNoEntry: false })?.isSymbolicLink()
    if (!link && !(e.startsWith('!!') && (HEAVY_DIRS as readonly string[]).includes(file))) return false
  }
  const head = await git(dir, ['rev-parse', 'HEAD'])
  return head.ok && containedIn(projectPath, head.stdout.trim(), 'HEAD')
}

/** Remove this project's leftover solo worktrees that no console uses and that hold no work. Returns how many went. */
export async function sweepSolo(projectPath: string, projectId: string, inUse: string[]): Promise<number> {
  const root = path.join(treesDir, projectId)
  const fold = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))
  const used = inUse.map(fold)
  let gone = 0
  for (const name of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const dir = path.join(root, name)
    if (!name.startsWith(PREFIX) || !fs.existsSync(path.join(dir, '.git'))) continue
    if (used.some((u) => u === fold(dir) || u.startsWith(fold(dir) + path.sep))) continue
    if (!(await removable(projectPath, dir))) continue
    const branch = (await git(dir, ['branch', '--show-current'])).stdout.trim()
    // the link to the user's own node_modules goes first, so removing the folder cannot reach through it
    if (!unlinkHeavyDirs(dir)) continue
    // never --force: git refuses, and the folder stays, if something changed since the check
    if (!(await git(projectPath, ['worktree', 'remove', dir])).ok) continue
    if (branch.startsWith('solo/')) await git(projectPath, ['branch', '-d', branch])
    gone++
  }
  return gone
}

export function register({ ipc }: MainContext) {
  const folder = (p: string, what: string) => {
    if (!path.isAbsolute(p) || !allowedPath(p, what)) throw new Error(outsideMessage(p))
    return p
  }
  ipc.handle('solo:create', (_e, projectPath: string, projectId: string, name: string) => createSolo(folder(projectPath, 'solo:create'), projectId, name))
  ipc.handle('solo:sweep', (_e, projectPath: string, projectId: string, inUse: string[]) => sweepSolo(folder(projectPath, 'solo:sweep'), projectId, inUse))
}
