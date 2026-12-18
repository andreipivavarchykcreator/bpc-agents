import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { editEntry } from '../plugins/bpc-credentials/edit-entry.js'
import { encryptVaultDocument, decryptVaultDocument } from '../plugins/bpc-credentials/bpc-credential-vault.js'
import { EventEmitter } from 'node:events'
import { keyProviders, endpoint } from '../plugins/resource-keys/host.js'
import { desktopProvider } from '../plugins/bpc-credentials/controls.js'
import { createBrokerService } from '../plugins/bpc-credentials/bpc-credential-broker-service.js'
import { createBrokerClient } from '../plugins/bpc-credentials/bpc-credential-broker-client.js'

test('independent providers expose only labels, states and permitted actions', async () => {
  const providers = keyProviders()
  const provider = { id: 'dev', title: 'Dev', resources: [{ ref: 'DEV_TASKS', label: 'Tasks', value: 'private' }],
    actions: new Map([['open', { label: 'Open', run: () => true }]]),
    status: async () => ({ states: { DEV_TASKS: 'ready' }, allowed: ['open'], token: 'private' }) }
  const remove = providers.register(provider)
  assert.equal(providers.owns('dev_tasks'), true)
  assert.throws(() => providers.register({ ...provider, id: 'other' }), /Duplicate/)
  assert.doesNotMatch(JSON.stringify(await providers.list()), /private/)
  assert.ok(await providers.run('dev', 'open'))
  remove()
  assert.equal(providers.owns('dev_tasks'), false)
  assert.deepEqual(await providers.list(), [])
})

test('local control rejects arbitrary actions, arguments, foreign origins and concurrent dialogs', async () => {
  const providers = keyProviders()
  const origin = 'http://127.0.0.1:3080'
  const child = new EventEmitter()
  let calls = 0, vault = false
  let status = { state: 'not-running', targets: {} }
  const provider = desktopProvider({ broker: { status: async () => status }, hasVault: () => vault,
    start(mode) { calls++; assert.equal(mode, 'setup'); return child } })
  providers.register(provider)
  const handle = endpoint(providers, () => origin, () => true)
  const post = (body, site = origin, header = '1') => handle(new Request(origin, {
    method: 'POST', headers: { origin: site, 'x-agents3-keys': header, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })).then(r => r.status)
  const setup = { id: 'bpc', action: 'setup' }
  assert.equal(await post(setup, 'https://example.com'), 403)
  assert.equal(await post(setup, origin, ''), 403)
  assert.equal(await post({ ...setup, path: 'program' }), 400)
  for (const action of ['write', 'serve', 'constructor', 'setup & launch']) assert.equal(await post({id:'bpc', action}), 409)
  assert.equal(calls, 0)
  assert.deepEqual((await Promise.all([post(setup), post(setup)])).sort(), [202,409])
  assert.equal(calls, 1)
  assert.deepEqual((await provider.status()).allowed, ['cancel'])
  child.emit('exit', 2)
  assert.match((await provider.status()).message, /отменён/)
  vault = true
  assert.deepEqual((await provider.status()).allowed, ['serve','write','edit-jira','edit-confluence'])
  status = { state: 'ready', targets: { BPC_JIRA: true }, writeEnabled: false }
  assert.deepEqual((await provider.status()).allowed, ['lock', 'check-jira'])
  assert.match((await provider.status()).message, /чтения/)
  assert.equal((await provider.status()).states.BPC_CONFLUENCE, 'Ключ не добавлен')
})

test('only an authenticated lock request stops a running helper', async t => {
  let locked = false
  const service = createBrokerService({ secrets: { BPC_JIRA: 'fake' }, token: 'fixture', onLock: () => { locked = true } })
  const { port } = await service.listen()
  t.after(() => service.close())
  const client = token => createBrokerClient({ readFile: async () => JSON.stringify({ port, token }) })
  await assert.rejects(client('bad').lock(), {code:'unauthorized'})
  assert.equal(locked, false)
  await client('fixture').lock()
  assert.ok(locked)
  assert.notEqual((await client('fixture').status()).state, 'ready')
})

test('per-service actions keep the existing write session through cancellation and save', async () => {
  const providers = keyProviders(), sent = []
  const child = Object.assign(new EventEmitter(), { connected: true, send: mode => sent.push(mode) })
  let current = { state: 'not-running' }
  const provider = desktopProvider({ broker: { status: async () => current }, hasVault: () => true,
    start(mode) { assert.equal(mode, 'write'); return child } })
  providers.register(provider)
  const run = key => providers.run('bpc', key)
  const edits = async () => (await providers.list())[0].actions.filter(a => a.resource)
  assert.equal((await edits())[1].label, 'Добавить или изменить')
  assert.ok(await run('write'))
  current = { state: 'ready', targets: { BPC_JIRA: true }, writeEnabled: true }
  child.emit('message', 'ready')
  assert.deepEqual(await edits(), [
    { key: 'edit-jira', resource: 'BPC_JIRA', label: 'Изменить' },
    { key: 'edit-confluence', resource: 'BPC_CONFLUENCE', label: 'Добавить ключ' },
    { key: 'check-jira', resource: 'BPC_JIRA', label: 'Проверить подключение' },
  ])
  assert.ok(await run('edit-confluence'))
  assert.equal(await run('edit-jira'), false)
  assert.ok(await run('cancel'))
  child.emit('message', 'cancelled')
  assert.ok(await run('edit-confluence'))
  current.targets.BPC_CONFLUENCE = true
  child.emit('message', 'saved')
  assert.deepEqual(sent, ['edit-confluence', 'cancel-edit', 'edit-confluence'])
  assert.equal((await edits())[1].label, 'Изменить')
  assert.match((await provider.status()).message, /сохранён.*двух подтверждений/)
})

test('connection checks use fixed identity endpoints and return no identity data to the app', async t => {
  const token = 'session-fixture'
  const calls = []
  let reply
  const service = createBrokerService({
    secrets: { BPC_JIRA: 'jira-fixture', BPC_CONFLUENCE: 'sandbox-fixture' }, token,
    fetcher: async (url, opts) => {
      calls.push([url, opts.method, opts.headers.Authorization, opts.redirect])
      return reply()
    },
  })
  const { port } = await service.listen()
  t.after(() => service.close())
  const broker = createBrokerClient({ readFile: async () => JSON.stringify({ port, token }) })
  const providers = keyProviders()
  providers.register(desktopProvider({ broker, hasVault: () => true }))
  const run = action => providers.run('bpc', action)
  const state = async i => (await providers.list())[0].resources[i].state
  assert.equal(await run('check-other'), false)
  await assert.rejects(broker.request('BPC_JIRA', { url: 'https://jira.example.invalid/rest/api/2/myself' }), { code: 'invalid-request' })
  assert.equal(calls.length, 0)
  reply = () => Response.json({ key: 'private-user', emailAddress: 'private-email' })
  assert.ok(await run('check-jira'))
  assert.match(await state(0), /Вход подтверждён/)
  assert.equal(await state(1), 'Ключ есть')
  reply = () => Response.json({ type: 'known', username: 'private-username' })
  assert.ok(await run('check-confluence'))
  assert.match(await state(1), /Вход подтверждён/)
  assert.doesNotMatch(JSON.stringify(await providers.list()), /private|fixture/)
  assert.deepEqual(calls, [
    ['https://jira.example.invalid/rest/api/2/myself', 'GET', 'Bearer jira-fixture', 'error'],
    ['https://confluence.example.invalid/rest/api/user/current', 'GET', 'Bearer sandbox-fixture', 'error'],
  ])
  const raw = await fetch('http://127.0.0.1:' + port + '/check/BPC_CONFLUENCE',
    { method: 'POST', headers: { Authorization: 'Bearer ' + token } })
  assert.deepEqual(await raw.json(), { status: 200, authenticated: true })
  for (const status of [401, 403, 429, 503]) {
    reply = () => new Response('private-error', { status })
    assert.ok(await run('check-jira'))
    assert.match(await state(0), new RegExp('HTTP ' + status))
    assert.doesNotMatch(await state(0), /private/)
  }
  for (const body of ['<html>SSO</html>', '{"type":"anonymous"}', '{}', 'null']) {
    reply = () => new Response(body)
    assert.ok(await run('check-confluence'))
    assert.match(await state(1), /не подтвердил/)
  }
  reply = () => { throw new Error('private-error') }
  assert.ok(await run('check-confluence'))
  assert.match(await state(1), /Сетевая ошибка/)
})

test('checks require a saved key and clear the previous result on edit and lock', async () => {
  const providers = keyProviders()
  let ready = false
  const child = Object.assign(new EventEmitter(), { connected: true, send() {} })
  const broker = {
    status: async () => ready ? { state: 'ready', targets: { BPC_JIRA: true } } : { state: 'not-running' },
    check: async () => ({ status: 200, authenticated: true }),
    lock: async () => { ready = false },
  }
  const provider = desktopProvider({ broker, hasVault: () => true, start: () => child })
  providers.register(provider)
  const run = action => providers.run('bpc', action)
  const state = async () => (await provider.status()).states.BPC_JIRA
  assert.equal(await run('check-jira'), false)
  assert.ok(await run('serve'))
  ready = true
  child.emit('message', 'ready')
  assert.equal(await run('check-confluence'), false)
  assert.ok(await run('check-jira'))
  assert.match(await state(), /Вход подтверждён/)
  assert.ok(await run('edit-jira'))
  child.emit('message', 'saved')
  assert.equal(await state(), 'Ключ есть')
  assert.ok(await run('check-jira'))
  assert.ok(await run('lock'))
  assert.equal(await state(), 'Заблокировано')
  ready = true
  assert.equal(await state(), 'Ключ есть')
})

test('targeted edit protects other keys and never publishes an uncommitted value', async () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), 'bpc-edit-'))
  const file = join(temp.path, 'vault'), password = 'mock-password-for-test'
  const live = { BPC_JIRA: 'fixture' }
  const original = encryptVaultDocument(live, password)
  writeFileSync(file, original)
  const input = { password, BPC_JIRA: 'ignored', BPC_CONFLUENCE: 'wiki' }
  const edit = changes => editEntry('edit-confluence', { file, live, save: writeFileSync,
    prompt: async () => input, canSave: () => true, ...changes })
  assert.equal(await edit({ prompt: async () => null }), 'cancelled')
  assert.equal(await edit({ prompt: async () => ({ ...input, password: 'wrong' }) }), 'password')
  assert.equal(await edit({ canSave: () => false }), 'busy')
  await assert.rejects(edit({ save() { throw new Error('disk full') } }), /disk full/)
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.deepEqual(live, { BPC_JIRA: 'fixture' })
  assert.equal(await edit({ prompt: async () => { writeFileSync(file, original + ' '); return input } }), 'busy')
  assert.equal(readFileSync(file, 'utf8'), original + ' ')
  assert.deepEqual(live, { BPC_JIRA: 'fixture' })
  await edit()
  assert.deepEqual(live, { BPC_JIRA: 'fixture', BPC_CONFLUENCE: 'wiki' })
  assert.deepEqual(decryptVaultDocument(readFileSync(file, 'utf8'), password), live)
})

test('the UI switches modes on the same unlocked worker and waits for acknowledgement', async () => {
  const providers = keyProviders(), sent = []
  const child = Object.assign(new EventEmitter(), { connected: true, send: msg => sent.push(msg) })
  let current = { state: 'not-running' }
  const provider = desktopProvider({ broker: { status: async () => current }, hasVault: () => true,
    start(mode) { assert.equal(mode, 'serve'); return child } })
  providers.register(provider)
  const run = key => providers.run('bpc', key)
  assert.ok(await run('serve'))
  current = { state: 'ready', targets: { BPC_JIRA: true }, writeEnabled: false }
  child.emit('message', 'ready')
  assert.equal(await run('disable-write'), false)
  assert.ok(await run('enable-write'))
  assert.deepEqual((await provider.status()).allowed, [])
  child.emit('message', 'busy')
  assert.match((await provider.status()).message, /Повторите/)
  assert.ok(await run('enable-write'))
  current.writeEnabled = true
  child.emit('message', 'switched')
  assert.match((await provider.status()).message, /двух подтверждений/)
  assert.ok(await run('disable-write'))
  current.writeEnabled = false
  child.emit('message', 'switched')
  assert.match((await provider.status()).message, /только для чтения/)
  assert.deepEqual(sent, ['enable-write', 'enable-write', 'disable-write'])
})
