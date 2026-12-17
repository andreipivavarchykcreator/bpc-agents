// Проверка провайдера по действию пользователя: различаем отказ ключа,
// лимит, отсутствие модели и тайм-аут. Каталог проверяется отдельно и не
// требует вызова модели.

const defaults = {
  'deepseek-official': { baseURL: 'https://api.deepseek.com', api: 'openai-completions' },
  moonshotai: { baseURL: 'https://api.moonshot.ai/v1', api: 'openai-completions' },
  routerai: { baseURL: 'https://routerai.ru/api/v1', api: 'openai-completions' },
  'opencode-go': { baseURL: 'https://opencode.ai/inference/go/v1', api: 'openai-completions' },
}

/**
 * @param {number} status - HTTP-статус ответа провайдера.
 * @param {string} body - тело ответа (может содержать имя модели).
 * @returns {{state: string, reason: string}}
 */
export function classifyProbeStatus(status, body = '') {
  if (status === 200 || status === 201) return { state: 'ok', reason: 'модель ответила' }
  if (status === 401 || status === 403) return { state: 'auth-rejected', reason: 'провайдер отклонил ключ' }
  if (status === 429) return { state: 'rate-limited', reason: 'лимит запросов исчерпан' }
  if (status === 404 || (status === 400 && /model/i.test(body))) {
    return { state: 'model-unavailable', reason: 'модель недоступна у провайдера' }
  }
  if (status >= 500) return { state: 'provider-error', reason: 'провайдер вернул ошибку ' + status }
  return { state: 'unknown', reason: 'провайдер ответил ' + status }
}

/**
 * @param {unknown} error - ошибка fetch/AbortSignal.
 * @returns {{state: string, reason: string}}
 */
export function classifyProbeError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return { state: 'timeout', reason: 'провайдер не ответил вовремя' }
  }
  return { state: 'network', reason: 'сеть недоступна или запрос отклонён' }
}

/**
 * @param {string} provider - маршрут провайдера.
 * @param {{baseURL?: string, api?: string}|null|undefined} profile - профиль провайдера из настроек.
 * @param {string} model - модель для проверки.
 * @returns {{url: string, body: object}|null} null, если протокол не поддерживает проверку.
 */
export function probeRequest(provider, profile, model) {
  const base = defaults[provider]
  const api = profile?.api ?? base?.api
  if (api !== 'openai-completions') return null
  const baseURL = profile?.baseURL ?? base?.baseURL
  if (typeof baseURL !== 'string' || !baseURL) return null
  return {
    url: baseURL.replace(/\/$/, '') + '/chat/completions',
    body: {
      model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      stream: false,
    },
  }
}
