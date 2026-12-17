import assert from 'node:assert/strict'
import { test } from 'node:test'
import { collectSessionUsage, createModelUsageReader, summarizeModelUsage } from '../plugins/models/model-usage.js'
import { readDeepSeekBalance } from '../plugins/models/models.js'
import { readProviderAccount } from '../plugins/models/provider-account.js'

const direct = { provider: 'deepseek-official', model: 'deepseek-flash' }
const router = { provider: 'routerai', model: 'anthropic/claude-sonnet' }
const now = new Date(2026, 10, 20, 10)
const prior = new Date(2026, 9, 20, 10)
const usage = { inputTokens: 50, outputTokens: 25, cacheReadTokens: 25, cacheWriteTokens: 0, reasoningTokens: 10, totalTokens: 100 }
const settlement = (source, tokens = usage) => ({ message: { source }, usage: tokens })
const stream = tokens => [{ type: 'chunk', chunk: { type: 'usage', usage: tokens } }]
const numbered = records => records.map(([type, data, time = now], seq) => ({ type, data, seq, time: Number(time) }))

test('counts fork-owned and retried attempts once, and includes compaction', () => {
  const inherited = numbered([
    ['request/header', { header: { config: direct } }],
    ['assistant/message', settlement(direct)],
    ['step/end', {}],
    ['assistant/attempt', { stream: stream(usage) }],
    ['llm/retry-started', {}],
    ['assistant/attempt', { stream: stream(usage) }],
    ['assistant/message', { ...settlement(direct), stream: stream({ ...usage, totalTokens: 200 }) }],
    ['step/end', {}],
    ['compaction/summary', { ...direct, usage }],
  ])
  const initial = collectSessionUsage({ events: inherited.slice(0, 3), inheritedEventCount: 0 })
  const child = collectSessionUsage({ events: inherited, inheritedEventCount: 3 })
  const { models: [row], activity, omittedCalls } = summarizeModelUsage([initial, child], now)
  assert.equal(row.all.calls, 4)
  assert.equal(row.today.totalTokens, 400)
  assert.equal(row.today.reasoningTokens, 40)
  assert.equal(omittedCalls, 0)
  assert.deepEqual(activity.days, [{ day: 20261120, ...direct, tokens: 300 }])
  assert.ok(Math.abs(row.all.estimatedUsd - 0.0001806) < 1e-10)
})

test('keeps providers and time periods separate and leaves unknown amounts unknown', () => {
  const events = numbered([
    ['assistant/message', settlement(direct), prior],
    ['step/end', {}, prior],
    ['assistant/message', settlement(router, { inputTokens: 100, outputTokens: 10 })],
    ['step/end', {}],
    ['assistant/attempt', {}],
    ['step/end', {}],
  ])
  const summary = summarizeModelUsage([collectSessionUsage({ events, inheritedEventCount: 0 })], now)
  const first = summary.models.find(row => row.provider === direct.provider)
  const other = summary.models.find(row => row.provider === router.provider)
  assert.equal(first.all.calls, 1)
  assert.equal(first.recent.calls, 0)
  assert.equal(other.today.inputTokens, 100)
  assert.equal(other.today.estimatedUsd, null)
  assert.equal(other.today.totalTokens, null)
  assert.deepEqual(summary.activity, {
    today: 20261120, cutoff: 20261022,
    days: [{ day: 20261020, ...direct, tokens: 75 }, { day: 20261120, ...router, tokens: 110 }],
  })
  assert.equal(summary.omittedCalls, 1)
})

test('shares concurrent reads, releases observations and replays changed cuts', async () => {
  let reads = 0
  let replays = 0
  let disposed = 0
  let cursor = 0
  const query = {
    async listSessions() {
      reads++
      return [{ header: { id: 'fixture' } }]
    },
    async observeSession() {
      return {
        cursor,
        inheritedEventCount: 0,
        get events() { replays++; return [] },
        [Symbol.dispose]() { disposed++ },
      }
    },
  }
  const read = createModelUsageReader(query, { debug() {} })
  await Promise.all([read(), read()])
  await read()
  cursor++
  await read()
  assert.deepEqual({ reads, replays, disposed }, { reads: 3, replays: 2, disposed: 3 })
})

test('balance requests use only the official origin and return only balance fields', async () => {
  const settings = { apiKeyEnv: 'DIRECT_DEEPSEEK_KEY' }
  const ctx = {
    get(name) {
      if (name === 'settings') return { describe: () => [{ ns: 'llm-deepseek', value: settings }] }
      if (name === 'credentials') return { async resolve(ref) {
        assert.equal(ref, 'DIRECT_DEEPSEEK_KEY')
        return { value: 'fixture-key' }
      } }
      if (name === 'launchEnvironment') return { get: () => undefined }
    },
  }
  const signal = new AbortController().signal
  const fetcher = async (url, options) => {
    assert.equal(url, 'https://api.deepseek.com/user/balance')
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    assert.equal(options.redirect, 'error')
    return Response.json({ balance_infos: [
      { currency: 'USD', total_balance: '9.80', private: 'not exposed' },
      { currency: 'invalid', total_balance: '0' },
    ] })
  }
  assert.deepEqual(await readDeepSeekBalance(ctx, signal, fetcher), {
    status: 'ready', balances: [{ currency: 'USD', total: '9.80' }],
  })

  settings.baseURL = 'https://relay.example/anthropic'
  assert.deepEqual(await readDeepSeekBalance(ctx, signal, () => assert.fail('relay key sent')), { status: 'unsupported' })
})

test('provider accounts handle balances in native currencies and keep subscription resets separate', async () => {
  const providers = { moonshotai: {}, routerai: {}, 'opencode-go': {} }
  const ctx = {
    settings: { describe: () => [{ ns: 'llm-pi-ai', value: { providers } }] },
    credentials: { resolve: async ref => ({ value: ref }) },
  }
  const fixtures = new Map([
    ['https://api.moonshot.ai/v1/users/me/balance', ['MOONSHOT_API_KEY', { code: 0, status: true, data: { available_balance: 9.5 } }]],
    ['https://routerai.ru/api/v1/credits', ['ROUTERAI_API_KEY', { data: { credits: '123.45', total_usage: 15 } }]],
    ['https://opencode.ai/inference/go/v1/usage', ['OPENCODE_API_KEY', { usage: {
      rolling: { status: 'ok', percent: 10, resetsAt: '2026-11-29T16:00:00Z' },
      weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-12-01T00:00:00Z' },
      monthly: { status: 'ok', percent: 25, resetsAt: '2026-12-24T00:00:00Z' },
    } }]],
  ])
  const read = provider => readProviderAccount(ctx, provider, new AbortController().signal, readDeepSeekBalance, async (url, options) => {
    const [key, payload] = fixtures.get(url)
    assert.equal(options.headers.Authorization, `Bearer ${key}`)
    assert.equal(options.redirect, 'error')
    return Response.json(payload)
  })
  assert.deepEqual(await read('moonshotai'), { status: 'ready', balances: [{ currency: 'USD', total: '9.5' }] })
  assert.deepEqual(await read('routerai'), {
    status: 'ready', balances: [{ currency: 'RUB', total: '123.45' }], spend: { currency: 'RUB', total: '15' },
  })
  assert.deepEqual(await read('opencode-go'), {
    status: 'ready',
    limits: {
      rolling: { percent: 10, status: 'ok', resetsAt: '2026-11-29T16:00:00Z' },
      weekly: { percent: 100, status: 'rate-limited', resetsAt: '2026-12-01T00:00:00Z' },
      monthly: { percent: 25, status: 'ok', resetsAt: '2026-12-24T00:00:00Z' },
    },
  })
  providers.routerai.baseURL = 'https://relay.example/v1'
  assert.deepEqual(await read('routerai'), { status: 'unsupported' })
})
test('Qwen billing uses separate credentials and preserves balance when the bill request fails', async () => {
  const entries = {
    ALIBABA_CLOUD_ACCESS_KEY_ID: 'billing-id',
    ALIBABA_CLOUD_ACCESS_KEY_SECRET: 'billing-secret',
    QWEN_BILLING_PRODUCT_CODE: 'qwen-test',
  }
  const ctx = {
    get: () => ({ get: name => ({ value: entries[name] ?? '' }) }),
    credentials: { resolve: async () => null },
  }
  const signal = new AbortController().signal
  const read = bill => readProviderAccount(ctx, 'qwencloud', signal, readDeepSeekBalance, async (url, options) => {
    const target = new URL(url)
    assert.equal(target.origin, 'https://business.ap-southeast-1.aliyuncs.com')
    assert.equal(target.searchParams.get('AccessKeyId'), 'billing-id')
    assert.ok(target.searchParams.get('Signature'))
    assert.ok(!url.includes('billing-secret'))
    assert.equal(options.redirect, 'error')
    if (target.searchParams.get('Action') === 'QueryAccountBalance') {
      return Response.json({ Success: true, Data: { Currency: 'USD', AvailableAmount: '25.30' } })
    }
    assert.equal(target.searchParams.get('Action'), 'QueryBillOverview')
    return bill
  })
  const result = await read(Response.json({ Success: true, Data: { Items: { Item: [
    { ProductCode: 'other', Currency: 'USD', PretaxAmount: 50 },
    { ProductCode: 'qwen-test', Currency: 'USD', PretaxAmount: 2 },
    { ProductCode: 'qwen-test', Currency: 'USD', PretaxAmount: 3 },
  ] } } }))
  assert.deepEqual(result.balances, [{ currency: 'USD', total: '25.30' }])
  assert.deepEqual(result.monthlySpend, [{ currency: 'USD', total: '5' }])
  const partial = await read(new Response(null, { status: 403 }))
  assert.deepEqual(partial.balances, result.balances)
  assert.equal(partial.spendStatus, 'unavailable')
})
