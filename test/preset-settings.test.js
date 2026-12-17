import assert from 'node:assert/strict'
import test from 'node:test'
import { registerPresetSettings } from '../plugins/presets/preset-settings.js'

const url = 'http://127.0.0.1/api/agents3/preset-settings?id=fixture'
const expression = { __jsExpr: 'fixtureValue' }

function fixture() {
  let entry = {
    options: {
      name: '@deepseek-ai/dsh-agent-preset',
      config: {
        id: 'fixture',
        name: 'Fixture',
        plugins: [
          { id: 'persona', name: 'fixture:persona', config: { prefix: expression } },
          { id: 'group', name: 'cordis:group', group: true, config: [
            { id: 'other', name: 'fixture:persona', config: {} },
          ] },
        ],
      },
    },
    fiber: {},
  }
  const route = registerPresetSettings({
    connection: { fetch: { register: route => route } },
    get: () => undefined,
    configEditor: {
      entries: () => [entry],
      edit: async (target, update) => {
        assert.equal(target, entry)
        const next = update(structuredClone(entry.options.config))
        entry = { ...entry, options: { ...entry.options, config: next } }
      },
    },
  })
  return {
    get: async () => (await route.fetch(new Request(url))).json(),
    save: ({ config, revision }) => route.fetch(new Request(url, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config, revision }),
    })),
  }
}

test('saves a preset and returns the new config and revision after the entry is replaced', async () => {
  const api = fixture()
  const draft = await api.get()
  draft.config.name = 'Updated'
  draft.config.plugins.reverse()
  const response = await api.save(draft)
  assert.equal(response.status, 200)
  const saved = await response.json()
  assert.deepEqual(saved.config, draft.config)
  assert.notEqual(saved.revision, draft.revision)
  assert.deepEqual(await api.get(), saved)
})

test('rejects a stale revision without overwriting the saved preset', async () => {
  const api = fixture()
  const first = await api.get()
  const second = await api.get()
  first.config.name = 'First writer'
  second.config.name = 'Second writer'
  assert.equal((await api.save(first)).status, 200)
  assert.equal((await api.save(second)).status, 409)
  assert.equal((await api.get()).config.name, 'First writer')
})

test('rejects expressions copied across fields or plugins, and new expressions', async () => {
  const api = fixture()
  const original = await api.get()
  for (const change of [
    config => { config.plugins[0].config.suffix = config.plugins[0].config.prefix },
    config => { config.plugins[1].config[0].config.prefix = config.plugins[0].config.prefix },
    config => { config.plugins[0].config.prefix.__jsExpr = 'anotherFixtureValue' },
  ]) {
    const draft = structuredClone(original)
    change(draft.config)
    const response = await api.save(draft)
    assert.equal(response.status, 422)
    assert.match((await response.json()).error, /original fields/)
  }
  assert.deepEqual(await api.get(), original)
})

test('rejects unlisted modules, duplicate row IDs and prohibited configuration keys', async () => {
  const api = fixture()
  const original = await api.get()
  for (const change of [
    config => { config.plugins[0].name = 'fixture:unknown' },
    config => { config.plugins[1].id = config.plugins[0].id },
    config => { config.plugins[0].config.extra = { constructor: 'reserved' } },
  ]) {
    const draft = structuredClone(original)
    change(draft.config)
    assert.equal((await api.save(draft)).status, 422)
  }
  assert.deepEqual(await api.get(), original)
})
