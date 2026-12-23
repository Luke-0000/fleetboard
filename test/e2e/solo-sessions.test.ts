// One agent used on its own, from the panels a person uses: started with a model, effort and mode in
// its own worktree, its diff commented on, and a conversation from another app found and forked.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { App, git, makeRepo, makeSandbox } from './harness'

const sb = makeSandbox()
const repo = makeRepo(sb, 'repo', { 'README.md': '# demo\n', 'a.ts': 'const one = 1\nconst two = 2\n' })
const OLD = '4a1f6a2e-9a55-4c1e-8e2b-0c3d5e6f7a8b'
// as the desktop app or a terminal would have left it (in the folder the fake looks in for this repo)
const old = path.join(sb.home, '.claude', 'projects', repo.replace(/[^a-zA-Z0-9]/g, '-'), `${OLD}.jsonl`)
fs.mkdirSync(path.dirname(old), { recursive: true })
fs.writeFileSync(
  old,
  [
    { type: 'user', cwd: repo, gitBranch: 'main', message: { role: 'user', content: 'Why is the parser slow?' } },
    { type: 'assistant', cwd: repo, message: { model: 'claude-x', content: [{ type: 'text', text: 'It rereads the pelican table.' }], usage: { input_tokens: 5, cache_read_input_tokens: 41995 } } }
  ].map((r) => JSON.stringify(r)).join('\n') + '\n'
)
fs.utimesSync(old, new Date(Date.now() - 3600_000), new Date(Date.now() - 3600_000))

let app: App
after(() => app?.close())
const shot = (name: string) => (process.env.E2E_SHOTS ? app.screenshot(path.join(process.env.E2E_SHOTS, `${name}.png`)) : undefined)
/** set a field the way typing does, so React sees it */
const fill = (sel: string, value: string) =>
  app.eval(({ sel, value }) => {
    const el = document.querySelector(sel) as HTMLInputElement
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }, { sel, value })
const starts = () => app.fakeLog((e) => e.event === 'start')

test('a console starts in its own worktree with the model, effort and mode picked', async () => {
  app = await App.launch({ sandbox: sb })
  await app.openProject(repo)
  await app.eval(() => (window as any).__fleetboard.useApp.getState().openPanel('spawn', { agentId: 'claude' }))
  await app.waitFor(() => app.eval(() => !!document.querySelector('[aria-label="Model"]')), { label: 'the spawn panel' })
  await fill('[aria-label="Model"]', 'opus')
  await fill('[aria-label="Effort"]', 'high')
  await fill('[aria-label="Permissions"]', 'plan')
  await app.click('[aria-label="Give each console its own git worktree"]')
  await shot('spawn')
  await app.click('.btn.primary', 'Spawn')
  const s = await app.waitFor(() => starts()[0], { timeout: 30_000, label: 'claude started' })
  const args = s.args.join(' ')
  for (const want of ['--model opus', '--effort high', '--permission-mode plan']) assert.ok(args.includes(want), args)
  assert.match(s.cwd, /worktrees[\\/].+[\\/]solo-/)
  assert.match(git(sb, s.cwd, 'branch', '--show-current'), /^solo\//)
})

test('a comment on its diff reaches it', async () => {
  const cwd = starts()[0].cwd
  fs.writeFileSync(path.join(cwd, 'a.ts'), 'const one = 1\nconst two = 3\n')
  await app.click('[title="Review its changes"]')
  await app.waitFor(async () => (await app.texts('.gv-name')).includes('a.ts'), { label: 'the changed file' })
  await app.click('.gv-file', 'a.ts')
  // the line as it is now: line 2, the added one
  await app.waitFor(() => app.eval(() => !!document.querySelector('.gdl.add .gdl-add')), { label: 'the diff' })
  await app.click('.gdl.add .gdl-add')
  await app.waitFor(() => app.eval(() => !!document.querySelector('.gdl-draft')), { label: 'the comment box' })
  await app.eval(() => {
    const el = document.querySelector('.gdl-draft') as HTMLTextAreaElement
    el.value = 'should stay two'
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  await app.waitFor(async () => (await app.texts('.gdl-note')).length === 1, { label: 'the comment under its line' })
  await shot('review')
  await app.click('.gv-review .btn', 'Send')
  const p = await app.waitFor(() => app.fakeLog((e) => JSON.stringify(e).includes('should stay two'))[0], { timeout: 20_000, label: 'the comment arriving' })
  assert.match(JSON.stringify(p), /a\.ts:2 `const two = 3`: should stay two/)
})

test('a conversation from another app is found by what was said in it, and forked', async () => {
  await app.eval(() => (window as any).__fleetboard.useApp.getState().closeDrawer())
  await app.click('.chip', 'Sessions')
  await app.waitFor(() => app.eval(() => !!document.querySelector('[aria-label="Search sessions"]')), { label: 'the panel' })
  await fill('[aria-label="Search sessions"]', 'PELICAN table')
  await app.waitFor(async () => (await app.texts(`[data-session="${OLD}"]`))[0]?.includes('rereads the pelican table'), { label: 'the match' })
  await shot('sessions')
  await app.click(`[data-session="${OLD}"] .btn`, 'Fork')
  const s = await app.waitFor(() => starts()[1], { timeout: 30_000, label: 'the fork started' })
  assert.match(s.args.join(' '), new RegExp(`--resume ${OLD} --fork-session --session-id (?!${OLD})`))
  assert.equal(path.resolve(s.cwd).toLowerCase(), path.resolve(repo).toLowerCase())
  // it has the whole conversation, and says how much that is
  await app.waitFor(async () => (await app.texts('.node-sub')).some((t) => t.includes('42k ctx')), { label: 'the context meter' })
  await shot('board')
  const forks = await app.eval(() => (window as any).__fleetboard.useApp.getState().project.workspaces.flatMap((w: any) => w.nodes).filter((n: any) => n.data.forkFrom).length)
  assert.equal(forks, 0, 'started once as a fork: a restart resumes it, not another copy')
})
