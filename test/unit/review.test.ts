import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diffLines, reviewMessage, sameSpot } from '../../src/renderer/src/workbench/review'

const diff = ['diff --git a/x.sql b/x.sql', '--- a/x.sql', '+++ b/x.sql', '@@ -3,3 +3,3 @@ fn', ' keep', '--- old note', '+++ new', ' end', '\\ No newline at end of file', '@@ -20 +20,2 @@', ' a', '+b', ''].join('\n')

test('each line has the number it has in its file, even one that looks like a header', () => {
  assert.deepEqual(diffLines(diff).map((l) => [l.cls, l.line]), [
    ['meta', undefined], ['meta', undefined], ['meta', undefined],
    ['hunk', undefined], ['', 3], ['del', 4], ['add', 4], ['', 5], ['meta', undefined],
    ['hunk', undefined], ['', 20], ['add', 21], ['', undefined]
  ])
})
test('the message is one line and says where each comment is', () => {
  const m = reviewMessage([{ path: 'a.ts', line: 4, removed: false, code: '  let x', text: 'use\nconst' }, { path: 'b.ts', line: 9, removed: true, code: 'y()', text: 'why?' }])
  assert.ok(!m.includes('\n'))
  assert.match(m, /\(1\) a\.ts:4 `let x`: use const \(2\) b\.ts:9 \(removed line\) `y\(\)`: why\?$/)
})

test('a line knows its file, from the headers of a diff of several or as given for one', () => {
  const two = [diff, 'diff --git "a/o\u017c d.ts" "b/o\u017c d.ts"', '--- "a/o\u017c d.ts"', '+++ /dev/null', '@@ -1 +0,0 @@', '-gone'].join('\n')
  const at = diffLines(two).filter((l) => l.line).map((l) => l.path)
  assert.deepEqual([...new Set(at)], ['x.sql', 'o\u017c d.ts'])
  assert.deepEqual([...new Set(diffLines('@@ -1 +1 @@\n-a\n+b', 'only.ts').map((l) => l.path))], [undefined, 'only.ts'])
})
test('a comment on a commit names it, and shows under that commit only', () => {
  const c = { path: 'a.ts', line: 1, removed: false, code: 'b', text: 'no', commit: 'abc1234' }
  assert.match(reviewMessage([c]), /a\.ts:1 in commit abc1234 `b`: no$/)
  const l = { text: '+b', cls: 'add' as const, line: 1, path: 'a.ts' }
  assert.deepEqual([sameSpot(c, l, 'abc1234'), sameSpot(c, l)], [true, false])
})
