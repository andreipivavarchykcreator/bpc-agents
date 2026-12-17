// Сверка сохранённых маршрутов с каталогом провайдера и сводка делегирования.
// Различаем подтверждённое отсутствие модели и недоступный каталог: это разные
// состояния и разные действия пользователя.

const reasonByStatus = {
  'needs-key': 'для каталога нужен API-ключ',
  'auth-rejected': 'провайдер отклонил ключ',
  'not-configured': 'для этого адреса каталог не настроен',
  unavailable: 'каталог временно недоступен',
  unknown: 'состояние каталога неизвестно',
}

/**
 * @param {string} providerStatus - discovery-статус провайдера.
 * @param {string[]} discovered - id моделей, которые вернул каталог.
 * @param {string} modelId - проверяемый id.
 * @param {boolean} configured - модель добавлена в профиль.
 * @returns {{state: 'ok'|'missing'|'unknown'|'unconfigured', reason?: string}}
 */
export function modelLinkState(providerStatus, discovered, modelId, configured = true) {
  if (!configured) return { state: 'unconfigured', reason: 'модель не добавлена в профиль' }
  if (providerStatus === 'authenticated-list' || providerStatus === 'public-list') {
    return discovered.includes(modelId)
      ? { state: 'ok' }
      : { state: 'missing', reason: 'каталог провайдера не содержит эту модель' }
  }
  return { state: 'unknown', reason: reasonByStatus[providerStatus] ?? reasonByStatus.unknown }
}

/**
 * @param {Array<{provider: string, model: string}>} allowed - разрешённые субагентам маршруты.
 * @param {Map<string, {status: string, models: string[], configured: boolean}>} providers - состояние провайдеров.
 * @returns {Array<{provider: string, model: string, state: string, reason?: string}>}
 */
export function summarizeAllowedModels(allowed, providers) {
  return (allowed ?? []).map(route => {
    const provider = providers.get(route.provider)
    if (!provider) return { ...route, state: 'unconfigured', reason: 'провайдер не настроен в профиле' }
    return { ...route, ...modelLinkState(provider.status, provider.models, route.model, provider.configured) }
  })
}

/**
 * @param {Array<{model: string, state: string}>} links - сверка разрешённых маршрутов.
 * @returns {{ok: number, missing: number, unknown: number, unconfigured: number}}
 */
export function countLinkStates(links) {
  const counts = { ok: 0, missing: 0, unknown: 0, unconfigured: 0 }
  for (const link of links ?? []) if (counts[link.state] !== undefined) counts[link.state]++
  return counts
}

/**
 * @param {{enabled?: boolean, allowedModels?: Array<{provider: string, model: string}>}|null} selection - настройка субагентов.
 * @param {{allowedAgentPresets?: string[], agentPreset?: string}|null} presetTool - конфигурация tool-subagent у пресета.
 * @param {Array<{provider: string, model: string, state: string}>} links - сверка маршрутов.
 * @returns {{enabled: boolean, models: number, modelsOk: number, presets: string[]|null, defaultPreset: string|null}}
 */
export function summarizeDelegation(selection, presetTool, links) {
  const allowed = selection?.allowedModels ?? []
  const counts = countLinkStates(links)
  return {
    enabled: selection?.enabled === true,
    models: allowed.length,
    modelsOk: allowed.length === 0 ? 0 : counts.ok,
    presets: Array.isArray(presetTool?.allowedAgentPresets) ? presetTool.allowedAgentPresets : null,
    defaultPreset: typeof presetTool?.agentPreset === 'string' ? presetTool.agentPreset : null,
  }
}
