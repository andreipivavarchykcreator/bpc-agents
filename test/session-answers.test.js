import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerRoutesByStep, collectAnswerRoutes, collectSessionSkills } from '../plugins/sessions/session-answers.js'

test('skill receipts require a successful matching tool call and preserve inherited loads', () => {
  const content = [{ type: 'text', text: '<skill_content name="demo">\n<skill_resources>\nBase directory for this skill: /data/R&amp;D/demo\n' }]
  const call = callId => ({ type: 'tool/call', data: { name: 'skill', arguments: '{"name":"demo"}', callId } })
  const result = (toolCallId, isError, turn) => ({
    type: 'tool/result', data: { turn, message: { content, toolCallId, isError } },
  })
  const events = [call('first'), result('first', false, 1), { type: 'session/end-seed' },
    call('failed'), result('failed', true, 2), result('unrelated', false, 3)]
  assert.deepEqual(collectSessionSkills(events), {
    catalog: null, loaded: [{ name: 'demo', turn: 1, directory: '/data/R&D/demo' }],
  })
})

test('answer routes come from the saved assistant message before the request header', () => {
  const events = [
    { seq: 1, type: 'request/header', data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-v4-pro' } } } },
    { seq: 2, type: 'assistant/message', data: { turn: 1, step: 1, message: { source: { kind: 'model', provider: 'routerai', model: 'openai/gpt-6.1-sol' } } } },
  ]
  assert.deepEqual(collectAnswerRoutes(events), [
    { seq: 2, turn: 1, step: 1, provider: 'routerai', model: 'openai/gpt-6.1-sol' },
  ])
})

test('answers without model metadata stay unknown instead of borrowing current settings', () => {
  const events = [
    { seq: 5, type: 'assistant/message', data: { turn: 2, step: 1, message: { role: 'assistant', content: [] } } },
  ]
  assert.deepEqual(collectAnswerRoutes(events), [
    { seq: 5, turn: 2, step: 1, provider: null, model: null },
  ])
})

test('a request header of the same step supplies the route when the message carries none', () => {
  const events = [
    { seq: 3, type: 'request/header', data: { header: { config: { provider: 'moonshotai', model: 'kimi-k3.1-pro', reasoningEffort: 'high' } } } },
    { seq: 4, type: 'assistant/message', data: { turn: 3, step: 2, message: {} } },
  ]
  assert.deepEqual(collectAnswerRoutes(events), [
    { seq: 4, turn: 3, step: 2, provider: 'moonshotai', model: 'kimi-k3.1-pro', reasoningEffort: 'high' },
  ])
})

test('the last attempt wins for one step', () => {
  const answers = collectAnswerRoutes([
    { seq: 1, type: 'assistant/message', data: { turn: 1, step: 1, message: { source: { provider: 'p', model: 'old' } } } },
    { seq: 2, type: 'assistant/message', data: { turn: 1, step: 1, message: { source: { provider: 'p', model: 'new' } } } },
  ])
  assert.equal(answerRoutesByStep(answers).get('1:1').model, 'new')
})
