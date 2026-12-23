import { test } from 'node:test'
import assert from 'node:assert/strict'
import { look, newLimit, parseTokens } from '../../src/shared/limit'

test('only what is used from here on counts, across /clear, and a resume starts it over', () => {
  let l = look(newLimit(100), 'a', 5000)
  assert.deepEqual([l.used, l.hit], [0, undefined], 'a resumed conversation’s history is not its doing')
  l = look(l, 'a', 5060)
  assert.equal(l.used, 60)
  l = look(l, 'b', 0)
  assert.equal(l.used, 60, '/clear keeps the count')
  l = look(l, 'b', 45)
  assert.deepEqual([l.used, l.hit], [105, true])
  // not looked at while paused: the next look means it was resumed
  l = look(l, 'b', 50)
  assert.deepEqual([l.used, l.hit], [5, undefined])
  assert.equal(look(l, 'b', 40).used, 5, 'a log that shrank takes nothing back')
})
test('a limit as people type one', () => {
  assert.deepEqual(['500k', '2.5M', '1,000', ' 3 m '].map(parseTokens), [500_000, 2_500_000, 1000, 3_000_000])
  for (const bad of ['', '0', '-5', 'lots', '1e9', '5 km']) assert.equal(parseTokens(bad), null, bad)
})
