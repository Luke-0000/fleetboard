import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { HEAVY_DIRS, LINKED_DIRS } from '@shared/fleet'
import type { MainContext } from './context'
import type { SoloPreview } from '@shared/types'
import { containedIn, createWorktree, ignoredInTheWay, slugify, treesDir, unfinishedOperation, unlinkHeavyDirs, wouldTouch } from './fleet'
import { toRendererPath } from './platform'
import { allowedPath, outsideMessage } from './roots'
import { ghEnv, git as runGit, NO_HOOKS, run } from './run'

// A worktree of its own for one console, without a team. Closing the console never removes it: a
// closed tile has an Undo, and the work in it may be all there is. What is left over is cleared when
// the project is next opened, and only when nothing at all would go with it (removable).

const PREFIX = 'solo-'
const git = async (cwd: string, args: string[]) => {
  const r = await runGit(cwd, args, { timeout: 120_000, maxBuffer: 32 * 1024 * 1024, gitOpts: NO_HOOKS })
  return { ok: r.code === 0, stdout: r.stdout, err: (r.stderr.trim() || r.stdout.trim()).slice(0, 600) }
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
    if (await removeOne(projectPath, dir)) gone++
  }
  return gone
}

/** Take one worktree away with its branch, if nothing at all goes with it. */
async function removeOne(projectPath: string, dir: string): Promise<boolean> {
  if (!(await removable(projectPath, dir))) return false
  const branch = (await git(dir, ['branch', '--show-current'])).stdout.trim()
  // the link to the user's own node_modules goes first, so removing the folder cannot reach through it
  if (!unlinkHeavyDirs(dir)) return false
  // never --force: git refuses, and the folder stays, if something changed since the check
  if (!(await git(projectPath, ['worktree', 'remove', dir])).ok) return false
  if (branch.startsWith('solo/')) await git(projectPath, ['branch', '-d', branch])
  return true
}

// ---------------------------------------------------------------- finishing one: merge it here, or open a pull request

/** The worktree a console's folder is in, and the branch it is on. Only ever one of this project's solo worktrees. */
async function soloOf(projectId: string, cwd: string): Promise<{ dir: string; branch: string }> {
  const root = path.join(treesDir, projectId)
  const name = path.relative(root, path.resolve(cwd)).split(path.sep)[0] ?? ''
  const dir = path.join(root, name)
  if (!name.startsWith(PREFIX) || !fs.existsSync(path.join(dir, '.git'))) throw new Error('That console has no worktree of its own.')
  const branch = (await git(dir, ['branch', '--show-current'])).stdout.trim()
  if (!branch) throw new Error('The worktree is not on a branch (detached HEAD). Put its work on a branch first.')
  return { dir, branch }
}

/** The commit the user looked at, if the branch still has it: what they saw is what is merged or pushed, not a commit made since. */
async function seen(dir: string, branch: string, head: string) {
  if (!/^[0-9a-f]{40,64}$/.test(head) || !(await containedIn(dir, head, `refs/heads/${branch}`))) throw new Error('The branch changed since you looked at it. Look again, then retry.')
}

/** The branch the user's checkout is on, if it is still the one they were shown. */
async function intoBranch(projectPath: string, shown: string): Promise<string> {
  const into = (await git(projectPath, ['symbolic-ref', '-q', '--short', 'HEAD'])).stdout.trim()
  if (!into) throw new Error('Your checkout is not on a branch (detached HEAD). Check out the branch this is for first.')
  if (into !== shown) throw new Error(`Your checkout is on ${into} now, not ${shown}. Look again, then retry.`)
  return into
}

/** The address of the pull request a branch already has, from what `gh pr create` says when it refuses to open a second. */
export const existingPr = (err: string) => (/already exists/i.test(err) ? /https?:\/\/\S+/.exec(err)?.[0] : undefined)

export async function previewSolo(projectPath: string, projectId: string, cwd: string): Promise<SoloPreview> {
  const { dir, branch } = await soloOf(projectId, cwd)
  const head = (await git(dir, ['rev-parse', `refs/heads/${branch}`])).stdout.trim()
  const into = (await git(projectPath, ['symbolic-ref', '-q', '--short', 'HEAD'])).stdout.trim()
  const log = await git(projectPath, ['log', '--format=%s', `HEAD..${head}`])
  const diff = await git(projectPath, ['-c', 'core.quotepath=off', 'diff', '--no-color', '--stat', '-p', `HEAD...${head}`])
  return {
    branch,
    head,
    into,
    commits: log.stdout.split('\n').filter(Boolean),
    diff: diff.ok ? diff.stdout.slice(0, 400_000) : `The changes could not be read: ${diff.err}`
  }
}

/** Merge the worktree's branch into whatever branch the user's checkout is on. The same refusals as a team's merge (fleet.ts mergeReady). */
export async function mergeSolo(projectPath: string, projectId: string, cwd: string, head: string, shown: string): Promise<{ into: string }> {
  const { dir, branch } = await soloOf(projectId, cwd)
  await seen(dir, branch, head)
  const into = await intoBranch(projectPath, shown)
  const busy = await unfinishedOperation(projectPath)
  if (busy) throw new Error(`Your checkout is in the middle of ${busy}. Finish or abort it, then merge again.`)
  const d = await wouldTouch(projectPath, head)
  if (!d.ok) throw new Error(`The changes could not be checked before merging: ${d.error}`)
  const local = await ignoredInTheWay(projectPath, d.files)
  if (local.length) throw new Error(`Not merged: it would overwrite ${local.slice(0, 5).join(', ')}, which git ignores here. Move ${local.length === 1 ? 'it' : 'them'} aside, then merge again.`)
  const r = await git(projectPath, ['merge', '--no-ff', '-m', `Merge ${branch}`, head])
  if (!r.ok) {
    // undo only a merge this started (a conflict); one git refused to start left nothing to undo
    if (await unfinishedOperation(projectPath)) await git(projectPath, ['merge', '--abort'])
    throw new Error(`Not merged, and your checkout is as it was: ${r.err}`)
  }
  return { into }
}

/** Push the branch and open a draft pull request into the branch the user's checkout is on; one it already has gets the new commits. */
export async function prSolo(projectPath: string, projectId: string, cwd: string, head: string, shown: string, title: string, body: string): Promise<{ url: string }> {
  const { dir, branch } = await soloOf(projectId, cwd)
  await seen(dir, branch, head)
  const into = await intoBranch(projectPath, shown)
  const push = await git(dir, ['push', 'origin', `${head}:refs/heads/${branch}`])
  if (!push.ok) throw new Error(`Push failed: ${push.err}`)
  const r = await run('gh', ['pr', 'create', '--draft', '--base', into, '--head', branch, '--title', title, '--body', body], { cwd: dir, env: await ghEnv(), timeout: 60_000 })
  const had = r.code !== 0 && existingPr(r.stderr)
  if (had) return { url: had }
  if (r.code !== 0) throw new Error(`The branch was pushed, but the pull request was not opened: ${r.stderr.trim().slice(0, 400)}`)
  const out = r.stdout.trim()
  return { url: out.split('\n').find((l) => l.startsWith('http')) ?? out }
}

export function register({ ipc }: MainContext) {
  const folder = (p: string, what: string) => {
    if (!path.isAbsolute(p) || !allowedPath(p, what)) throw new Error(outsideMessage(p))
    return p
  }
  ipc.handle('solo:create', (_e, projectPath: string, projectId: string, name: string) => createSolo(folder(projectPath, 'solo:create'), projectId, name))
  ipc.handle('solo:sweep', (_e, projectPath: string, projectId: string, inUse: string[]) => sweepSolo(folder(projectPath, 'solo:sweep'), projectId, inUse))
  ipc.handle('solo:preview', (_e, projectPath: string, projectId: string, cwd: string) => previewSolo(folder(projectPath, 'solo:preview'), projectId, cwd))
  ipc.handle('solo:merge', (_e, projectPath: string, projectId: string, cwd: string, head: string, into: string) => mergeSolo(folder(projectPath, 'solo:merge'), projectId, cwd, head, into))
  ipc.handle('solo:pr', (_e, projectPath: string, projectId: string, cwd: string, head: string, into: string, title: string, body: string) => prSolo(folder(projectPath, 'solo:pr'), projectId, cwd, head, into, title, body))
  ipc.handle('solo:remove', async (_e, projectPath: string, projectId: string, cwd: string) => removeOne(folder(projectPath, 'solo:remove'), (await soloOf(projectId, cwd)).dir))
}
