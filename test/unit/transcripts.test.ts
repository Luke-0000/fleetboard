import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { contextOf, findIn, listSessions, said, summarize } from '../../src/main/transcripts'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-transcripts-'))
const ID = '4a1f6a2e-9a55-4c1e-8e2b-0c3d5e6f7a8b'
const lines = (...r: object[]) => r.map((x) => JSON.stringify(x)).join('\n') + '\n'
const user = (content: unknown, more = {}) => ({ type: 'user', cwd: dir, gitBranch: 'main', message: { role: 'user', content }, ...more })
const reply = (text: string, usage?: object, more = {}) => ({ type: 'assistant', message: { model: 'claude-x', content: [{ type: 'text', text }], usage }, ...more })
const put = (id: string, text: string) => {
  const f = path.join(dir, 'projects', 'p', `${id}.jsonl`)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, text)
  return f
}

test('what was said leaves out tool results, injected context and subagents', () => {
  assert.equal(said(user('fix the login')), 'fix the login')
  assert.equal(said(user('<system-reminder>x</system-reminder>')), '')
  assert.equal(said(user([{ type: 'tool_result', content: 'secret' }])), '')
  assert.equal(said(user('hi', { isMeta: true })), '')
  assert.equal(said(reply('sub', undefined, { isSidechain: true })), '')
})

test('a title: the one given, else the first thing asked; records cut at the edges are passed over', () => {
  const log = lines({ type: 'mode' }, user('<command-name>/x</command-name>'), user('fix  the\nlogin'))
  assert.equal(summarize(log, log)?.title, 'fix the login')
  assert.equal(summarize(log + '{"type":"us', 'tail"}\n' + lines({ type: 'custom-title', customTitle: 'Old' }, { type: 'custom-title', customTitle: 'Login fix' }))?.title, 'Login fix')
  assert.equal(summarize(lines({ type: 'mode' }), ''), null)
})

test('listing: conversations only, and a changed one is read again', async () => {
  const f = put(ID, lines(user('first')))
  put('not-an-id', lines(user('x')))
  const [s, ...rest] = await listSessions([{ dir }])
  assert.equal(rest.length, 0)
  assert.deepEqual([s?.id, s?.title, s?.exists, s?.branch], [ID, 'first', true, 'main'])
  fs.appendFileSync(f, lines({ type: 'custom-title', customTitle: 'Renamed' }))
  assert.equal((await listSessions([{ dir }]))[0]?.title, 'Renamed')
  assert.deepEqual(await listSessions([{ dir: path.join(dir, 'none') }]), [])
})

test('search: any case, quotes and all, across the pieces a long log is read in, and only what was said', async () => {
  const pad = lines(user([{ type: 'tool_result', content: 'x'.repeat(3 * 1024 * 1024) }]))
  const f = put(ID, pad + pad + lines(user([{ type: 'tool_result', content: 'needle in a tool' }]), reply('He said "Zażółć the Parser" twice')))
  assert.match((await findIn(f, '"zażółć THE parser"')) ?? '', /said "Zażółć the Parser" twice/)
  assert.equal(await findIn(f, 'needle'), null)
  assert.equal(await findIn(f, 'parser', () => true), null, 'a newer search ended it')
})

test('context: everything the last reply read, not a subagent’s', () => {
  const u = { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 2000, output_tokens: 9 }
  assert.deepEqual(contextOf(lines(reply('a', { input_tokens: 1 }), reply('b', u), reply('c', { input_tokens: 7 }, { isSidechain: true }), user('next'))), { tokens: 2105, model: 'claude-x' })
  assert.equal(contextOf(lines(user('hi'))), null)
})
