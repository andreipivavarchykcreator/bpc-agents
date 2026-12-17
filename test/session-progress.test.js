import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarizeProgress } from '../plugins/sessions/session-progress.js'

const call = (callId, name, args) => ({ type: 'tool/call', data: { turn: 1, step: 1, callId, name, arguments: JSON.stringify(args) } })
const result = (callId, text, isError = false) => ({
  type: 'tool/result',
  data: { message: { isError, toolCallId: callId, content: [{ type: 'text', text }] } },
})

test('an open turn reports steps, calls, failures and files', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', data: { content: [{ type: 'text', text: 'Собери отчёт' }] } },
    { type: 'step/end', data: { turn: 1, step: 1 } },
    call('a', 'write', { file_path: 'C:/work/report.md' }),
    result('a', 'written'),
    call('b', 'grep', { pattern: 'TODO' }),
    result('b', 'Error: too many matches', true),
    call('c', 'pwsh', { command: 'dir' }),
    { type: 'step/end', data: { turn: 1, step: 2 } },
  ])
  assert.equal(summary.interrupted, true)
  assert.equal(summary.turn, 1)
  assert.equal(summary.steps, 2)
  assert.equal(summary.toolCalls, 3)
  assert.equal(summary.failed, 1)
  assert.equal(summary.pending, 1)
  assert.deepEqual(summary.files, ['C:/work/report.md'])
  assert.equal(summary.lastUser, 'Собери отчёт')
})

test('a finished turn is not interrupted', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'step/end', data: { turn: 1, step: 1 } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ])
  assert.equal(summary.interrupted, false)
  assert.equal(summary.steps, 1)
})

test('a turn ended as interrupted is surfaced as interrupted', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 4 } },
    { type: 'step/end', data: { turn: 4, step: 1 } },
    { type: 'turn/end', data: { turn: 4, reason: { kind: 'interrupted' } } },
  ])
  assert.equal(summary.interrupted, true)
  assert.equal(summary.turn, 4)
  assert.equal(summary.steps, 1)
})

test('a turn still running in a live session is work, not an interruption', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'step/end', data: { turn: 1, step: 1 } },
    call('a', 'read_file', { file_path: 'C:/work/report.md' }),
  ], { live: true })
  assert.equal(summary.interrupted, false)
  assert.equal(summary.turn, 1)
  assert.equal(summary.steps, 1)
  assert.equal(summary.toolCalls, 1)
})

test('a live session whose last turn ended interrupted still reports it', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 3 } },
    { type: 'turn/end', data: { turn: 3, reason: { kind: 'interrupted' } } },
  ], { live: true })
  assert.equal(summary.interrupted, true)
  assert.equal(summary.turn, 3)
})

test('an open turn in a session DSH no longer holds is an interruption', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 7 } },
    { type: 'step/end', data: { turn: 7, step: 1 } },
  ], { live: false })
  assert.equal(summary.interrupted, true)
  assert.equal(summary.turn, 7)
})

test('unknown external outcomes are named with their object', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 2 } },
    call('j', 'jira_write_issue', { action: 'create' }),
    result('j', JSON.stringify({ state: 'unknown', object: 'Created by test', possibleKey: 'DEV-1' })),
  ])
  assert.deepEqual(summary.unknown, [{ name: 'jira_write_issue', object: 'Created by test' }])
})

test('system reminders do not replace the user prompt', () => {
  const summary = summarizeProgress([
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', data: { content: [{ type: 'text', text: '<system-reminder>ctx</system-reminder>' }] } },
    { type: 'user/message', data: { content: [{ type: 'text', text: 'Настоящая задача' }] } },
  ])
  assert.equal(summary.lastUser, 'Настоящая задача')
})
