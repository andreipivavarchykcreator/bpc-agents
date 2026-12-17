import { createHash } from 'node:crypto'
import { readPresetPlugin } from './preset-plugin.js'

const presetModule = '@deepseek-ai/dsh-agent-preset'
const maxRequestBytes = 512 * 1024
const headers = { 'Cache-Control': 'no-store' }

function revision(config) {
  return createHash('sha256').update(JSON.stringify(config)).digest('hex')
}

function pluginNames(rows, names = new Set()) {
  if (!Array.isArray(rows)) return names
  for (const row of rows) {
    if (typeof row?.name === 'string') names.add(row.name)
    if (row?.group === true && Array.isArray(row.config)) pluginNames(row.config, names)
  }
  return names
}

function validateValues(value, previous, depth = 0, kind) {
  if (!value || typeof value !== 'object') return
  if (depth > 60) throw new Error('Configuration is nested too deeply')
  if (Object.hasOwn(value, '__jsExpr')) {
    if (Object.keys(value).length !== 1 || typeof value.__jsExpr !== 'string'
      || !previous || !Object.hasOwn(previous, '__jsExpr') || previous.__jsExpr !== value.__jsExpr) {
      throw new Error('Harness expressions must stay in their original fields')
    }
    return
  }
  if (kind === 'rows') {
    const existingRows = Array.isArray(previous) ? previous : []
    const byId = new Map(existingRows.filter(row => row?.id !== undefined).map(row => [row.id, row]))
    for (const [index, row] of value.entries()) {
      const oldRow = row.id === undefined ? existingRows[index] : byId.get(row.id)
      const samePlugin = oldRow && oldRow.id === row.id && oldRow.name === row.name && oldRow.group === row.group
      validateValues(row, samePlugin ? oldRow : undefined, depth + 1, 'row')
    }
    return
  }
  const previousContainer = previous && typeof previous === 'object' && Array.isArray(previous) === Array.isArray(value)
  for (const [key, child] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error(`Invalid field name: ${key}`)
    const oldValue = previousContainer && Object.hasOwn(previous, key) ? previous[key] : undefined
    const childRows = (depth === 0 && key === 'plugins') || (kind === 'row' && key === 'config' && value.group === true)
    validateValues(child, oldValue, depth + 1, childRows ? 'rows' : undefined)
  }
}

function validateRows(rows, names, depth = 0) {
  if (depth > 30) throw new Error('Configuration is nested too deeply')
  if (!Array.isArray(rows)) throw new Error('The preset composition must be a list of plugins')
  const ids = new Set()
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || !names.has(row.name)) {
      throw new Error('Choose a plugin module already used by a Harness preset')
    }
    if (row.id !== undefined) {
      if (typeof row.id !== 'string' || row.id.trim() === '' || ids.has(row.id)) throw new Error(`Invalid or duplicate plugin ID: ${row.id}`)
      ids.add(row.id)
    }
    if (row.group === true) validateRows(row.config, names, depth + 1)
  }
}

async function presetCapabilities(ctx, id, signal, sessionId) {
  const registry = ctx.get('agentPresets')
  if (!registry) return undefined
  try {
    await using scope = await registry.acquireScope(id)
    const tools = ctx.get('tools')?.getAll(scope.key).map(tool => tool.name)
    let cwd
    if (sessionId) {
      using observation = await ctx.sessionQuery.observeSession(sessionId, { signal, projectionMode: 'none' })
      cwd = observation.header.cwd
    }
    const skills = await ctx.get('skills')?.list({
      scope: scope.key,
      cwd,
      signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
    }).catch(() => undefined)
    return { tools, skills: skills?.map(({ name, provider, description }) => ({ name, provider, description })) }
  } catch {
    return undefined
  }
}

export function registerPresetSettings(ctx) {
  return ctx.connection.fetch.register({
    path: '/api/agents3/preset-settings',
    methods: ['GET', 'PUT'],
    requestBody: 'buffered',
    async fetch(request) {
      const query = new URL(request.url).searchParams
      const id = query.get('id')
      const editor = ctx.configEditor
      const editablePresets = () => editor.entries().filter(entry => entry.options.name === presetModule && entry.fiber)
      const definitions = editablePresets()
      const matchesId = entry => entry.options.config?.id === id
      const entry = definitions.find(matchesId)
      const json = (body, status = 200) => Response.json(body, { status, headers })
      if (!entry) return json({ error: 'This preset is outside the editable profile configuration.' }, 404)
      const collectModules = presets => {
        const names = new Set(['cordis:group'])
        for (const preset of presets) pluginNames(preset.options.config?.plugins, names)
        return names
      }
      const result = async presets => {
        const config = presets.find(matchesId)?.options.config
        if (!config) return json({ error: 'This preset is outside the editable profile configuration.' }, 404)
        const capabilities = await presetCapabilities(ctx, id, request.signal, query.get('sessionId'))
        return json({ config, revision: revision(config), modules: [...collectModules(presets)].sort(), capabilities })
      }
      const allowedModules = collectModules(definitions)
      if (request.method === 'GET') {
        const module = query.get('plugin')
        if (module === null) return await result(definitions)
        if (!allowedModules.has(module) || module === 'cordis:group') return json({ error: 'Unknown preset plugin.' }, 404)
        try {
          const data = await readPresetPlugin(ctx, entry.context.baseUrl, module, query.get('file'))
          return data ? json(data) : json({ error: 'Plugin package or source file is unavailable.' }, 404)
        } catch {
          return json({ error: 'Could not read the installed plugin.' }, 503)
        }
      }
      if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Expected JSON' }, 415)

      let change
      try {
        const body = await request.text()
        if (Buffer.byteLength(body) > maxRequestBytes) return json({ error: 'The preset configuration is too large.' }, 413)
        change = JSON.parse(body)
        if (!change?.config || change.config.id !== id || typeof change.revision !== 'string') {
          return json({ error: 'Invalid preset configuration.' }, 400)
        }
      } catch (error) {
        return json({ error: error.message }, 400)
      }

      let conflict = false
      try {
        await editor.edit(entry, current => {
          if (revision(current) !== change.revision) {
            conflict = true
            throw new Error('This preset changed on disk. Reload it before saving.')
          }
          validateRows(change.config.plugins, allowedModules)
          validateValues(change.config, current)
          return change.config
        })
        return await result(editablePresets())
      } catch (error) {
        return json({ error: error.message }, conflict ? 409 : 422)
      }
    },
  })
}
