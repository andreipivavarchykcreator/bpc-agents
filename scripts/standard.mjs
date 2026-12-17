import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { isDeepStrictEqual as same } from 'node:util'

const preset = '@deepseek-ai/dsh-agent-preset'
const read = file => readFileSync(file, 'utf8')
function byId(rows) {
  const map = new Map()
  for (const row of rows) {
    if (!row?.id || map.has(row.id)) throw new Error('Missing or duplicate preset row ID: ' + row?.id)
    map.set(row.id, row)
  }
  return map
}

export function deriveStandard(base, recipe) {
  if (base?.id !== recipe.base || !Array.isArray(base.plugins)) throw new Error('Missing DSH Standard preset')
  const config = structuredClone(base)
  config.plugins = config.plugins.filter(row => !recipe.exclude.includes(row.id))
  for (const [path, settings] of Object.entries(recipe.configure)) {
    let list = config.plugins
    let row
    for (const part of path.split('/')) {
      row = byId(list ?? []).get(part)
      if (!row) throw new Error('DSH changed a required Standard row: ' + path)
      list = row.config
    }
    row.config = { ...row.config, ...settings }
  }
  config.plugins.unshift(...structuredClone(recipe.prepend))
  byId(config.plugins)
  return config
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const rowList = value => Array.isArray(value) && value.every(row => record(row) && typeof row.id === 'string')

// DSH's editor persists the entire preset. Replay only the user's edits on
// the next version. Nested Cordis groups are keyed by ID, never by position.
export function rebase(before, edited, next, path = 'standard') {
  if (same(before, edited)) return next
  if (same(before, next) || same(edited, next)) return edited
  if (before === undefined && next === undefined) return edited
  if (edited === undefined) return undefined
  if (next === undefined || before === undefined)
    throw new Error('Preset conflict at ' + path + '. Review the saved customization before upgrading.')
  if ([before, edited, next].every(rowList)) {
    const old = byId(before), local = byId(edited), incoming = byId(next)
    const previousIds = [...old.keys()].filter(id => local.has(id))
    const localIds = [...local.keys()].filter(id => old.has(id))
    const reordered = !same(previousIds, localIds)
    const order = [...(reordered ? local : incoming).keys()]
    const additions = [...(reordered ? incoming : local).keys()]
    for (const [i, id] of additions.entries()) {
      if (order.includes(id)) continue
      const following = additions.slice(i + 1).find(other => order.includes(other))
      order.splice(following ? order.indexOf(following) : order.length, 0, id)
    }
    return order.map(id => rebase(old.get(id), local.get(id), incoming.get(id), path + '/' + id))
      .filter(row => row !== undefined)
  }
  if ([before, edited, next].every(record)) {
    if (before.id && before.name && next.name !== before.name)
      throw new Error('Preset plugin changed at ' + path)
    const merged = structuredClone(next)
    for (const key of new Set([...Object.keys(before), ...Object.keys(edited)])) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Invalid preset property')
      const value = rebase(before[key], edited[key], next[key], path + '.' + key)
      if (value === undefined) delete merged[key]
      else merged[key] = value
    }
    return merged
  }
  return edited
}

// Migrate only the copied profile, retaining existing DeepSeek selections
// and all credentials. The previous snapshot remains usable on rollback.
export function migrateDefault(source, yaml) {
  const doc = yaml.parseDocument(source, { customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: value => value }] })
  if (doc.errors.length) throw Error('Cannot read the model selection in this profile.')
  if (!yaml.isSeq(doc.contents)) return source
  let changed = false
  for (const row of doc.contents.items) {
    if (!yaml.isMap(row) || row.get('id') !== 'agent-default-model') continue
    const provider = row.getIn(['config', 'provider'])
    if (!provider || provider === 'deepseek-official' || provider === 'deepseek-account') continue
    row.setIn(['config', 'provider'], 'deepseek-official')
    row.setIn(['config', 'model'], 'deepseek-flash')
    row.deleteIn(['config', 'reasoningEffort'])
    changed = true
  }
  return changed ? String(doc) : source
}

function rebaseFile(file, before, next, codec, yaml) {
  if (!existsSync(file)) return
  const original = read(file)
  const source = migrateDefault(original, yaml)
  if (source !== original) writeFileSync(file, source)
  const rows = codec.parseEntryYaml(source) ?? []
  const index = rows.findLastIndex(row => row.id === 'preset-bpc' && row.config && (!row.name || row.name === preset))
  if (index < 0) return
  const saved = rows[index].config
  const merged = rebase(before, saved, next)
  if (same(merged, saved)) return
  const options = { customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: value => value }] }
  const doc = yaml.parseDocument(source, options)
  const replacement = yaml.parseDocument(codec.stringifyEntryYaml([{ config: merged }]), options)
  if (doc.errors.length || replacement.errors.length) throw new Error('Cannot safely update Standard overlay')
  doc.setIn([index, 'config'], replacement.getIn([0, 'config'], true))
  const output = String(doc)
  rows[index].config = merged
  if (!same(codec.parseEntryYaml(output), rows)) throw new Error('Profile would change outside the selected preset')
  writeFileSync(file, output)
}

// Generate only inside the candidate snapshot. The source package contains
// the connections service and a short recipe, never a frozen copy of DSH Standard.
export function buildBpc(cli, dir, previous) {
  const require = createRequire(cli)
  const codec = require('@deepseek-ai/cordis-plugin-include')
  const readRows = file => codec.parseEntryYaml(read(file))
  const path = join(dir, 'plugins/atlassian')
  const recipe = JSON.parse(read(join(path, 'standard.json')))
  const upstream = readRows(require.resolve('@deepseek-ai/dsh-web-app/presets/standard.patch.yml'))
    .flatMap(row => row.insert ?? []).find(row => row.id === 'preset-standard' && row.name === preset)
  const config = deriveStandard(upstream?.config, recipe)
  Object.assign(config, { id: 'bpc', name: 'BPC', description: 'BPC · Jira, Confluence, Figma, FSD' })
  const persona = config.plugins.find(row => row.id === 'persona')
  persona.config.prefix += '\n' + read(join(dir, 'team/AGENTS.md'))
  const file = join(path, 'cordis.patch.yml')
  const patch = codec.stringifyEntryYaml([{ insert: [{ id: 'preset-bpc', name: preset, config }] }])
  writeFileSync(file, patch.trimEnd() + '\n' + read(file))
  if (!same(readRows(file)[0].insert[0].config, config)) throw new Error('Standard YAML round trip failed')
  if (!previous) return
  const old = join(previous.dir, previous.legacy ? 'extension' : 'plugins/atlassian', 'cordis.patch.yml')
  const before = readRows(old).flatMap(row => row.insert ?? []).find(row => row.id === 'preset-bpc')?.config
  if (!before) throw new Error('Previous Standard baseline is missing')
  for (const location of ['profiles/web', '.']) {
    rebaseFile(join(dir, 'home', location, 'cordis.patch.yml'), before, config, codec, require('yaml'))
  }
}
