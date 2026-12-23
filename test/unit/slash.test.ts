import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSlash, slashOptions } from '../../src/renderer/src/voice/slash'

test('the board takes its own, by either name; everything else is for the CLI, as typed', () => {
  assert.deepEqual(parseSlash('/resume parser bug'), { name: 'resume', rest: 'parser bug', by: 'app', known: true })
  assert.deepEqual(parseSlash(' /cost '), { name: 'usage', rest: '', by: 'app', known: true })
  assert.deepEqual(parseSlash('/compact keep the plan'), { name: 'compact', rest: 'keep the plan', by: 'cli', known: true })
  assert.deepEqual(parseSlash('/my-plugin:Deploy'), { name: 'my-plugin:Deploy', rest: '', by: 'cli', known: false }, 'which may as well be an answer such as /data')
})
test('a path, a sentence or a lone slash is not one', () => {
  for (const t of ['/usr/bin/env is missing', '/etc/hosts', 'use /clear', '/', '// TODO']) assert.equal(parseSlash(t), null, t)
})
test('offers the CLI’s only when a console would get them', () => {
  assert.deepEqual(slashOptions('/me', false).map((s) => s.name), ['memory'])
  assert.deepEqual(slashOptions('/m', true).map((s) => s.name), ['memory', 'model', 'mcp'])
  assert.deepEqual(slashOptions('/memory now', true), [])
})
