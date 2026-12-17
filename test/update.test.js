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

test('running tasks block install without stopping the server', async () => {
  const { handle, calls } = endpoint({ blocked: async () => 'Task in progress' })
  assert.equal((await (await handle(request('check'))).json()).automatic, true)
  assert.equal((await handle(request('install', target))).status, 409)
  assert.deepEqual(calls, [])
})

test('one click installs once, tolerates a dropped acknowledgement and verifies the restarted revision', async () => {
  for (const mismatch of [false, true]) {
    const slots = new Map(), alerts = []
    let factory, reads = 0, installs = 0, reloads = 0
    const window = {
      __ModuleLoader__: { load: module => { factory = module.factory } },
      alert: message => alerts.push(message),
      location: { reload: () => { reloads++ } },
    }
    const fetch = async (path, options) => {
      if (!options.body) {
        reads++
        if (reads === 2) throw TypeError('server offline')
        return Response.json(reads === 1 ? { bootId: 'original', revision: old } :
          { bootId: 'next', revision: mismatch ? old : target, updateError: mismatch ? 'setup' : null })
      }
      const body = JSON.parse(options.body)
      if (body.action === 'check') return Response.json({ automatic: true, available: true, target })
      assert.equal(body.target, target)
      installs++
      if (!mismatch) throw TypeError('lost response')
      return Response.json({ accepted: true })
    }
    runInNewContext(readFileSync(new URL('../plugins/lifecycle/shutdown-button/client.js', import.meta.url), 'utf8'),
      { window, fetch, AbortSignal, setTimeout: fn => queueMicrotask(fn) })
    const plugin = factory(() => ({
      createElement: (type, props, ...children) => typeof type === 'function' ? type(props) : { type, props, children },
      useEffect() {}, useSyncExternalStore: (_, snapshot) => snapshot(),
    }))
    plugin.apply({ effect() {}, slots: {
      inject: (_, setup) => setup(), register: ({ id }, render) => slots.set(id, render),
    } })
    const render = slots.get('agents3-lifecycle-buttons')
    render().children[0].props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(installs, 1)
    assert.equal(reloads, mismatch ? 0 : 1)
    if (mismatch) assert.match(alerts[0], /bbbbbbb.*aaaaaaa/)
    else assert.deepEqual(alerts, [])
  }
})

test('retry a transient launch failure once but do not mask a broken build', async () => {
  const { verifyCandidate } = await import('../scripts/verify-candidate.mjs')
  const noDelay = async () => {}
  let count = 0
  await verifyCandidate(async () => { if (!count++) throw Error('Startup check failed at disposable web login') }, noDelay)
  assert.equal(count, 2)
  count = 0
  await assert.rejects(verifyCandidate(async () => { count++; throw Error('Missing plugin') }, noDelay), /Missing plugin/)
  assert.equal(count, 1)
  count = 0
  await assert.rejects(verifyCandidate(async () => { count++; throw Error('Missing startup check result.') }, noDelay), /Missing startup/)
  assert.equal(count, 2)
})
