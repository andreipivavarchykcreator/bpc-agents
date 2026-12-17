// Маршрут каждого сохранённого ответа: берётся из метаданных события
// `assistant/message` (source) или из заголовка запроса этого шага.
// Текущие настройки моделей здесь не участвуют - только журнал сессии.

function routeOf(value) {
  return value && typeof value === 'object'
    && typeof value.provider === 'string' && value.provider !== ''
    && typeof value.model === 'string' && value.model !== ''
    ? {
      provider: value.provider,
      model: value.model,
      ...(typeof value.reasoningEffort === 'string' && value.reasoningEffort
        ? { reasoningEffort: value.reasoningEffort } : {}),
    }
    : undefined
}

/**
 * @param {Array<{seq?: number, type?: string, data?: any}>} events - события журнала сессии.
 * @returns {Array<{seq: number|null, turn: number|null, step: number|null, provider: string|null, model: string|null, reasoningEffort?: string}>}
 *   по одной записи на сохранённый ответ; без метаданных provider/model = null.
 */
export function collectAnswerRoutes(events) {
  let route
  const answers = []
  for (const event of events) {
    if (event?.type === 'request/header') {
      route = routeOf(event.data?.header?.config) ?? route
      continue
    }
    if (event?.type === 'request/context') {
      route = routeOf(event.data) ?? route
      continue
    }
    if (event?.type !== 'assistant/message') continue
    const data = event.data ?? {}
    const own = routeOf(data.message?.source) ?? route
    answers.push({
      seq: Number.isSafeInteger(event.seq) ? event.seq : null,
      turn: Number.isSafeInteger(data.turn) ? data.turn : null,
      step: Number.isSafeInteger(data.step) ? data.step : null,
      provider: own?.provider ?? null,
      model: own?.model ?? null,
      ...(own?.reasoningEffort === undefined ? {} : { reasoningEffort: own.reasoningEffort }),
    })
  }
  return answers
}

/**
 * Свести ответы к последнему маршруту на шаг: повторные попытки не должны
 * показывать устаревшую модель.
 * @param {ReturnType<typeof collectAnswerRoutes>} answers - записи ответов.
 * @returns {Map<string, {provider: string|null, model: string|null}>} ключ `turn:step`.
 */
export function answerRoutesByStep(answers) {
  const byStep = new Map()
  for (const answer of answers) {
    if (answer.turn === null || answer.step === null) continue
    byStep.set(`${answer.turn}:${answer.step}`, { provider: answer.provider, model: answer.model })
  }
  return byStep
}

// Keep the last published catalog and the last confirmed load of each skill.
// Both model calls and explicit /skill invocations render the same DSH header.
export function collectSessionSkills(events) {
  let catalog = null
  let turn = null
  const calls = new Map()
  const loaded = new Map()
  for (const { type, data } of events) {
    if (type === 'turn/start') turn = data.turn
    const source = data?.source
    if (type === 'user/message' && source?.kind === 'skill-catalog' && Array.isArray(source.entries)) {
      catalog = { names: source.entries.map(entry => entry.name), incomplete: source.incomplete === true }
    }
    if (type === 'tool/call' && data.name === 'skill') {
      try { calls.set(data.callId, JSON.parse(data.arguments).name) } catch { /* malformed call */ }
    }
    let name, content
    if (type === 'tool/result' && calls.has(data.message?.toolCallId)) {
      name = calls.get(data.message.toolCallId)
      calls.delete(data.message.toolCallId)
      if (data.message.isError) continue
      content = data.message.content
    } else if (type === 'user/message' && source?.kind === 'skill-invocation') {
      name = source.name
      content = data.content
    } else continue
    const header = content?.find(block => block.type === 'text')?.text
    if (typeof name !== 'string' || !header?.startsWith(`<skill_content name="${name}">\n<skill_resources>\n`)) continue
    const directory = /^Base directory for this skill: ([^\r\n]+)/.exec(header.split('\n', 3)[2])?.[1]
    loaded.set(name, { name, turn: data.turn ?? turn, directory: directory?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? null })
  }
  return { catalog, loaded: [...loaded.values()] }
}
