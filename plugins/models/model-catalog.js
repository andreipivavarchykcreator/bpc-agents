import { deepseekOrigin, deepSeekSettings, isOfficialDeepSeek, providerSettings as settings } from './provider-account.js'

const endpoints = {
  qwencloud: { name: 'Alibaba Qwen', key: 'DASHSCOPE_API_KEY' },
  'deepseek-official': { name: 'DeepSeek', baseURL: deepseekOrigin, key: 'DEEPSEEK_API_KEY' },
  moonshotai: { name: 'Kimi (Moonshot AI)', baseURL: 'https://api.moonshot.ai/v1', key: 'MOONSHOT_API_KEY' },
  routerai: { name: 'RouterAI', baseURL: 'https://routerai.ru/api/v1', key: 'ROUTERAI_API_KEY' },
  'opencode-go': { name: 'OpenCode Go', baseURL: 'https://opencode.ai/inference/go/v1', key: 'OPENCODE_API_KEY' },
}

function description(model) {
  if (typeof model.description === 'string' && model.description.trim()) return model.description.trim().slice(0, 180)
  const context = model.context?.contextWindow ?? model.contextWindow ?? model.context_window ?? model.context_length ?? model.limit?.context
  const input = model.inputModalities ?? model.input_modalities ?? model.architecture?.input_modalities
  return [
    Number.isFinite(context) ? `${new Intl.NumberFormat('ru').format(context)} токенов контекста` : '',
    input?.includes('image') ? 'текст и изображения' : input?.includes('text') ? 'текст' : '',
  ].filter(Boolean).join(' · ') || 'Провайдер не указал характеристики'
}

function capabilities(model) {
  const contextWindow = model.context?.contextWindow ?? model.contextWindow ?? model.context_window ?? model.context_length ?? model.limit?.context
  const maxOutput = model.top_provider?.max_completion_tokens ?? model.maxOutputTokens ?? model.maxTokens ?? model.limit?.output
  const tools = model.supportsTools ?? model.capabilities?.tools?.supported ?? (Array.isArray(model.supported_parameters)
    ? model.supported_parameters.includes('tools') : undefined)
  return {
    ...(Number.isSafeInteger(contextWindow) && contextWindow > 0 ? { contextWindow } : {}),
    ...(Number.isSafeInteger(maxOutput) && maxOutput > 0 ? { maxOutput } : {}),
    ...(typeof tools === 'boolean' ? { tools } : {}),
  }
}

export const routeId = (provider, model) => JSON.stringify([provider, model])

export async function activeModels(ctx) {
  const providers = ctx.llm.listProviders()
  const profiles = settings(ctx)?.value?.providers ?? {}
  const lists = await Promise.allSettled(providers.map(async provider => {
    const ref = profiles[provider.id]?.apiKeyEnv
    const available = !ref || Boolean((await ctx.credentials.resolve(ref))?.value)
    const models = await ctx.llm.listModels(provider.id)
    return {
      id: provider.id, name: provider.name ?? provider.id,
      models: await Promise.all(models.map(async model => {
        const metadata = model.description ? model : await ctx.llm.resolveModelInfo(provider.id, model.id).catch(() => model)
        return {
          id: routeId(provider.id, model.id), provider: provider.id, model: model.id,
          name: model.name ?? model.id, description: description(metadata), capabilities: capabilities(metadata), enabled: true, available,
        }
      })),
    }
  }))
  return lists.flatMap((item, index) => item.status === 'fulfilled' ? [item.value] : [{
    id: providers[index].id, name: providers[index].name ?? providers[index].id,
    models: [], unavailable: true,
  }])
}

function profileOf(ctx, provider) {
  return provider === 'deepseek-official' ? deepSeekSettings(ctx)?.value : settings(ctx)?.value?.providers?.[provider]
}

async function discover(ctx, provider, signal) {
  const source = endpoints[provider]
  const profile = profileOf(ctx, provider)
  if (provider === 'qwencloud') return { models: profile?.models ?? [], status: profile ? 'manual-list' : 'not-configured' }
  const matchesEndpoint = provider === 'deepseek-official'
    ? profile && isOfficialDeepSeek(ctx, profile) : !profile?.baseURL || profile.baseURL.replace(/\/$/, '') === source.baseURL
  if (!profile || !matchesEndpoint) {
    return { models: [], status: 'not-configured' }
  }
  const auth = await ctx.credentials.resolve(profile.apiKeyEnv ?? source.key)
  if (!auth?.value && provider !== 'routerai') return { models: [], status: 'needs-key' }
  const response = await fetch(`${source.baseURL}/models`, {
    headers: auth?.value ? { Authorization: `Bearer ${auth.value}` } : {},
    redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  })
  if (response.status === 401 || response.status === 403) return { models: [], status: 'auth-rejected' }
  if (!response.ok) throw new Error('Не удалось обновить каталог моделей.')
  const body = await response.json()
  if (!Array.isArray(body.data)) throw new Error('Неверный формат каталога моделей.')
  let models = body.data.filter(model => typeof model?.id === 'string' && model.id.length > 0 && model.id.length <= 240 &&
    (model.architecture?.output_modalities?.includes('text') ?? true))
  if (provider === 'opencode-go') {
    // The installed catalog supplies the protocol, endpoint and session header for each selectable model.
    const installed = await ctx.llm.discoverModels('llm-pi-ai', { provider }, signal)
    const supported = new Map(installed.map(model => [model.id, model]))
    models = models.filter(model => (!model.type || model.type === 'chat') && supported.has(model.id))
      .map(model => ({ ...supported.get(model.id), ...model }))
  }
  return { models, status: auth?.value ? 'authenticated-list' : 'public-list' }
}

/**
 * OpenCode Go publishes the dollar value of one full monthly allowance per
 * plan tier in each model record. Only that catalog knows the figure; the
 * usage endpoint reports a shared percentage.
 * @param {any} model - one model record from the provider catalog.
 * @returns {{[plan: string]: number}|undefined} plan id to monthly allowance in USD.
 */
function goMonthlyAllowance(model) {
  const source = model?.go?.monthly_usage
  if (!source || typeof source !== 'object') return undefined
  const allowance = {}
  for (const plan of ['go', 'go-plus', 'go-teams']) {
    const value = source[plan]
    if (Number.isFinite(value) && value > 0) allowance[plan] = value
  }
  return Object.keys(allowance).length ? allowance : undefined
}

function presentCatalog(provider, { models, status }, configured) {
  const enabled = new Set(configured.map(item => item.id))
  const byId = new Map(models.map(row => [row.id, row]))
  return {
    id: provider, name: endpoints[provider].name, discovery: status,
    configuredModels: configured.map(row => {
      const allowance = provider === 'opencode-go' ? goMonthlyAllowance(byId.get(row.id)) : undefined
      return {
        id: row.id,
        name: byId.get(row.id)?.name ?? row.name ?? row.id,
        ...(allowance ? { monthlyAllowance: allowance } : {}),
      }
    }),
    models: Array.from(byId.values(), row => {
      const allowance = provider === 'opencode-go' ? goMonthlyAllowance(row) : undefined
      return {
        id: routeId(provider, row.id), provider, model: row.id, name: row.name ?? row.id,
        description: description(row), capabilities: capabilities(row), enabled: enabled.has(row.id),
        ...(allowance ? { monthlyAllowance: allowance } : {}),
      }
    }),
  }
}

export async function providerModelCatalog(ctx, provider, signal) {
  if (!Object.hasOwn(endpoints, provider)) throw new Error('Для провайдера нет каталога.')
  const configured = profileOf(ctx, provider)?.models ?? []
  try {
    const catalog = await discover(ctx, provider, signal)
    return presentCatalog(provider, catalog, configured)
  } catch {
    signal.throwIfAborted()
    return presentCatalog(provider, { models: [], status: 'unavailable' }, configured)
  }
}

export async function fullModelCatalog(ctx, signal) {
  const [groups, catalogs] = await Promise.all([
    activeModels(ctx), Promise.all(Object.keys(endpoints).filter(id => id !== 'deepseek-official' && (id !== 'qwencloud' || profileOf(ctx, id)))
      .map(provider => providerModelCatalog(ctx, provider, signal))),
  ])
  for (const catalog of catalogs) {
    const group = groups.find(item => item.id === catalog.id)
    if (!group) {
      groups.push(catalog)
      continue
    }
    const models = new Map(group.models.map(model => [model.model, model]))
    for (const model of catalog.models) models.set(model.model, { ...models.get(model.model), ...model })
    group.discovery = catalog.discovery
    group.models = [...models.values()]
    if (catalog.discovery === 'unavailable') group.unavailable = true
  }
  return groups
}

export async function enableCatalogModels(ctx, { provider, model, models = [model] }, signal) {
  if (!Object.hasOwn(endpoints, provider) || !Array.isArray(models) || !models.length || models.length > 100 ||
      models.some(id => typeof id !== 'string' || !id || id.length > 240)) {
    throw new Error('Выбери от 1 до 100 моделей из каталога.')
  }
  const result = await discover(ctx, provider, signal)
  if (result.status === 'auth-rejected') throw new Error('Провайдер отклонил авторизацию каталога.')
  const catalog = new Map(result.models.map(row => [row.id, row]))
  const deepSeek = provider === 'deepseek-official'
  const descriptor = deepSeek ? deepSeekSettings(ctx) : settings(ctx)
  const path = deepSeek ? ['models'] : ['providers', provider, 'models']
  const current = (deepSeek ? descriptor?.value?.models : descriptor?.value?.providers?.[provider]?.models) ?? []
  if (!descriptor) throw new Error('Провайдер ещё не настроен в Models.')
  const enabled = new Set(current.map(item => item.id))
  const additions = []
  for (const id of new Set(models)) {
    if (enabled.has(id)) continue
    const row = catalog.get(id)
    if (!row) throw new Error('Одна из выбранных моделей больше не доступна у провайдера.')
    const entry = provider === 'opencode-go' || deepSeek ? { id } : { id, name: row.name ?? id }
    if (provider === 'routerai') {
      const { contextWindow, maxOutput } = capabilities(row)
      if (contextWindow) entry.contextWindow = contextWindow
      if (maxOutput) entry.maxTokens = maxOutput
      const input = row.architecture?.input_modalities?.filter(type => type === 'text' || type === 'image')
      entry.input = input?.length ? input : ['text']
    }
    additions.push(entry)
  }
  const updated = [...current, ...additions]
  if (additions.length) {
    await ctx.settings.mutate(descriptor.ns, [
      { op: 'set', path, value: updated },
    ], descriptor.revision)
  }
  return presentCatalog(provider, result, updated)
}
