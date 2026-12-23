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
  const [s, ...rest] = await listSessions([{ agentId: 'claude', dir }])
  assert.equal(rest.length, 0)
  assert.deepEqual([s?.id, s?.title, s?.exists, s?.branch], [ID, 'first', true, 'main'])
  fs.appendFileSync(f, lines({ type: 'custom-title', customTitle: 'Renamed' }))
  assert.equal((await listSessions([{ agentId: 'claude', dir }]))[0]?.title, 'Renamed')
  assert.deepEqual(await listSessions([{ agentId: 'claude', dir: path.join(dir, 'none') }]), [])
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

test('Codex: its messages, folder and branch; not the context it adds, nor a session another one started', async () => {
  const home = path.join(dir, 'codex')
  const at = (id: string) => path.join(home, 'sessions', '2026', '12', '01', `rollout-2026-12-01T10-00-00-${id}.jsonl`)
  const item = (role: string, text: string) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } })
  const meta = (id: string, source: unknown) => ({ type: 'session_meta', payload: { id, cwd: dir, source, git: { branch: 'dev' } } })
  fs.mkdirSync(path.dirname(at(ID)), { recursive: true })
  fs.writeFileSync(at(ID), lines(meta(ID, 'cli'), item('user', '# AGENTS.md instructions for x'), item('developer', 'rules'), item('user', 'fix the heron'), item('assistant', 'The heron is fixed')))
  const SUB = ID.replace('4a', '5b')
  fs.writeFileSync(at(SUB), lines(meta(SUB, { subagent: 'review' }), item('user', 'review it')))
  const [s, ...rest] = await listSessions([{ agentId: 'codex', dir: home }])
  assert.equal(rest.length, 0)
  assert.deepEqual([s?.agentId, s?.id, s?.title, s?.branch, s?.exists], ['codex', ID, 'fix the heron', 'dev', true])
  assert.match((await findIn(at(ID), 'HERON is')) ?? '', /The heron is fixed/)
  assert.equal(await findIn(at(ID), 'rules'), null)
})

test('Gemini CLI: the folder from beside the log, the id from its first record, the summary it wrote', async () => {
  const home = path.join(dir, 'gemini')
  const chats = path.join(home, 'tmp', 'proj', 'chats')
  fs.mkdirSync(path.join(chats, ID), { recursive: true })
  const log = [{ sessionId: ID, projectHash: 'x', kind: 'main' }, { id: '1', type: 'user', content: [{ text: '<session_context>x' }] }, { id: '2', type: 'user', content: [{ text: 'find the egret' }] }, { id: '3', type: 'gemini', content: 'An egret, found' }]
  const f = path.join(chats, 'session-2026-12-01T10-00-4a1f6a2e.jsonl')
  fs.writeFileSync(f, lines(...log))
  assert.deepEqual(await listSessions([{ agentId: 'gemini', dir: home }]), [], 'no folder known yet')
  fs.writeFileSync(path.join(home, 'tmp', 'proj', '.project_root'), process.platform === 'win32' ? dir.toLowerCase() : dir)
  const [s] = await listSessions([{ agentId: 'gemini', dir: home }])
  assert.deepEqual([s?.agentId, s?.id, s?.title, s?.exists], ['gemini', ID, 'find the egret', true])
  assert.equal(path.resolve(s!.cwd), fs.realpathSync.native(dir), 'spelled as it is on disk')
  assert.match((await findIn(f, 'egret, found')) ?? '', /An egret, found/)
  fs.appendFileSync(f, lines({ $set: { summary: 'Egret hunt' } }))
  assert.equal((await listSessions([{ agentId: 'gemini', dir: home }]))[0]?.title, 'Egret hunt')
})
