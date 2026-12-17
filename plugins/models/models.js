import { createModelUsageReader } from './model-usage.js'
import { normalizeDefaultModel, registerProviderSettings } from './provider-settings.js'
import { deepseekOrigin, isOfficialDeepSeek } from './provider-account.js'

export const name = 'agents3-models'
export const inject = ['connection', 'sessionQuery']
const noStore = { 'Cache-Control': 'no-store' }

export async function readDeepSeekBalance(ctx, signal, fetcher = fetch) {
  const config = ctx.get('settings')?.describe({ redactSecrets: true })
    .find(namespace => namespace.ns === 'llm-deepseek')?.value
  if (!config) return { status: 'unavailable' }
  // With a relay configured, the stored key may belong to the relay rather
  // than DeepSeek. It must stay with its configured origin.
  if (!isOfficialDeepSeek(ctx, config)) return { status: 'unsupported' }
  const credential = await ctx.get('credentials')?.resolve(config.apiKeyEnv ?? 'DEEPSEEK_API_KEY')
  if (!credential?.value) return { status: 'no-key' }

  const result = await fetcher(`${deepseekOrigin}/user/balance`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${credential.value}` },
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  })
  if (!result.ok) return { status: 'unavailable' }
  const data = await result.json()
  const balances = Array.isArray(data?.balance_infos) ? data.balance_infos
    .filter(row => /^[A-Z]{3}$/.test(row?.currency) && /^-?\d+(\.\d+)?$/.test(row?.total_balance))
    .map(row => ({ currency: row.currency, total: row.total_balance })) : []
  return balances.length ? { status: 'ready', balances } : { status: 'unavailable' }
}

export function apply(ctx) {
  ctx.provide('agents3Models', {
    defaultModel: () => normalizeDefaultModel(ctx.get('agentDefaultModel')?.currentSelection?.()),
  })
  ctx.inject(['connection', 'llm', 'settings', 'credentials'], scope => {
    scope.effect(() => registerProviderSettings(scope, readDeepSeekBalance))
  })

  const readUsage = createModelUsageReader(ctx.sessionQuery, ctx.logger)
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/model-usage',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      try {
        return Response.json(await readUsage(), { headers: noStore })
      } catch (error) {
        ctx.logger.warn('Model usage could not be loaded: %s', error?.code ?? 'read-failed')
        return Response.json({ error: 'usage-unavailable' }, { status: 503, headers: noStore })
      }
    },
  }))

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/deepseek-balance',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        return Response.json(await readDeepSeekBalance(ctx, request.signal), { headers: noStore })
      } catch {
        return Response.json({ status: 'unavailable' }, { headers: noStore })
      }
    },
  }))
}
