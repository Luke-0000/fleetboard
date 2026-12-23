// Solo worktrees against real git: what may be cleared, and above all what may not.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-solo-'))
process.env.FLEETBOARD_HOME = path.join(tmp, 'fb')
const { createSolo, existingPr, mergeSolo, previewSolo, sweepSolo } = await import('../../src/main/solo')

const repo = path.join(tmp, 'repo')
const g = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { cwd, encoding: 'utf8' }).trim()
const put = (f: string, text = 'x') => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, text))
fs.mkdirSync(repo)
g(repo, 'init', '-q', '-b', 'main')
// the merges here are the app's own, made as whoever the repository says
g(repo, 'config', 'user.name', 't')
g(repo, 'config', 'user.email', 't@t.invalid')
put(path.join(repo, '.gitignore'), 'node_modules\n.env\n')
put(path.join(repo, 'app', 'a.txt'))
g(repo, 'add', '.')
g(repo, 'commit', '-qm', 'one')
put(path.join(repo, 'node_modules', 'dep', 'index.js'), 'installed')
const make = () => createSolo(repo, 'proj', 'Maya')
const sweep = (inUse: string[] = []) => sweepSolo(repo, 'proj', inUse)

test('an unused, untouched worktree goes with its branch; the user’s node_modules stays', async () => {
  const w = await make()
  assert.ok(fs.existsSync(path.join(w.cwd, 'node_modules', 'dep', 'index.js')), 'dependencies are linked in')
  assert.equal(await sweep([w.cwd]), 0, 'a console on the board uses it')
  assert.equal(await sweep(), 1)
  assert.equal(fs.existsSync(w.cwd), false)
  assert.equal(g(repo, 'branch', '--list', 'solo/*'), '')
  assert.equal(fs.readFileSync(path.join(repo, 'node_modules', 'dep', 'index.js'), 'utf8'), 'installed')
})

test('anything in it keeps it: an edit, a new file, an ignored file, a commit of its own', async () => {
  const [edit, added, ignored, commit] = [await make(), await make(), await make(), await make()]
  put(path.join(edit.cwd, 'app', 'a.txt'), 'changed')
  put(path.join(added.cwd, 'new.txt'))
  put(path.join(ignored.cwd, '.env'), 'KEY=1')
  put(path.join(commit.cwd, 'c.txt'))
  g(commit.cwd, 'add', 'c.txt')
  g(commit.cwd, 'commit', '-qm', 'work')
  assert.equal(await sweep(), 0)
  for (const w of [edit, added, ignored, commit]) assert.ok(fs.existsSync(path.join(w.cwd, 'node_modules')), 'left whole')
  g(repo, 'merge', '-q', commit.branch)
  assert.equal(await sweep(), 1, 'merged: nothing of its own is left')
  assert.equal(fs.existsSync(commit.cwd), false)
})

test('a project inside its repository works in the same folder of the copy', async () => {
  const w = await createSolo(path.join(repo, 'app'), 'sub', 'x')
  assert.ok(fs.existsSync(path.join(w.cwd, 'a.txt')))
  assert.equal(await sweepSolo(path.join(repo, 'app'), 'sub', [w.cwd]), 0)
})

test('no repository, or no commit yet: said plainly', async () => {
  const bare = path.join(tmp, 'plain')
  fs.mkdirSync(bare)
  await assert.rejects(createSolo(bare, 'p', 'x'), /needs a git repository/)
  g(bare, 'init', '-q')
  await assert.rejects(createSolo(bare, 'p', 'x'), /at least one commit/)
})

test('finishing: what was looked at is merged, not a commit made since; then it can go', async () => {
  const w = await make()
  put(path.join(w.cwd, 'zażółć.txt'), 'hello')
  g(w.cwd, 'add', 'zażółć.txt')
  g(w.cwd, 'commit', '-qm', 'say hello')
  const p = await previewSolo(repo, 'proj', w.cwd)
  assert.deepEqual([p.branch, p.into, p.commits], [w.branch, 'main', ['say hello']])
  assert.match(p.diff, /\+\+\+ b\/zażółć\.txt[\s\S]*\+hello/)
  put(path.join(w.cwd, 'late.txt'))
  g(w.cwd, 'add', 'late.txt')
  g(w.cwd, 'commit', '-qm', 'later')
  assert.deepEqual(await mergeSolo(repo, 'proj', w.cwd, p.head, 'main'), { into: 'main' })
  assert.ok(fs.existsSync(path.join(repo, 'zażółć.txt')))
  assert.equal(fs.existsSync(path.join(repo, 'late.txt')), false)
  assert.equal(await sweep(), 0, 'the later commit keeps it')
  await mergeSolo(repo, 'proj', w.cwd, (await previewSolo(repo, 'proj', w.cwd)).head, 'main')
  assert.equal(await sweep(), 1)
})

test('a merge that cannot be made leaves the checkout as it was', async () => {
  const w = await make()
  const commit = (cwd: string, f: string, text: string) => (put(path.join(cwd, f), text), g(cwd, 'add', '-f', f), g(cwd, 'commit', '-qm', f))
  commit(w.cwd, 'app/a.txt', 'theirs')
  commit(w.cwd, '.env', 'KEY=theirs')
  const { head } = await previewSolo(repo, 'proj', w.cwd)
  put(path.join(repo, '.env'), 'KEY=mine')
  await assert.rejects(mergeSolo(repo, 'proj', w.cwd, head, 'main'), /would overwrite \.env/)
  assert.equal(fs.readFileSync(path.join(repo, '.env'), 'utf8'), 'KEY=mine')
  fs.rmSync(path.join(repo, '.env'))
  commit(repo, 'app/a.txt', 'mine')
  await assert.rejects(mergeSolo(repo, 'proj', w.cwd, head, 'main'), /your checkout is as it was/)
  assert.equal(fs.readFileSync(path.join(repo, 'app', 'a.txt'), 'utf8'), 'mine')
  assert.equal(g(repo, 'status', '--porcelain'), '')
})

test('only this project’s own worktrees, and only a commit they have', async () => {
  const w = await make()
  const { head } = await previewSolo(repo, 'proj', w.cwd)
  await assert.rejects(previewSolo(repo, 'proj', repo), /no worktree of its own/)
  await assert.rejects(previewSolo(repo, 'proj', path.join(w.cwd, '..', '..', 'proj')), /no worktree of its own/)
  await assert.rejects(mergeSolo(repo, 'proj', w.cwd, 'main', 'main'), /changed since you looked/)
  await assert.rejects(mergeSolo(repo, 'proj', w.cwd, head.replace(/./g, 'a'), 'main'), /changed since you looked/)
})

test('it goes into the branch that was shown, or nowhere', async () => {
  const w = await make()
  const { head } = await previewSolo(repo, 'proj', w.cwd)
  await assert.rejects(mergeSolo(repo, 'proj', w.cwd, head, 'other'), /on main now, not other/)
})

test('a branch that has a pull request already is not a failure', () => {
  const url = 'https://github.com/o/r/pull/7'
  assert.equal(existingPr(`a pull request for branch "solo/x" into branch "main" already exists:\n${url}`), url)
  assert.equal(existingPr(`GraphQL: No commits between main and solo/x (see ${url})`), undefined)
})
