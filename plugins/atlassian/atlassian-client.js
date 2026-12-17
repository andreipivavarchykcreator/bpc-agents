import { readFile, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { createHash } from 'node:crypto'
import { within } from './tool-support.js'

export class AtlassianHttpError extends Error {
  constructor(kind, status) {
    super(`${kind} returned HTTP ${status}.`)
    this.status = status
  }
}

export class UncertainWrite extends Error {}
export class AtlassianCredentialError extends Error {}
const badResource = 'This resource is outside the configured projects or spaces.'
const maximumResponse = 6 * 1024 * 1024
const rejectedWriteStatuses = new Set([400, 401, 403, 404, 405, 413, 415, 422])
const issuePattern = /^[A-Z][A-Z0-9_]{0,63}-[1-9][0-9]{0,17}$/

export const configurationPath = () => join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'agents3-atlassian.json')
export const sha256 = value => createHash('sha256').update(value).digest('hex')

export async function configuredConnections(cwd, file = configurationPath(), store, protectedOnly = false, presetId) {
  return (await workspaceConnections(cwd, file, store, protectedOnly, presetId)).connections
}

export async function workspaceConnections(cwd, file = configurationPath(), store, protectedOnly = false, presetId) {
  const raw = await readFile(file, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '{"connections":[]}'
    throw new Error('The Atlassian connection settings file could not be read.')
  })
  let rows
  try { rows = JSON.parse(raw.replace(/^\uFEFF/, '')).connections }
  catch { throw new Error('The Atlassian connection settings file contains invalid JSON.') }
  if (!Array.isArray(rows)) throw new Error('Expected a connections array in the Atlassian settings file.')
  const canonicalCwd = isAbsolute(cwd) ? await realpath(cwd).catch(() => undefined) : undefined
  const active = []
  for (const row of rows) {
    if (!row) continue
    // Existing profiles keep the old workspace field. Only the two protected
    // BPC bindings follow the server-side preset. Generic profiles stay local.
    const team = (row.id === 'bpc-jira' && row.kind === 'jira' && row.credential === 'BPC_JIRA') ||
      (row.id === 'bpc-confluence' && row.kind === 'confluence' && row.credential === 'BPC_CONFLUENCE')
    if (team && presetId !== undefined && presetId !== 'bpc') continue
    const portable = team && presetId === 'bpc' && store?.spec(row.credential)
    if (!portable && (typeof row.workspace !== 'string' || !isAbsolute(row.workspace))) continue
    const root = portable ? canonicalCwd : await realpath(row.workspace).catch(() => undefined)
    if (!root || !canonicalCwd || !within(root, canonicalCwd)) continue
    const url = typeof row.baseUrl === 'string' && URL.parse(row.baseUrl)
    const keys = (row.kind === 'jira' ? row.projects : row.spaces)
    if (!['jira', 'confluence'].includes(row.kind) || !/^[a-zA-Z0-9_-]{1,64}$/.test(row.id ?? '') ||
      !url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !/^[A-Z][A-Z0-9_]{0,79}$/.test(row.credential ?? '') || !Array.isArray(keys) || !keys.length ||
      keys.some(key => typeof key !== 'string' || !/^[a-zA-Z0-9_~-]{1,64}$/.test(key)) ||
      active.some(connection => connection.id === row.id)) throw new Error('Invalid or duplicate Atlassian connection for this workspace.')
    const baseUrl = url.href.replace(/\/$/, '')
    const managed = store?.spec(row.credential)
    if (!managed && protectedOnly) continue
    if (!managed && row.credential.startsWith('BPC_')) throw new Error('Protected credential provider is required.')
    const scopedKeys = managed ? store.bind({ credential: row.credential, kind: row.kind, baseUrl, keys }) : keys
    active.push({
      id: row.id, root, kind: row.kind, baseUrl, credential: row.credential,
      keys: scopedKeys, write: row.write === true,
    })
  }
  return { connections: active, status: active.length ? 'configured' : rows.length ? 'outside-workspace' : 'connection-missing' }
}

export function issueKey(value) {
  const key = typeof value === 'string' && value.trim().toUpperCase()
  if (!key || !issuePattern.test(key)) throw new Error('Enter a Jira issue key such as PROJECT-123.')
  return key
}

export function numericId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,29}$/.test(value)) throw new Error('Enter a numeric ID.')
  return value
}

export function checkKey(connection, key) {
  if (!connection.keys.includes(key)) throw new Error(badResource)
  return key
}

export function checkIssue(connection, key) {
  key = issueKey(key)
  checkKey(connection, key.split('-')[0])
  return key
}

async function responseJson(response) {
  if (!response.body) return null
  const reader = response.body.getReader()
  const chunks = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > maximumResponse) throw new Error('Atlassian response exceeds 6 MB.')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  return bytes ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null
}

function redactSecret(value, secret) {
  if (typeof secret !== 'string' || !secret) return value
  if (typeof value === 'string') return value.includes(secret) ? value.split(secret).join('[redacted]') : value
  if (Array.isArray(value)) return value.map(item => redactSecret(item, secret))
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) value[key] = redactSecret(value[key], secret)
  }
  return value
}

export function createAtlassianClient(connection, secret, signal, fetcher = fetch) {
  const baseUrl = new URL(connection.baseUrl)
  if (baseUrl.protocol !== 'https:' || baseUrl.username || baseUrl.password) {
    throw new Error('The Atlassian connection must use an HTTPS origin.')
  }
  const expectedOrigin = baseUrl.origin
  return async (endpoint, { query, method = 'GET', body } = {}) => {
    const url = new URL(`${connection.baseUrl}/${endpoint}`)
    if (query) url.search = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]))
    if (url.protocol !== 'https:' || url.origin !== expectedOrigin || url.username || url.password) {
      throw new Error('The Atlassian request must use the configured HTTPS origin.')
    }
    const mutating = method !== 'GET'
    signal.throwIfAborted()
    let response
    try {
      const authorization = typeof secret === 'string' && secret ? { Authorization: `Bearer ${secret}` } : {}
      response = await fetcher(url, {
        method, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        headers: { ...authorization, Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        if (!mutating || rejectedWriteStatuses.has(response.status)) {
          throw new AtlassianHttpError(connection.kind, response.status)
        }
        throw new UncertainWrite('The write outcome is unknown. Check the remote state before retrying.')
      }
      return redactSecret(await responseJson(response), secret)
    } catch (error) {
      if (error instanceof AtlassianHttpError || error instanceof UncertainWrite ||
          error instanceof AtlassianCredentialError) throw error
      if (mutating) throw new UncertainWrite('The write outcome is unknown. Check the remote state before retrying.')
      throw new Error('Could not read a usable response from the configured Atlassian server.')
    }
  }
}

export const literal = value => JSON.stringify(String(value))

export async function jiraIssue(call, connection, key, fields = '*all') {
  key = checkIssue(connection, key)
  const issue = await call(`rest/api/2/issue/${key}`, { query: { fields } })
  if (issue?.key !== key || !issue.fields || typeof issue.fields !== 'object') throw new Error('Unexpected Jira issue data.')
  return issue
}

export async function confluencePage(call, connection, id, expand = 'space,version,body.storage,ancestors') {
  id = numericId(id)
  const page = await call(`rest/api/content/${id}`, { query: { expand } })
  if (String(page?.id) !== id || page.type !== 'page' || typeof page.space?.key !== 'string') {
    throw new Error('Unexpected Confluence page data.')
  }
  checkKey(connection, page.space.key)
  return page
}

export function pageVersion(page) {
  const version = page.version?.number
  if (!Number.isSafeInteger(version) || version < 1 || typeof page.body?.storage?.value !== 'string') {
    throw new Error('Confluence did not return the current version and Storage body.')
  }
  return version
}

export function jiraVersion(issue) {
  if (typeof issue.fields.updated !== 'string') throw new Error('Jira did not return an update timestamp.')
  return sha256(JSON.stringify([issue.fields.updated, issue.fields.description ?? null]))
}
