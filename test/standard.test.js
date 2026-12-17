import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deriveStandard, rebase } from '../scripts/standard.mjs'
import { readFileSync } from 'node:fs'

const recipe = JSON.parse(readFileSync(new URL('../plugins/atlassian/standard.json', import.meta.url)))
const base = {
  id: 'standard', order: 1, plugins: [
    { id: 'tool-fs', config: { defaultLimit: 30 } },
    { id: 'planning', config: [{ id: 'plan-mode', config: { section: 'new upstream rules' } }] },
    { id: 'compaction', config: [{ id: 'compaction-basic', config: { upstream: true } }] },
    { id: 'tool-cordis' }, { id: 'tool-plugin-market' },
    { id: 'new-dsh-plugin', disabled: { __jsExpr: 'ctx.someCondition' } },
  ],
}

test('inherit Standard changes, preserve untouched config and keep local restrictions', () => {
  const built = deriveStandard(base, recipe)
  assert.deepEqual(built.plugins.map(row => row.id), ['atlassian-tools', 'tool-fs', 'planning', 'compaction', 'new-dsh-plugin'])
  assert.equal(built.plugins[0].config.readOnly, false)
  assert.deepEqual(built.plugins[1].config, { defaultLimit: 30, applyPatch: false })
  assert.equal(built.plugins[2].config[0].config.section, 'new upstream rules')
  assert.deepEqual(built.plugins[3].config[0].config, { upstream: true, thresholdRatio: 0.45, retainRatio: 0.12 })
  assert.deepEqual(built.plugins[4], base.plugins.at(-1))
  assert.equal(base.plugins[0].config.applyPatch, undefined)
})

test('custom fields, added rows, deletions and nested edits survive a Standard update', () => {
  const user = structuredClone(base)
  user.plugins[0].config.defaultLimit = 12
  user.plugins[2].config[0].disabled = true
  user.plugins.splice(3, 1, { id: 'personal' })
  const newer = structuredClone(base)
  newer.plugins[0].config = { defaultLimit: 60, another: 5 }
  newer.plugins[1].config[0].config.section = 'new text'
  newer.plugins[2].config.unshift({ id: 'extra' })
  newer.plugins.push({ id: 'new' })
  const merged = rebase(base, user, newer)
  assert.deepEqual(merged.plugins[0].config, { defaultLimit: 12, another: 5 })
  assert.equal(merged.plugins[1].config[0].config.section, 'new text')
  assert.ok(merged.plugins[2].config[1].disabled)
  assert.deepEqual(merged.plugins.map(row => row.id), ['tool-fs', 'planning', 'compaction', 'personal',
    'tool-plugin-market', 'new-dsh-plugin', 'new'])
})

test('an upstream deletion of a customized module or a required target blocks installation', () => {
  const user = structuredClone(base)
  user.plugins[0].disabled = true
  const newer = { ...base, plugins: base.plugins.slice(1) }
  assert.throws(() => rebase(base, user, newer), /conflict/)
  assert.throws(() => deriveStandard(newer, recipe), /required Standard row/)
})
