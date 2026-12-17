import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { inspectUpdate, updateEndpoint } from '../plugins/lifecycle/update.js'

const origin = 'http://127.0.0.1:3108'
const target = 'a'.repeat(40)
const old = 'b'.repeat(40)
const repo = 'https://github.com/andreipivavarchykcreator/bpc-agents.git'

test('Both navigation surfaces expose the button and cancel never sends install', async () => {
  const slots = new Map(), calls = []
  let factory
  const window = {
    __ModuleLoader__: { load: module => { factory = module.factory } },
    confirm: () => false,
  }
  const fetch = async (path, options) => {
    calls.push(options.body ? JSON.parse(options.body).action : path)
    return Response.json(options.body ? { available: true, target } : { bootId: 'original' })
  }
  runInNewContext(readFileSync(new URL('../plugins/lifecycle/shutdown-button/client.js', import.meta.url), 'utf8'),
    { window, fetch, AbortSignal })
  const plugin = factory(() => ({
    createElement: (type, props, ...children) => typeof type === 'function' ? type(props) : { type, props, children },
    useEffect() {}, useSyncExternalStore: (_, snapshot) => snapshot(),
  }))
  plugin.apply({ effect() {}, slots: {
    inject: (_, setup) => setup(), register: ({ id }, render) => slots.set(id, render),
  } })
  for (const id of ['agents3-lifecycle-buttons', 'agents3-lifecycle']) {
    const render = slots.get(id)
    const button = render().children.find(node => node.props['aria-label'] === 'Обновить BPC')
    assert.ok(button)
    button.props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(render().children[0].props.disabled, false)
  }
  assert.deepEqual(calls, ['api/agents3/lifecycle', 'check', 'api/agents3/lifecycle', 'check'])
})
const request = (action, hash, extra = {}) => new Request(origin + '/api/agents3/update', {
  method: 'POST', headers: { origin, 'X-BPC-Update': '1', 'Content-Type': 'application/json', ...extra },
  body: JSON.stringify({ action, target: hash }),
})
const fakeGit = (values = {}) => async (exe, args, options) => {
  assert.equal(exe, 'git.exe')
  assert.equal(options.windowsHide, true)
  const command = args.slice(2).join(' ')
  const stdout = {
    'remote get-url origin': repo, 'branch --show-current': 'main', 'status --porcelain': '',
    'rev-parse HEAD': old, 'ls-remote --exit-code origin refs/heads/main': target + '\trefs/heads/main',
    ...values,
  }[command]
  assert.equal(typeof stdout, 'string', command)
  return { stdout }
}

test('Offer a verified main revision, including a retry after a failed setup', async () => {
  const clean = fakeGit({ 'rev-parse HEAD': target })
  assert.equal((await inspectUpdate('.', old, fakeGit())).available, true)
  assert.equal((await inspectUpdate('.', target, clean)).available, false)
  assert.equal((await inspectUpdate('.', old, clean)).available, true)
  for (const change of [{ 'remote get-url origin': 'other' }, { 'branch --show-current': 'local' },
    { 'status --porcelain': ' M README.md' }]) {
    assert.ok((await inspectUpdate('.', old, fakeGit(change))).error)
  }
})
function endpoint(overrides = {}) {
  const calls = []
  const handle = updateEndpoint({
    origin: () => origin, supported: () => true, busy: () => false,
    inspect: async () => ({ available: true, target }), schedule: hash => calls.push(hash),
    ...overrides,
  })
  return { handle, calls }
}
test('Only a confirmed revision from the current check can schedule a single update', async () => {
  const { handle, calls } = endpoint()
  assert.equal((await handle(request('install', target))).status, 409)
  assert.equal((await handle(request('check'))).status, 200)
  assert.equal((await handle(request('install', old))).status, 409)
  assert.equal((await handle(request('install', target))).status, 202)
  assert.equal((await handle(request('install', target))).status, 409)
  assert.deepEqual(calls, [target])
})
test('Unsupported hosts, cross-origin requests, network errors and no changes leave the app running', async () => {
  for (const [options, headers, expected] of [
    [{ supported: () => false }, {}, 503],
    [{ busy: () => true }, {}, 409],
    [{}, { origin: 'https://example.invalid' }, 403],
    [{}, { 'X-BPC-Update': '' }, 403],
    [{ inspect: async () => { throw Error('offline') } }, {}, 502],
    [{ inspect: async () => ({ available: false, target }) }, {}, 200],
  ]) {
    const { handle, calls } = endpoint(options)
    assert.equal((await handle(request('check', null, headers))).status, expected)
    assert.notEqual((await handle(request('install', target))).status, 202)
    assert.deepEqual(calls, [])
  }
})
