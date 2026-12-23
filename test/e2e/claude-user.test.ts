// Someone who knows Claude Code, on their first board: they type and Claude does it, the next message
// goes on in the same conversation, slash commands work, and a terminal copies and pastes like one.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { App, makeRepo, makeSandbox } from './harness'

const sb = makeSandbox()
const repo = makeRepo(sb, 'repo', { 'README.md': '# demo\n' })
const OLD = '4a1f6a2e-9a55-4c1e-8e2b-0c3d5e6f7a8b'
const old = path.join(sb.home, '.claude', 'projects', repo.replace(/[^a-zA-Z0-9]/g, '-'), `${OLD}.jsonl`)
fs.mkdirSync(path.dirname(old), { recursive: true })
fs.writeFileSync(old, JSON.stringify({ type: 'user', cwd: repo, message: { role: 'user', content: 'Why is the parser slow?' } }) + '\n')

let app: App
after(() => app?.close())
const shot = (name: string) => (process.env.E2E_SHOTS ? app.screenshot(path.join(process.env.E2E_SHOTS, `${name}.png`)) : undefined)
const BAR = '.command-bar .command-input'
const press = (sel: string, key: string, init: object = {}) =>
  app.eval(({ sel, key, init }) => document.querySelector(sel)!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })), { sel, key, init })
/** type in the bar, as React sees it */
const bar = async (text: string, enter = true) => {
  await app.eval(({ sel, text }) => {
    const el = document.querySelector(sel) as HTMLInputElement
    el.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, { sel: BAR, text })
  if (enter) await press(BAR, 'Enter')
}
const starts = () => app.fakeLog((e) => e.event === 'start')
const prompts = () => app.fakeLog((e) => e.event === 'prompt').map((e) => e.prompt as string)
const to = async () => (await app.texts('.cb-to'))[0]?.trim()

test('an empty board starts the way a terminal does: new, continue or resume', async () => {
  app = await App.launch({ sandbox: sb })
  await app.openProject(repo)
  await app.waitFor(async () => (await app.texts('.empty-board .btn')).some((t) => t.includes('Continue “Why is the parser slow?”')), { label: 'the last conversation' })
  const offers = (await app.texts('.empty-board .btn')).join(' | ')
  assert.match(offers, /Start Claude Code/)
  assert.match(offers, /Resume…/)
  assert.equal(await to(), 'New Claude Code')
  await shot('empty')
})

test('what is typed in the bar is done by one Claude, and the next message goes to it too', async () => {
  await bar('fix the heron')
  await app.waitFor(() => prompts().includes('fix the heron'), { timeout: 40_000, label: 'the prompt' })
  assert.equal(starts().length, 1)
  assert.equal(starts()[0].role, 'solo', 'no team')
  const name = await app.waitFor(async () => (await to()) !== 'New Claude Code' && (await to()), { label: 'the bar names it' })
  await bar('and the egret')
  await app.waitFor(() => prompts().includes('and the egret'), { label: 'the second message' })
  assert.equal(starts().length, 1, 'the same conversation')
  assert.ok(name)
  await shot('bar')
  await press(BAR, 'ArrowUp')
  assert.equal(await app.eval((b) => (document.querySelector(b) as HTMLInputElement).value, BAR), 'and the egret', 'the up arrow brings back what was typed')
})

test('a goal drafted for a team and dropped leaves the bar on Claude', async () => {
  await app.click('.chip', 'Brainstorm')
  await app.waitFor(async () => (await to()) === 'Team', { label: 'the draft is for a team' })
  await press(BAR, 'Escape')
  await app.waitFor(async () => (await to()) !== 'Team', { label: 'back to one Claude' })
})

test('slash commands: the board’s own open here, Claude Code’s go to the console', async () => {
  await bar('/', false)
  const offered = await app.waitFor(async () => {
    const t = await app.texts('.mention-item')
    return t.length ? t.join(' ') : null
  }, { label: 'the commands' })
  assert.match(offered, /\/resume/)
  assert.match(offered, /\/compact/)
  await shot('slash')
  await bar('/resume parser')
  await app.waitFor(async () => (await app.texts(`[data-session="${OLD}"]`)).length === 1, { label: 'the conversation' })
  assert.equal(await app.eval(() => (document.querySelector('[aria-label="Search sessions"]') as HTMLInputElement).value), 'parser')
  await app.eval(() => (window as any).__fleetboard.useApp.getState().closePanel())
  await bar('/compact keep the plan')
  await app.waitFor(() => prompts().includes('/compact keep the plan'), { label: '/compact in the console' })
  await bar('/usage')
  await app.waitFor(() => app.eval(() => (window as any).__fleetboard.useApp.getState().drawer?.name === 'usage'), { label: 'usage' })
  await app.eval(() => (window as any).__fleetboard.useApp.getState().closeDrawer())
})

test('with nothing selected, Claude Code’s own command says what it needs; Shift+Tab switches to Team', async () => {
  await app.eval(() => (window as any).__fleetboard.useApp.getState().setSelection([]))
  await app.waitFor(async () => (await to()) === 'New Claude Code', { label: 'nothing selected' })
  const n = prompts().length
  await bar('/compact')
  await app.waitFor(async () => (await app.texts('.toast')).some((t) => t.includes('Select the console to run /compact in')), { label: 'the toast' })
  assert.equal(prompts().length, n)
  await press(BAR, 'Tab', { shiftKey: true })
  await app.waitFor(async () => (await to()) === 'Team', { label: 'Team' })
  await press(BAR, 'Tab', { shiftKey: true })
  await app.waitFor(async () => (await to()) === 'New Claude Code', { label: 'and back' })
})

test('? says where everything is', async () => {
  await bar('', false)
  await press(BAR, '?')
  await app.waitFor(async () => (await app.texts('.modal-title')).includes('Coming from Claude Code'), { label: 'help' })
  await shot('help')
  await app.eval(() => (window as any).__fleetboard.useApp.getState().closePanel())
})

test('in a console, Ctrl+C copies what is selected and interrupts when nothing is; Ctrl+V is left to paste', { skip: process.platform !== 'win32' }, async () => {
  const T = '.console-body .xterm-helper-textarea'
  // the real clipboard is the person's: only what would be written to it is looked at
  await app.eval(() => {
    const w = window as any
    w.copied = []
    navigator.clipboard.writeText = async (t: string) => void w.copied.push(t)
  })
  const sent = () => app.fakeLog((e) => e.event === 'keys').map((e) => e.data as string).join('')
  // full size: on a tile zoomed out, a press zooms in instead of selecting
  await app.eval(() => {
    const app = (window as any).__fleetboard.useApp.getState()
    app.enterFocus(app.project.workspaces[0].nodes.find((n: any) => n.type === 'console').id)
  })
  await new Promise((r) => setTimeout(r, 1200))
  // select everything in the terminal, as a drag over it would
  const box = await app.eval(() => {
    const r = document.querySelector('.console-body .xterm-screen')!.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  await app.drag({ x: box.x + 4, y: box.y + 4 }, { x: box.x + box.w - 8, y: box.y + box.h - 8 })
  await press(T, 'c', { ctrlKey: true, code: 'KeyC', keyCode: 67 })
  const copied = await app.waitFor(() => app.eval(() => (window as any).copied[0] as string), { label: 'the copy' })
  assert.match(copied, /fix the heron/)
  assert.ok(!sent().includes('\x03'), 'the agent was not interrupted')
  assert.equal(await press(T, 'v', { ctrlKey: true, code: 'KeyV', keyCode: 86 }), true, 'not taken from the browser, which pastes')
  assert.ok(!sent().includes('\x16'))
  const paste = (kind: 'text' | 'image') =>
    app.eval(({ T, kind }) => {
      const d = new DataTransfer()
      if (kind === 'text') d.setData('text/plain', 'pasted words')
      else d.items.add(new File([new Uint8Array(4)], 'shot.png', { type: 'image/png' }))
      document.querySelector(T)!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))
    }, { T, kind })
  await paste('text')
  await app.waitFor(() => sent().includes('pasted words'), { label: 'the pasted text' })
  await paste('image')
  await app.waitFor(() => sent().includes('\x1bv'), { label: 'Claude Code’s own key for a picture' })
  // nothing selected now: the same key interrupts
  await press(T, 'c', { ctrlKey: true, code: 'KeyC', keyCode: 67 })
  await app.waitFor(() => app.fakeLog((e) => e.event === 'exit')[0], { label: 'the interrupt' })
})

test('nothing went wrong in the window on the way', () => assert.deepEqual(app.rendererErrors, []))
