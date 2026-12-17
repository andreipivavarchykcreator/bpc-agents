import assert from 'node:assert/strict'
import test from 'node:test'
import { taskScopeProjection } from '../plugins/project-memory/project-memory.js'

const message = (text, kind = 'user') => ({
  type: 'user/message', data: { source: { kind }, content: [{ type: 'text', text }] },
})

test('project-memory scope follows user continuations, survives replay and resets on a new subject', () => {
  const { apply, init, stateSchema } = taskScopeProjection
  const history = [message('Составь описание задачи'), message('Проверь код', 'skill-invocation'), message('Давай дальше!')]
  const state = history.reduce(apply, init())
  assert.equal(state.scope, 'task-description')
  const restored = stateSchema.parse(JSON.parse(JSON.stringify(state)))
  assert.equal(apply(restored, message('Продолжай')).scope, 'task-description')
  assert.equal(apply(restored, message('Проверь код')).scope, 'code-review')
  assert.equal(apply(restored, message('Какая версия Node в проекте?')).scope, null)
  assert.equal(apply(init(), message('Продолжай')).scope, null)
})
