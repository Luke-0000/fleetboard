// The model, effort and permission mode chosen for a console become flags; nothing else gets through.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentById, tuneArgs, validModel } from '../../src/shared/agents'

const claude = agentById('claude')!

test('what was chosen, and only that', () => {
  assert.deepEqual(tuneArgs(claude, {}), [])
  assert.deepEqual(tuneArgs(claude, { model: 'opus', effort: 'high', mode: 'plan' }), ['--model', 'opus', '--effort', 'high', '--permission-mode', 'plan'])
  assert.deepEqual(tuneArgs(claude, { model: 'claude-opus-5-6[1m]' }), ['--model', 'claude-opus-5-6[1m]'])
})
test('a board file cannot smuggle a flag, a cmd.exe variable or a wider permission in', () => {
  for (const model of ['--dangerously-skip-permissions', '%PATH%', 'a b', 'x"&calc', '', 5]) assert.equal(validModel(model), false, String(model))
  assert.deepEqual(tuneArgs(claude, { model: '-x', effort: 'huge', mode: 'bypassPermissions' }), [])
})
test('an agent that takes none of these gets none', () => assert.deepEqual(tuneArgs(agentById('codex')!, { model: 'opus', effort: 'high', mode: 'plan' }), []))
