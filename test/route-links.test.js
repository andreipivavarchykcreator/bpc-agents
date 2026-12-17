import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countLinkStates, modelLinkState, summarizeAllowedModels, summarizeDelegation } from '../plugins/models/route-links.js'

test('confirmed catalog absence differs from an unavailable catalog', () => {
  assert.deepEqual(modelLinkState('authenticated-list', ['a', 'b'], 'c'), {
    state: 'missing', reason: 'каталог провайдера не содержит эту модель',
  })
  assert.deepEqual(modelLinkState('authenticated-list', ['a', 'b'], 'a'), { state: 'ok' })
  assert.deepEqual(modelLinkState('needs-key', [], 'a'), { state: 'unknown', reason: 'для каталога нужен API-ключ' })
  assert.deepEqual(modelLinkState('auth-rejected', [], 'a'), { state: 'unknown', reason: 'провайдер отклонил ключ' })
  assert.deepEqual(modelLinkState('unavailable', [], 'a'), { state: 'unknown', reason: 'каталог временно недоступен' })
  assert.deepEqual(modelLinkState('authenticated-list', ['a'], 'a', false), {
    state: 'unconfigured', reason: 'модель не добавлена в профиль',
  })
})

test('allowed subagent routes resolve against provider state', () => {
  const providers = new Map([
    ['routerai', { status: 'authenticated-list', models: ['openai/gpt-6.1-sol'], configured: true }],
    ['moonshotai', { status: 'needs-key', models: [], configured: true }],
  ])
  const links = summarizeAllowedModels([
    { provider: 'routerai', model: 'openai/gpt-6.1-sol' },
    { provider: 'routerai', model: '~anthropic/claude-opus-latest' },
    { provider: 'moonshotai', model: 'kimi-k3' },
    { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
  ], providers)
  assert.deepEqual(links.map(link => link.state), ['ok', 'missing', 'unknown', 'unconfigured'])
  assert.deepEqual(countLinkStates(links), { ok: 1, missing: 1, unknown: 1, unconfigured: 1 })
})

test('delegation summary counts only confirmed routes', () => {
  const summary = summarizeDelegation(
    { enabled: true, allowedModels: [{ provider: 'p', model: 'a' }, { provider: 'p', model: 'b' }] },
    { allowedAgentPresets: ['agents3-architect'], agentPreset: 'agents3-architect' },
    [{ state: 'ok' }, { state: 'unknown' }],
  )
  assert.deepEqual(summary, { enabled: true, models: 2, modelsOk: 1, presets: ['agents3-architect'], defaultPreset: 'agents3-architect' })
  assert.deepEqual(summarizeDelegation(null, null, []), {
    enabled: false, models: 0, modelsOk: 0, presets: null, defaultPreset: null,
  })
})
