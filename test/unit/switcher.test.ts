import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rank, type Target } from '../../src/renderer/src/panels/switcher'

const t = (kind: Target['kind'], label: string, sub = ''): Target => ({ key: label, kind, label, sub, run: () => {} })
const all = [t('Console', 'Maya', 'Claude Code · Idle'), t('Workspace', 'Main'), t('Panel', 'Code'), t('File', 'main.ts', 'src/main/main.ts'), t('Session', 'Fix the domain table', '/work/app')]
const got = (q: string) => rank(all, q).map((x) => x.label)

test('nothing typed: the board and its panels, not every file and conversation', () => assert.deepEqual(got(' '), ['Maya', 'Main', 'Code']))
test('a name that starts with it first, then one that has it, then the line under it', () => {
  assert.deepEqual(got('MAIN'), ['Main', 'main.ts', 'Fix the domain table'])
  assert.deepEqual(got('code'), ['Code', 'Maya'])
})
test('every word counts', () => {
  assert.deepEqual(got('main src'), ['main.ts'])
  assert.deepEqual(got('zebra'), [])
})
