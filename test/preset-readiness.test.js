import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readinessRows } from '../plugins/presets/preset-readiness.js'

test('readiness rows distinguish connections and model', () => {
  const rows = readinessRows({
    connections: { total: 2, missing: 1 },
    model: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
  })
  assert.deepEqual(rows.map(row => [row.id, row.ok]), [
    ['connections', false], ['model', true],
  ])
  assert.match(rows[0].label, /не хватает секретов у 1 из 2/)

  const ready = readinessRows({
    connections: { total: 1, missing: 0 },
    model: { provider: 'p', model: 'm' },
  })
  assert.ok(ready.every(row => row.ok))
  assert.equal(readinessRows({}).find(row => row.id === 'connections').label, 'Подключения внешней системы: папка не выбрана')
})
