import assert from 'node:assert/strict'
import test from 'node:test'
import { enableCatalogModels, providerModelCatalog } from '../plugins/models/model-catalog.js'

test('OpenCode Go lists workspace chat models supported by DSH and adds them with their installed defaults', async ({ mock }) => {
  const provider = 'opencode-go'
  const model = 'deepseek-v4.1-flash'
  const signal = new AbortController().signal
  const profile = { apiKeyEnv: 'OPENCODE_API_KEY', models: [] }
  const catalog = () => providerModelCatalog(ctx, provider, signal)
  let key
  const fetch = mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://opencode.ai/inference/go/v1/models')
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    assert.equal(options.redirect, 'error')
    return Response.json({ data: [
      {
        id: model, name: 'DeepSeek Flash', type: 'chat', capabilities: { tools: { supported: true } },
        go: { monthly_usage: { go: 100, 'go-plus': 200, 'go-teams': 105 } },
      },
      { id: 'new-model', type: 'chat' },
      { id: 'embedding-model', type: 'embedding' },
    ] })
  })
  const ctx = {
    credentials: { resolve: async ref => {
      assert.equal(ref, profile.apiKeyEnv)
      return key ? { value: key } : undefined
    } },
    llm: { discoverModels: async (namespace, request) => {
      assert.equal(namespace, 'llm-pi-ai')
      assert.deepEqual(request, { provider })
      return [{ id: model, contextWindow: 1000000 }, { id: 'embedding-model' }]
    } },
    settings: {
      describe: () => [{ ns: 'llm-pi-ai', revision: 1, value: { providers: { [provider]: profile } } }],
      mutate: async (namespace, operations, revision) => {
        assert.equal(namespace, 'llm-pi-ai')
        assert.equal(revision, 1)
        assert.deepEqual(operations, [{ op: 'set', path: ['providers', provider, 'models'], value: [{ id: model }] }])
        profile.models = operations[0].value
      },
    },
  }
  assert.equal((await catalog()).discovery, 'needs-key')
  assert.equal(fetch.mock.callCount(), 0)
  key = 'fixture-key'
  const listed = await catalog()
  assert.equal(listed.discovery, 'authenticated-list')
  assert.deepEqual(listed.models.map(row => [row.model, row.enabled]), [[model, false]])
  assert.deepEqual(listed.models[0].monthlyAllowance, { go: 100, 'go-plus': 200, 'go-teams': 105 })
  await assert.rejects(enableCatalogModels(ctx, { provider, model: 'new-model' }, signal), /больше не доступна/)
  const added = await enableCatalogModels(ctx, { provider, model }, signal)
  assert.deepEqual(added.models.map(row => [row.model, row.enabled]), [[model, true]])
  assert.deepEqual(added.configuredModels[0].monthlyAllowance, { go: 100, 'go-plus': 200, 'go-teams': 105 })
})

test('DeepSeek model selection adds official catalog entries without changing connection settings', async ({ mock }) => {
  const provider = 'deepseek-official'
  const signal = new AbortController().signal
  const profile = { apiKeyEnv: 'DEEPSEEK_API_KEY', models: [{ id: 'deepseek-flash' }] }
  mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.deepseek.com/models')
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    return Response.json({ data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }] })
  })
  const ctx = {
    get: () => ({ get: () => undefined }),
    credentials: { resolve: async () => ({ value: 'fixture-key' }) },
    settings: {
      describe: () => [{ ns: 'llm-deepseek', revision: 1, value: profile }],
      mutate: async (namespace, operations, revision) => {
        assert.equal(namespace, 'llm-deepseek')
        assert.equal(revision, 1)
        assert.deepEqual(operations, [{ op: 'set', path: ['models'], value: [
          { id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' },
        ] }])
      },
    },
  }
  const listed = await providerModelCatalog(ctx, provider, signal)
  assert.deepEqual(listed.configuredModels.map(model => model.id), ['deepseek-flash'])
  const updated = await enableCatalogModels(ctx, { provider, models: ['deepseek-v4-pro'] }, signal)
  assert.deepEqual(updated.configuredModels.map(model => model.id), ['deepseek-flash', 'deepseek-v4-pro'])
})

test('BPC shows DeepSeek only and will not query other catalogs or providers', async () => {
  const { registerProviderSettings } = await import('../plugins/models/provider-settings.js')
  const endpoints = new Map(), queried = []
  const ctx = {
    connection: { fetch: { register: route => endpoints.set(route.path, route.fetch) } },
    llm: {
      listProviders: () => ['deepseek-official', 'deepseek-account', 'routerai', 'qwencloud', 'moonshotai', 'opencode-go'].map(id => ({ id })),
      listModels: async id => { queried.push(id); return [{ id: 'test', description: 'fixture' }] },
    },
  }
  registerProviderSettings(ctx)
  const call = (path, body) => endpoints.get('/api/agents3/' + path.split('?')[0])(new Request('http://localhost/' + path, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }))
  for (const path of ['model-catalog', 'model-catalog?full']) {
    const response = await call(path)
    assert.deepEqual((await response.json()).map(row => row.id), ['deepseek-official', 'deepseek-account'])
  }
  assert.deepEqual(queried, ['deepseek-official','deepseek-account','deepseek-official','deepseek-account'])
  assert.equal((await call('model-catalog?provider=routerai')).status, 422)
  assert.equal((await call('model-catalog', { provider: 'moonshotai', model: 'x' })).status, 422)
  assert.equal((await call('provider-check', { provider: 'opencode-go', probe: true })).status, 422)
})
