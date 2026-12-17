import { setImmediate } from 'node:timers/promises'

const count = value => Number.isSafeInteger(value) && value >= 0
const flashRates = [0.30, 0.006, 1.20]
const deepseekRates = new Map([
  ['deepseek-flash', flashRates],
  ['deepseek-v4-flash', flashRates],
  ['deepseek-v4-flash-vision-exp', flashRates],
  ['deepseek-v4-pro', [1.32, 0.044, 3.96]],
])
const kimiRates = new Map([
  ['kimi-k3.1-pro', [2, 0.2, 10, 2]],
  ['kimi-k3.1-pro-highspeed', [4, 0.2, 20, 4]],
  ['kimi-k3', [3, 0.3, 15, 3]],
])
// Singapore pay-as-you-go list prices. Cached reads use the implicit cache rate.
const qwenRates = new Map([
  ['qwen3.8-flash', [0.15, 0.016, 0.47, 0.2]],
  ['qwen3.8-max', [2, 0.25, 6, 2.5]],
])

// USD per million tokens. Use the public peak rate as a consistent estimate
// across the history, including times with discounts or changed tariffs.
// Shared with the session review reader so both report the same estimate.
export function estimateCost(provider, model, usage) {
  const cacheRead = usage.cacheReadTokens ?? 0
  const cacheWrite = usage.cacheWriteTokens ?? 0
  const inputTotal = usage.inputTokens + cacheRead + cacheWrite
  const rateTables = { 'deepseek-official': deepseekRates, moonshotai: kimiRates, qwencloud: qwenRates }
  const rates = provider === 'qwencloud' && model === 'qwen3.7-plus'
    ? inputTotal <= 256_000 ? [0.4, 0.08, 1.6, 0.5] : [1.2, 0.24, 4.8, 1.5]
    : (Object.hasOwn(rateTables, provider) ? rateTables[provider].get(model) : undefined)
  if (!rates) return null
  const knownTotal = inputTotal + usage.outputTokens
  if (usage.totalTokens === null || knownTotal !== usage.totalTokens) return null
  const [input, cache, output, write = input] = rates
  return (usage.inputTokens * input + cacheWrite * write + cacheRead * cache + usage.outputTokens * output) / 1_000_000
}

function dayOf(time) {
  const date = new Date(time)
  return date.getFullYear() * 10_000 + (date.getMonth() + 1) * 100 + date.getDate()
}

function routeOf(value) {
  return value && typeof value.provider === 'string' && value.provider !== ''
    && typeof value.model === 'string' && value.model !== '' ? value : undefined
}

export function usageOf(data) {
  const raw = data.usage ?? data.stream?.findLast(record => record.type === 'chunk' && record.chunk.type === 'usage')?.chunk.usage
  if (!count(raw?.inputTokens) || !count(raw?.outputTokens)) return undefined
  const cacheReadTokens = count(raw.cacheReadTokens) ? raw.cacheReadTokens : null
  const cacheWriteTokens = count(raw.cacheWriteTokens) ? raw.cacheWriteTokens : null
  const knownTotal = raw.inputTokens + raw.outputTokens + (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0)
  const allBuckets = cacheReadTokens !== null && cacheWriteTokens !== null
  let totalTokens = null
  if (raw.totalTokens === undefined) {
    if (allBuckets && count(knownTotal)) totalTokens = knownTotal
  } else if (count(raw.totalTokens) && raw.totalTokens >= knownTotal && (!allBuckets || raw.totalTokens === knownTotal)) {
    totalTokens = raw.totalTokens
  }
  return {
    inputTokens: raw.inputTokens,
    outputTokens: raw.outputTokens,
    totalTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens: count(raw.reasoningTokens) && raw.reasoningTokens <= raw.outputTokens ? raw.reasoningTokens : null,
  }
}

function emptyTotals() {
  return { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, estimatedUsd: 0 }
}

function addTotals(target, source) {
  for (const field of Object.keys(target)) {
    target[field] = target[field] === null || source[field] === null ? null : target[field] + source[field]
  }
}

export function collectSessionUsage({ events, inheritedEventCount }) {
  const days = new Map()
  let omittedCalls = 0
  let route
  let pending

  function record(call) {
    if (!call) return
    if (!call.route || !call.usage) {
      omittedCalls++
      return
    }
    const { provider, model } = call.route
    const day = dayOf(call.time)
    const key = JSON.stringify([day, provider, model])
    let row = days.get(key)
    if (!row) {
      row = { day, provider, model, totals: emptyTotals() }
      days.set(key, row)
    }
    addTotals(row.totals, {
      calls: 1,
      ...call.usage,
      estimatedUsd: estimateCost(provider, model, call.usage),
    })
  }

  for (const event of events) {
    const { type, data, time } = event
    if (type === 'request/header') route = routeOf(data.header.config)
    if (type === 'request/context') route = routeOf(data)
    // Read routing metadata from the inherited prefix, but charge it only on
    // the original session. A fork may share a prefix with many descendants.
    if (event.seq < inheritedEventCount) continue

    if (type === 'llm/retry-started' || type === 'step/start' || type === 'step/end' || type === 'turn/end') {
      record(pending)
      pending = undefined
    } else if (type === 'assistant/message' || type === 'assistant/attempt') {
      const usage = usageOf(data)
      if (usage || !pending) {
        pending = { time, usage, route: routeOf(data.message?.source) ?? route }
      }
    } else if (type === 'compaction/summary') {
      record({ time, usage: usageOf(data), route: routeOf(data) })
    }
  }
  record(pending)
  return { days: [...days.values()], omittedCalls }
}

export function summarizeModelUsage(sessions, now = new Date()) {
  const today = dayOf(now.getTime())
  const first = new Date(now.getTime())
  first.setDate(first.getDate() - 29)
  const cutoff = dayOf(first.getTime())
  const models = new Map()
  const activity = new Map()
  let omittedCalls = 0
  for (const session of sessions) {
    omittedCalls += session.omittedCalls
    for (const { day, provider, model, totals } of session.days) {
      const activityKey = JSON.stringify([day, provider, model])
      let point = activity.get(activityKey)
      if (!point) {
        point = { day, provider, model, tokens: 0 }
        activity.set(activityKey, point)
      }
      point.tokens += totals.inputTokens + totals.outputTokens
      const key = JSON.stringify([provider, model])
      let modelTotals = models.get(key)
      if (!modelTotals) {
        modelTotals = { provider, model, today: emptyTotals(), recent: emptyTotals(), all: emptyTotals() }
        models.set(key, modelTotals)
      }
      if (day === today) addTotals(modelTotals.today, totals)
      if (day >= cutoff && day <= today) addTotals(modelTotals.recent, totals)
      addTotals(modelTotals.all, totals)
    }
  }
  return {
    models: [...models.values()].sort((a, b) => b.all.calls - a.all.calls || a.model.localeCompare(b.model)),
    activity: { today, cutoff, days: [...activity.values()].sort((a, b) => a.day - b.day) },
    omittedCalls,
  }
}

export function createModelUsageReader(sessionQuery, logger) {
  const cache = new Map()
  let active

  async function read() {
    const signal = AbortSignal.timeout(30_000)
    const sessions = await sessionQuery.listSessions(signal)
    const known = new Set()
    const observed = []
    let skippedSessions = 0
    let yieldAfter = performance.now() + 12
    for (const { header } of sessions) {
      signal.throwIfAborted()
      known.add(header.id)
      try {
        const observation = await sessionQuery.observeSession(header.id, { signal, projectionMode: 'none' })
        try {
          let current = cache.get(header.id)
          const revision = observation.revision ?? null
          if (!current || current.cursor !== observation.cursor || current.revision !== revision) {
            current = { cursor: observation.cursor, revision, usage: collectSessionUsage(observation) }
            cache.set(header.id, current)
          }
          observed.push(current.usage)
        } finally {
          observation[Symbol.dispose]()
        }
      } catch (error) {
        signal.throwIfAborted()
        skippedSessions++
        logger.debug('Model usage omitted an unreadable session: %s', error?.code ?? 'read-failed')
      }
      if (performance.now() >= yieldAfter) {
        await setImmediate(undefined, { signal })
        yieldAfter = performance.now() + 12
      }
    }
    for (const id of cache.keys()) {
      if (!known.has(id)) cache.delete(id)
    }
    return { ...summarizeModelUsage(observed), skippedSessions }
  }

  return () => active ??= read().finally(() => { active = undefined })
}
