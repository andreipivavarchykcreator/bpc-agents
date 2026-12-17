import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyProbeError, classifyProbeStatus, probeRequest } from '../plugins/models/provider-check.js'

test('probe statuses stay distinguishable', () => {
  assert.deepEqual(classifyProbeStatus(200), { state: 'ok', reason: 'модель ответила' })
  assert.equal(classifyProbeStatus(401).state, 'auth-rejected')
  assert.equal(classifyProbeStatus(403).state, 'auth-rejected')
  assert.equal(classifyProbeStatus(429).state, 'rate-limited')
  assert.equal(classifyProbeStatus(404).state, 'model-unavailable')
  assert.equal(classifyProbeStatus(400, '{"error":"model not found"}').state, 'model-unavailable')
  assert.equal(classifyProbeStatus(503).state, 'provider-error')
  assert.equal(classifyProbeStatus(418).state, 'unknown')
})

test('probe errors name timeout separately from network failure', () => {
  assert.equal(classifyProbeError({ name: 'TimeoutError' }).state, 'timeout')
  assert.equal(classifyProbeError({ name: 'AbortError' }).state, 'timeout')
  assert.equal(classifyProbeError(new TypeError('fetch failed')).state, 'network')
})

test('probe request uses the configured endpoint and only supported protocols', () => {
  const request = probeRequest('routerai', { baseURL: 'https://routerai.example/v1', api: 'openai-completions' }, 'openai/gpt-6.1-sol')
  assert.equal(request.url, 'https://routerai.example/v1/chat/completions')
  assert.deepEqual(request.body, {
    model: 'openai/gpt-6.1-sol',
    messages: [{ role: 'user', content: 'ping' }],
    max_tokens: 1,
    stream: false,
  })
  assert.equal(probeRequest('custom', { api: 'anthropic' }, 'm'), null)
  assert.equal(probeRequest('custom', null, 'm'), null)
})
