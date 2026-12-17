import { isDeepSeekProvider, activeModels, fullModelCatalog, enableCatalogModels, providerModelCatalog } from './model-catalog.js'
import { readProviderAccount, deepSeekSettings } from './provider-account.js'
import { modelLinkState, summarizeAllowedModels, summarizeDelegation } from './route-links.js'
import { classifyProbeError, classifyProbeStatus, probeRequest } from './provider-check.js'

const headers = { 'Cache-Control': 'no-store' }
const response = (body, status = 200) => Response.json(body, { status, headers })

/**
 * Модель, которую Harness применит к новому чату.
 * Нормализует выбор сервиса `agentDefaultModel`; настройки не перезаписываются.
 * @param {{provider?: unknown, model?: unknown, reasoningEffort?: unknown}|undefined|null} value - текущий выбор по умолчанию.
 * @returns {{provider: string, model: string, reasoningEffort?: string}|null}
 */
export function normalizeDefaultModel(value) {
  if (!value || typeof value !== 'object') return null
  if (typeof value.provider !== 'string' || !value.provider) return null
  if (typeof value.model !== 'string' || !value.model) return null
  return {
    provider: value.provider,
    model: value.model,
    ...(typeof value.reasoningEffort === 'string' && value.reasoningEffort ? { reasoningEffort: value.reasoningEffort } : {}),
  }
}

async function jsonBody(request) {  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Error('Ожидался JSON.')
  const body = await request.text()
  if (Buffer.byteLength(body) > 160000) throw new Error('Запрос слишком большой.')
  let data
  try { data = JSON.parse(body) } catch { throw new Error('Неверный формат запроса.') }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Неверный формат запроса.')
  return data
}

/**
 * Конфигурация инструмента субагентов у пресета BPC: какие пресеты ему
 * разрешены и какой выбран по умолчанию.
 * @param {any} ctx - контекст плагина с необязательным configEditor.
 * @returns {{allowedAgentPresets?: string[], agentPreset?: string}|null}
 */
export function presetToolConfig(ctx) {
  const entries = ctx.get('configEditor')?.entries?.() ?? []
  for (const entry of entries) {
    const config = entry?.options?.config
    if (entry?.options?.name !== '@deepseek-ai/dsh-agent-preset' || config?.id !== 'bpc') continue
    const row = Array.isArray(config.plugins)
      ? config.plugins.find(plugin => plugin?.name === '@deepseek-ai/dsh-tool-subagent')
      : undefined
    return row?.config ?? null
  }
  return null
}

export function registerProviderSettings(ctx, readDeepSeekBalance) {
  const route = (path, methods, handler) => ctx.connection.fetch.register({
    path: `/api/agents3/${path}`, methods, requestBody: 'buffered',
    async fetch(request) {
      try {
        const query = new URL(request.url).searchParams
        const body = request.method === 'GET' ? null : await jsonBody(request)
        return response(await handler(request, query, body))
      } catch (error) {
        return response({ error: error.message }, 422)
      }
    },
  })
  const disposers = [
    route('default-model', ['GET'], async () => {
      const current = ctx.get('agentDefaultModel')?.currentSelection?.()
      return isDeepSeekProvider(current?.provider) ? normalizeDefaultModel(current) : null
    }),
    route('routes-info', ['GET'], async request => {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6_000)])
      const groups = (await activeModels(ctx)).filter(group => group.models.length > 0)
      const providers = await Promise.all(groups.map(async group => {
        if (group.id !== 'deepseek-official') return { id: group.id, status: 'not-configured', models: [] }
        try {
          const catalog = await providerModelCatalog(ctx, group.id, signal)
          return {
            id: group.id,
            status: catalog.discovery ?? 'unknown',
            models: (catalog.models ?? []).map(model => model.model),
          }
        } catch {
          return { id: group.id, status: 'unavailable', models: [] }
        }
      }))
      const byId = new Map(providers.map(provider => [provider.id, provider]))
      const links = groups.flatMap(group => {
        const provider = byId.get(group.id)
        return group.models.map(model => ({
          provider: group.id,
          model: model.model,
          ...modelLinkState(provider?.status ?? 'unknown', provider?.models ?? [], model.model),
        }))
      })
      let selection
      try {
        const routes = ctx.get('subagentModelSelection')?.allowedRoutes()
        selection = routes === undefined ? undefined : { enabled: true, allowedModels: routes.filter(row => isDeepSeekProvider(row.provider)) }
      } catch {
        selection = undefined
      }
      const presetTool = presetToolConfig(ctx)
      const allowedLinks = summarizeAllowedModels(selection?.allowedModels, new Map(providers.map(provider => [
        provider.id,
        { status: provider.status, models: provider.models, configured: true },
      ])))
      return {
        checkedAt: Date.now(),
        providers: providers.map(provider => ({ id: provider.id, status: provider.status, models: provider.models.length })),
        links,
        subagent: {
          ...summarizeDelegation(selection, presetTool, allowedLinks),
          allowed: allowedLinks,
        },
      }
    }),
    route('provider-check', ['POST'], async (request, _query, body) => {
      const provider = typeof body?.provider === 'string' ? body.provider : ''
      if (provider !== 'deepseek-official') throw new Error('В BPC доступен только DeepSeek.')
      const model = typeof body?.model === 'string' && body.model ? body.model : undefined
      const profile = deepSeekSettings(ctx)?.value
      const keyName = profile?.apiKeyEnv ?? 'DEEPSEEK_API_KEY'
      const credential = keyName ? await ctx.credentials.resolve(keyName) : undefined
      let catalog
      try {
        const result = await providerModelCatalog(ctx, provider, AbortSignal.any([request.signal, AbortSignal.timeout(6_000)]))
        catalog = { status: result.discovery ?? 'unknown', models: result.models.length }
      } catch {
        catalog = { status: 'not-configured', models: 0 }
      }
      const check = {
        provider,
        checkedAt: Date.now(),
        key: credential?.value ? 'present' : 'missing',
        catalog,
        probe: null,
      }
      if (body?.probe === true) {
        if (!model) check.probe = { state: 'no-model', reason: 'нет добавленной модели для проверки' }
        else if (!credential?.value) check.probe = { state: 'no-key', reason: 'ключ не задан' }
        else {
          const target = probeRequest(provider, profile, model)
          if (target === null) check.probe = { state: 'unsupported', reason: 'протокол провайдера не поддерживает проверку' }
          else {
            const started = Date.now()
            try {
              const response = await fetch(target.url, {
                method: 'POST',
                headers: { 'content-type': 'application/json', authorization: 'Bearer ' + credential.value },
                body: JSON.stringify(target.body),
                redirect: 'error',
                signal: AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]),
              })
              const text = await response.text().catch(() => '')
              check.probe = { ...classifyProbeStatus(response.status, text), latencyMs: Date.now() - started }
            } catch (error) {
              check.probe = { ...classifyProbeError(error), latencyMs: Date.now() - started }
            }
          }
        }
      }
      return check
    }),
    route('model-catalog', ['GET', 'POST'], async (request, query, body) => {
      const provider = query.get('provider')
      if ((provider || body) && (provider || body?.provider) !== 'deepseek-official') throw new Error('В BPC доступен только DeepSeek.')
      if (body) {
        const updated = await enableCatalogModels(ctx, provider ? { ...body, provider } : body, request.signal)
        if (provider) return updated
      }
      if (provider) {
        if (!query.has('account')) return providerModelCatalog(ctx, provider, request.signal)
        const [catalog, account] = await Promise.all([
          providerModelCatalog(ctx, provider, request.signal),
          readProviderAccount(ctx, provider, request.signal, readDeepSeekBalance),
        ])
        return { ...catalog, account }
      }
      return query.has('full') ? fullModelCatalog(ctx, request.signal) : activeModels(ctx)
    }),
  ]
  return () => { for (const dispose of disposers) dispose() }
}
