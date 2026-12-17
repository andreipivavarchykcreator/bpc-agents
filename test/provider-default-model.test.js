import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeDefaultModel } from '../plugins/models/provider-settings.js'

test('default model normalizes the agentDefaultModel selection', () => {
  assert.deepEqual(normalizeDefaultModel({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' }),
    { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' })
  assert.deepEqual(normalizeDefaultModel({ provider: 'deepseek-official', model: 'deepseek-v4-pro' }),
    { provider: 'deepseek-official', model: 'deepseek-v4-pro' })
})

test('default model rejects incomplete selections', () => {
  assert.equal(normalizeDefaultModel({ provider: 'routerai' }), null)
  assert.equal(normalizeDefaultModel({ provider: '', model: 'm' }), null)
  assert.equal(normalizeDefaultModel({ provider: 'p', model: '' }), null)
  assert.equal(normalizeDefaultModel(null), null)
  assert.equal(normalizeDefaultModel(undefined), null)
  assert.equal(normalizeDefaultModel('opencode-go/deepseek-v4.1-flash'), null)
})
