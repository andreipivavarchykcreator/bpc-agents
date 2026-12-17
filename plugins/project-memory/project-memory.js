import { existsSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const maximumLength = 8000
const headers = { 'Cache-Control': 'no-store' }
const scopes = new Set(['general', 'task-description', 'code-review'])

function textOf(message) {
  return message?.content?.filter(block => block.type === 'text').map(block => block.text).join('\n') ?? ''
}

function ruleFrom(message) {
  if (message?.source?.kind !== 'user') return null
  const text = textOf(message).trim()
  const match = text.match(/^запомни(?: правило)? для (описани[яй] задач(?:и)?|код[- ]?ревью|всего проекта)\s*[:：]\s*([\s\S]+)$/iu)
  if (!match) return null
  const scope = /^описани/iu.test(match[1]) ? 'task-description'
    : /^код/iu.test(match[1]) ? 'code-review' : 'general'
  const rule = match[2].trim()
  return rule && rule.length <= maximumLength ? { scope, rule } : null
}

// Сопоставляет текст запроса с областью правила. Эвристика намеренно
// консервативна: если запрос не опознан, применяются только общие правила.
export function scopeOfTask(text) {
  if (typeof text !== 'string' || text.trim() === '') return null
  const sample = text.toLowerCase()
  if (/(код[- ]?ревью|ревью\s+(кода|код)|code\s*review|review\s+(the\s+|this\s+)?(code|patch|diff|changes)|проревь|отревь|провер[ьи]\s+(код|патч|дифф|изменения))/iu.test(sample)) {
    return 'code-review'
  }
  if (/(опис|опиш|постановк|сформулир|состав|созда|завед|оформ).{0,24}(задач|тикет|jira|требован)|task\s*description|describe\s+(the\s+)?task|write\s+(an?\s+)?(task|issue|user\s+story)/iu.test(sample)) {
    return 'task-description'
  }
  return null
}

function workspaceOf(session) {
  const cwd = session.header.cwd
  if (!cwd || !isAbsolute(cwd)) return null
  try {
    const path = realpathSync.native(cwd)
    return statSync(path).isDirectory() ? path : null
  } catch { return null }
}

const databasePath = () => join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'agents3-project-memory.sqlite')

function lookup(database, workspace, scope) {
  return database.prepare('SELECT text, revision FROM project_rules WHERE workspace = ? AND scope = ?').get(workspace, scope)
    ?? { text: '', revision: 0 }
}

function read(workspace, scope) {
  const path = databasePath()
  if (!existsSync(path)) return { text: '', revision: 0 }
  using database = new DatabaseSync(path, { readOnly: true, timeout: 1000 })
  const table = database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'project_rules'").get()
  return table ? lookup(database, workspace, scope) : { text: '', revision: 0 }
}

// Правила, которые применяются к текущей задаче: общие всегда, плюс совпавшая область.
function applicableRules(workspace, scope) {
  const general = read(workspace, 'general').text
  const specific = scope === 'general' ? '' : read(workspace, scope).text
  return [general, specific].filter(Boolean).join('\n\n')
}

function update(workspace, scope, change) {
  using database = new DatabaseSync(databasePath(), { timeout: 1000 })
  database.exec('BEGIN IMMEDIATE')
  database.exec(`CREATE TABLE IF NOT EXISTS project_rules (
    workspace TEXT NOT NULL, scope TEXT NOT NULL, text TEXT NOT NULL, revision INTEGER NOT NULL,
    PRIMARY KEY (workspace, scope)
  )`)
  const current = lookup(database, workspace, scope)
  const text = change(current)
  if (text === null || text.length > maximumLength) return null
  if (text === current.text) return current
  const next = { text, revision: current.revision + 1 }
  database.prepare(`INSERT INTO project_rules (workspace, scope, text, revision) VALUES (?, ?, ?, ?)
    ON CONFLICT(workspace, scope) DO UPDATE SET text = excluded.text, revision = excluded.revision`)
    .run(workspace, scope, next.text, next.revision)
  database.exec('COMMIT')
  return next
}

function nextTaskScope(previous, text) {
  const explicit = scopeOfTask(text)
  if (explicit) return explicit
  const phrase = text.trim().toLowerCase().replace(/[.!?…]+$/u, '').trim()
  return /^(да|ок|хорошо|давай|дальше|продолжай(?:те)?|продолжим|продолжаем|давай(?:те)? дальше|continue|go ahead|proceed)$/u.test(phrase)
    ? previous : null
}

const taskScopeSchema = {
  parse(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('invalid project-memory state')
    }
    return { scope: scopes.has(value.scope) ? value.scope : null }
  },
}

export const taskScopeProjection = {
  key: 'agents3ProjectMemory',
  stateVersion: 2,
  stateSchema: taskScopeSchema,
  init: () => ({ scope: null }),
  apply: (state, event) => {
    if (event.type !== 'user/message' || event.data?.source?.kind !== 'user') return state
    const scope = nextTaskScope(state.scope, textOf(event.data))
    return scope === state.scope ? state : { scope }
  },
}

export function registerProjectMemory(ctx) {
  // The committed projection survives resume. An inbox claim can precede
  // publication of the corresponding user/message on the current step.
  const ready = ctx.sessionProjections.register(taskScopeProjection)
  let handle = null
  ready.then(value => { handle = value }).catch(() => {})
  ctx.effect(() => () => { ready.then(value => value.dispose()).catch(() => {}) })

  const claimedScopes = new WeakMap()
  ctx.on('agent/inbox/claimed', ({ agent, message }) => {
    if (message.source?.kind !== 'user') return
    const previous = claimedScopes.has(agent) ? claimedScopes.get(agent) : handle?.stateOf(agent.session)?.scope
    claimedScopes.set(agent, nextTaskScope(previous ?? null, textOf(message)))
  })

  ctx.on('session/event', (session, event) => {
    if (event.type !== 'user/message' || session.header.origin || session.header.parentSession) return
    const captured = ruleFrom(event.data)
    if (!captured) return
    const workspace = workspaceOf(session)
    if (!workspace) return
    try {
      update(workspace, captured.scope, current => {
        if (current.text.split(/\n\s*\n/).includes(captured.rule)) return current.text
        return [current.text, captured.rule].filter(Boolean).join('\n\n')
      })
    } catch (error) {
      ctx.logger?.warn('Project rule could not be saved: %s', error.code ?? 'storage unavailable')
    }
  })

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/project-memory',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const json = (value, status = 200) => Response.json(value, { status, headers })
      const params = new URL(request.url).searchParams
      const id = params.get('sessionId')
      const scope = params.get('scope') ?? 'general'
      if (!id || !/^session-[\da-f-]+$/i.test(id)) return json({ error: 'Не указан чат.' }, 400)
      if (!scopes.has(scope)) return json({ error: 'Неизвестная область правил.' }, 400)
      let workspace
      try {
        using observation = await ctx.sessionQuery.observeSession(id, { signal: request.signal, projectionMode: 'none' })
        workspace = workspaceOf(observation)
      } catch { return json({ error: 'Чат недоступен.' }, 404) }
      if (!workspace) return json({ error: 'Выберите рабочую папку чата.' }, 422)

      try {
        const view = () => {
          const setting = read(workspace, 'automatic')
          return { workspace, scope, ...read(workspace, scope),
            automatic: setting.text === 'enabled', automaticRevision: setting.revision }
        }
        if (request.method === 'GET') return json(view())
        if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/json') {
          return json({ error: 'Ожидается JSON.' }, 415)
        }
        const body = await request.json().catch(() => null)
        if (body?.workspace !== workspace) return json({ error: 'Рабочая папка чата изменилась.' }, 409)
        request.signal.throwIfAborted()
        if (typeof body.automatic === 'boolean' && Number.isSafeInteger(body.automaticRevision)) {
          const result = update(workspace, 'automatic', current => current.revision === body.automaticRevision
            ? (body.automatic ? 'enabled' : '') : null)
          return result ? json(view()) : json({ error: 'Настройка изменилась в другом окне. Загрузите текущую версию.' }, 409)
        }
        if (typeof body?.text !== 'string' || body.text.length > maximumLength ||
          !Number.isSafeInteger(body.revision) || body.revision < 0) {
          return json({ error: 'Укажите правила длиной до 8000 символов.' }, 400)
        }
        const result = update(workspace, scope, current => current.revision === body.revision ? body.text.trim() : null)
        return result
          ? json(view())
          : json({ error: 'Правила уже изменились в другом окне. Загрузите текущую версию.' }, 409)
      } catch { return json({ error: 'Хранилище правил недоступно.' }, 503) }
    },
  }))

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'agents3:project-memory',
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1,
    interpolate: false,
    text: ({ agent }) => {
      try {
        if (!agent?.session) return ''
        const workspace = workspaceOf(agent.session)
        if (!workspace || read(workspace, 'automatic').text !== 'enabled') return ''
        const scope = claimedScopes.has(agent) ? claimedScopes.get(agent) : handle?.stateOf(agent.session)?.scope
        const rules = applicableRules(workspace, scope)
        return rules ? 'Правила проекта:\n\n' + rules : ''
      } catch { return '' }
    },
  }))
}
