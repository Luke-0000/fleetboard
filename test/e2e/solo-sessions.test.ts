// One agent used on its own, from the panels a person uses: started with a model, effort and mode in
// its own worktree, its diff commented on, its work merged, a conversation from another app found and
// forked; a token limit, the quick switcher, windows of their own, and a model per team role.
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
  await app.click('.modal-foot .btn.primary', 'Start')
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

const state = <T>(pick: string) => app.eval((pick) => new Function('s', `return ${pick}`)((window as any).__fleetboard.useApp.getState()) as T, pick)
const nodes = () => state<any[]>('s.project.workspaces.flatMap((w) => w.nodes).filter((n) => n.type === "console")')
/** as a person's keys arrive, wherever the focus is */
const press = (key: string, init: object = {}) => app.eval(({ key, init }) => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })), { key, init })

test('its worktree is merged into the branch you are on, and cleaned up', async () => {
  const cwd = starts()[0].cwd
  await app.click('[title^="Finish its worktree"]')
  await app.waitFor(() => app.eval(() => !!document.querySelector('.gdl.add')) .then(async (d) => d || (await app.texts('.settings-row')).some((t) => t.includes('a.ts'))), { label: 'what it did' })
  await fill('[aria-label="Commit message"]', 'Two is three')
  await shot('finish')
  await app.click('.btn.primary', 'Commit and merge')
  await app.waitFor(() => fs.readFileSync(path.join(repo, 'a.ts'), 'utf8').includes('two = 3'), { label: 'the merge' })
  assert.match(git(sb, repo, 'log', '--format=%s', '-3'), /Two is three/)
  await app.waitFor(() => !fs.existsSync(cwd), { label: 'the worktree gone' })
  assert.ok(!(await nodes()).some((n) => n.data.cwd === cwd), 'its console closed')
  await app.waitFor(() => git(sb, repo, 'branch', '--list', 'solo/*') === '', { label: 'its branch gone' })
})

test('the quick switcher opens over a terminal, and goes to a file, a session and a console', async () => {
  const [fork] = await nodes()
  await app.eval(() => (document.querySelector('.xterm-helper-textarea') as HTMLElement).focus())
  await press('K', { ctrlKey: true, shiftKey: true })
  const box = '[aria-label^="Go to a console"]'
  await app.waitFor(() => app.eval((b) => !!document.querySelector(b), box), { label: 'the switcher' })
  assert.ok(await app.eval((b) => document.activeElement === document.querySelector(b), box), 'typing goes into it')
  await fill(box, 'parser slow')
  await app.waitFor(async () => (await app.texts('#switcher-list [role=option]')).some((t) => t.includes('Why is the parser slow?')), { label: 'the session' })
  await fill(box, 'a.ts')
  await app.waitFor(async () => (await app.texts('#switcher-list [aria-selected=true]'))[0]?.replace(/\s+/g, ' ').startsWith('a.ts a.ts'), { label: 'the file, by its path in the project' })
  await shot('switcher')
  await press('Enter')
  await app.waitFor(async () => (await state('s.panel?.name')) === 'code', { label: 'the file open' })
  await press('K', { ctrlKey: true, shiftKey: true })
  await app.waitFor(() => app.eval((b) => !!document.querySelector(b), box), { label: 'the switcher again' })
  await fill(box, fork.data.name)
  await press('Enter')
  await app.waitFor(async () => (await state('s.panel')) === null, { label: 'the panel closed' })
})

test('a console moves to a window of its own and back, with its keys and screen', async () => {
  const [fork] = await nodes()
  await app.click('[title="Open in its own window"]')
  const win = await app.target((url) => url === 'about:blank')
  try {
    await app.waitFor(() => win.eval<boolean>(`!!document.querySelector('.popout .xterm-rows, .popout canvas')`), { label: 'the terminal in it' })
    assert.equal(await win.eval('document.title'), `${fork.data.name} · Fleetboard`)
    assert.equal(await win.eval('typeof window.fb'), 'undefined', 'it can call nothing itself')
    assert.ok((await win.eval<number>(`document.querySelector('.popout .xterm-screen').getBoundingClientRect().width`)) > 300, 'fitted to its window')
    assert.notEqual(await win.eval(`getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`), '', 'the theme is there')
    assert.ok(!(await app.eval(() => !!document.querySelector('.console-body .xterm'))), 'not on the board too')
    if (process.env.E2E_SHOTS) await win.shot(path.join(process.env.E2E_SHOTS, 'popout.png'))
    // typed there, it reaches the agent
    await win.eval(`document.querySelector('.popout .xterm-helper-textarea').focus()`)
    await win.type('said from the window')
    await app.waitFor(() => app.fakeLog((e) => e.event === 'prompt' && e.prompt.includes('said from the window'))[0], { label: 'the prompt' })
  } finally {
    win.close()
  }
  await app.click('.console-ask .btn', 'Bring back')
  await app.waitFor(() => app.eval(() => !!document.querySelector('.console-body .xterm')), { label: 'back on the board' })
  assert.equal(starts().length, 2, 'the same process all along')
  // the workspace, as a window of all its consoles
  await app.click('[title^="Show this workspace"]')
  const all = await app.target((url) => url === 'about:blank')
  await app.waitFor(() => all.eval<boolean>(`document.querySelectorAll('.popout-tile').length === 1`), { label: 'the workspace' })
  // closed from its own side, as its X does
  await all.eval('window.close()').catch(() => {})
  all.close()
  await app.waitFor(() => app.eval(() => !!document.querySelector('.console-body .xterm')), { label: 'back after closing the window' })
})

test('a console that uses its token limit is paused, and Resume gives it as many again', async () => {
  await app.eval(() => (window as any).__fleetboard.useApp.getState().openPanel('spawn', { agentId: 'claude' }))
  await app.waitFor(() => app.eval(() => !!document.querySelector('[aria-label="Token limit"]')), { label: 'the spawn panel' })
  await fill('[aria-label="Token limit"]', '10k')
  await app.click('.modal-foot .btn.primary', 'Start')
  const s = await app.waitFor(() => starts()[2], { timeout: 30_000, label: 'claude started' })
  const id = (await app.waitFor(async () => (await nodes()).find((n) => n.data.limit?.session === s.session), { label: 'counted from its start' })).id
  const reply = (n: number, tokens: number) =>
    JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), requestId: `r${n}`, sessionId: s.session, cwd: repo, message: { id: `m${n}`, model: 'claude-x', content: [], usage: { input_tokens: tokens, output_tokens: 0 } } }) + '\n'
  const log = path.join(path.dirname(old), `${s.session}.jsonl`)
  fs.appendFileSync(log, reply(1, 4000))
  await app.waitFor(async () => (await nodes()).find((n) => n.id === id).data.limit.used === 4000, { timeout: 50_000, label: 'the first tokens' })
  assert.notEqual(await app.status(id), 'paused')
  fs.appendFileSync(log, reply(2, 7000))
  await app.waitStatus(id, 'paused', 50_000)
  await shot('limit')
  await app.invoke('pty:resume', id)
  await app.waitFor(async () => (await app.status(id)) !== 'paused', { label: 'resumed' })
  await app.waitFor(async () => (await nodes()).find((n) => n.id === id).data.limit.used === 0, { timeout: 50_000, label: 'a new allowance' })
  assert.notEqual(await app.status(id), 'paused')
  // looked at and left alone, it stays; a copy has the same limit
  const before = (await nodes()).map((n) => n.id)
  await app.click(`[data-node-id="${id}"] [aria-label="Set a token limit"]`)
  await app.waitFor(() => app.eval(() => document.activeElement?.getAttribute('aria-label') === 'Token limit'), { label: 'the field' })
  await app.eval(() => (document.activeElement as HTMLElement).blur())
  assert.equal((await nodes()).find((n) => n.id === id).data.limit.session, s.session, 'not started over')
  await app.click(`[data-node-id="${id}"] [title^="Fork:"]`)
  const copy = await app.waitFor(async () => (await nodes()).find((n) => !before.includes(n.id)), { label: 'the fork' })
  assert.equal(copy.data.limit?.tokens, 10_000)
})

test('a team lead starts with the model and effort set for its role', async () => {
  await app.invoke('store:setSettings', { teamTune: { lead: { model: 'opus', effort: 'max' } } })
  const p = await state<any>('s.project')
  await app.invoke('fleet:startLead', { projectId: p.id, projectPath: p.path, goal: 'say hello' })
  const s = await app.waitFor(() => starts().find((e) => e.role === 'lead'), { timeout: 30_000, label: 'the lead started' })
  assert.match(s.args.join(' '), /--model opus/)
  assert.match(s.args.join(' '), /--effort max/)
})

test('nothing went wrong in the window on the way', () => assert.deepEqual(app.rendererErrors, []))
