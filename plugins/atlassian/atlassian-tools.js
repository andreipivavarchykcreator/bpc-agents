import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import {
  AtlassianCredentialError, checkIssue, checkKey, configurationPath, configuredConnections, confluencePage,
  createAtlassianClient, jiraIssue, jiraVersion, literal, numericId, pageVersion, sha256, UncertainWrite,
} from './atlassian-client.js'
import { boolean, integer, object, readWorkspaceFile, registerTool, saveWorkspaceFile, string } from './tool-support.js'

export const name = 'agents3-atlassian'
export const inject = ['tools', 'fs', 'workingDirectory', 'approval']

const connectionArg = {
  connection: { ...string, description: 'A configured connection ID or its credential name from atlassian_connections.' },
}
const pageArgs = { offset: integer, limit: integer }
const jiraFields = 'summary,status,issuetype,assignee,project,parent,subtasks,issuelinks,description,updated,components,timetracking,timeoriginalestimate'

function pagination(args, max = 100) {
  const startAt = args.offset ?? 0
  const maxResults = args.limit ?? 30
  if (!Number.isInteger(startAt) || startAt < 0 || !Number.isInteger(maxResults) || maxResults < 1 || maxResults > max) {
    throw new Error(`Use a nonnegative offset and a limit from 1 to ${max}.`)
  }
  return { startAt, maxResults }
}

function compactIssue(issue) {
  const fields = issue.fields ?? {}
  return { key: issue.key, summary: fields.summary ?? '', status: fields.status?.name ?? null,
    type: fields.issuetype?.name ?? null, parent: fields.parent?.key ?? null,
    assignee: fields.assignee?.displayName ?? null, updated: fields.updated ?? null }
}

function checkSearchPage(data, collection) {
  const rows = data?.[collection]
  if (!Array.isArray(rows) || !Number.isSafeInteger(data.total) || data.total < 0 ||
      !Number.isSafeInteger(data.startAt) || data.startAt < 0) throw new Error('Invalid Jira search or comment page.')
  const end = data.startAt + rows.length
  if (end < data.total && !rows.length) throw new Error('Jira returned an incomplete page.')
  return { rows, nextOffset: end < data.total ? end : null }
}

function jqlCondition(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 6000) throw new Error('Enter a JQL filter of at most 6000 characters.')
  let quote
  let depth = 0
  let unquoted = ''
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (quote) {
      if (char === '\\') i++
      else if (char === quote) quote = undefined
      continue
    }
    if (char === '"' || char === "'") quote = char
    else {
      unquoted += char
      if (char === '(') depth++
      if (char === ')' && --depth < 0) throw new Error('The JQL filter has unbalanced parentheses.')
    }
  }
  if (quote || depth !== 0 || /\border\s+by\b/i.test(unquoted)) {
    throw new Error('Use a balanced JQL condition without ORDER BY.')
  }
  return value
}

export async function jiraSearch(call, connection, args) {
  const project = args.project === undefined ? null : checkKey(connection, args.project)
  const filters = [project ? `project = ${literal(project)}` : `project in (${connection.keys.map(literal).join(', ')})`]
  if (args.parent !== undefined) filters.push(`parent = ${literal(checkIssue(connection, args.parent))}`)
  if (args.text?.trim()) filters.push(`text ~ ${literal(args.text.trim())}`)
  if (args.jql !== undefined) filters.push(`(${jqlCondition(args.jql)})`)
  const data = await call('rest/api/2/search', { query: {
    jql: filters.join(' AND ') + ' ORDER BY key ASC', fields: 'summary,status,issuetype,assignee,parent,updated',
    ...pagination(args),
  } })
  const { rows, nextOffset } = checkSearchPage(data, 'issues')
  return { total: data.total, nextOffset, issues: rows.map(issue => {
    checkIssue(connection, issue.key)
    return { ...compactIssue(issue), url: `${connection.baseUrl}/browse/${issue.key}` }
  }) }
}

async function jiraComments(call, key, args) {
  const data = await call(`rest/api/2/issue/${key}/comment`, { query: pagination(args) })
  const { rows, nextOffset } = checkSearchPage(data, 'comments')
  return { total: data.total, nextOffset, comments: rows.map(comment => ({
    id: comment.id, author: comment.author?.displayName ?? null, created: comment.created ?? null,
    updated: comment.updated ?? null, body: comment.body ?? null,
  })) }
}

function childKeys(issue, linkType) {
  const fields = issue.fields
  const links = (fields.issuelinks ?? []).filter(link => link.type?.name === linkType && link.outwardIssue)
  return [...new Set([...(fields.subtasks ?? []).map(child => child.key), ...links.map(link => link.outwardIssue.key)])]
}

async function jiraTree(call, connection, args) {
  const { maxResults } = pagination(args)
  const queue = [{ key: checkIssue(connection, args.key), parent: null }]
  const scheduled = new Set([queue[0].key])
  const nodes = []
  while (nodes.length < maxResults && queue.length) {
    const item = queue.shift()
    const issue = await jiraIssue(call, connection, item.key, jiraFields.replace('description,', ''))
    const children = childKeys(issue, args.link_type)
      .filter(key => typeof key === 'string' && connection.keys.includes(key.split('-')[0]))
    for (const key of children) {
      if (scheduled.has(key)) continue
      scheduled.add(key)
      queue.push({ key, parent: issue.key })
    }
    nodes.push({ ...compactIssue(issue), url: `${connection.baseUrl}/browse/${issue.key}`, treeParent: item.parent, children,
      originalEstimateSeconds: issue.fields.timeoriginalestimate ?? null, components: issue.fields.components ?? [] })
  }
  return { nodes, complete: queue.length === 0, unvisited: queue.map(item => item.key) }
}

async function confluenceSearch(call, connection, args, exactTitle) {
  const spaces = args.space ? [checkKey(connection, args.space)] : connection.keys
  const clauses = ['type = page', `space in (${spaces.map(literal).join(', ')})`]
  if (args.text?.trim()) clauses.push(`${exactTitle ? 'title =' : 'text ~'} ${literal(args.text.trim())}`)
  const { startAt: start, maxResults: limit } = pagination(args)
  const data = await call('rest/api/content/search', { query: { cql: clauses.join(' AND '), start, limit, expand: 'space,version,ancestors' } })
  if (!Array.isArray(data?.results)) throw new Error('Unexpected Confluence search result.')
  return { nextOffset: data._links?.next ? start + data.results.length : null, pages: data.results.map(page => {
    checkKey(connection, page.space?.key)
    return { id: numericId(String(page.id)), title: page.title, space: page.space.key,
      url: `${connection.baseUrl}/pages/viewpage.action?pageId=${page.id}`,
      version: page.version?.number ?? null, ancestors: (page.ancestors ?? []).map(parent => String(parent.id)) }
  }) }
}

function snapshotPath(kind, id) {
  return `atlassian-snapshots/${kind}-${id}-${new Date().toISOString().replaceAll(':', '')}-${randomUUID()}.json`
}

// Body cursors are independent of comment and attachment pagination.
function previewValue(value, revision, args) {
  const start = args.body_offset ?? 0
  if (!Number.isSafeInteger(start) || start < 0 || start > (value?.length ?? 0))
    throw new Error('Invalid body_offset. Read the first page again.')
  if ((start || args.body_revision !== undefined) && args.body_revision !== revision)
    throw new Error('Missing or stale body_revision. Read the first page again.')
  if (typeof value !== 'string') return { value, truncated: false, nextBody: null }
  let end = Math.min(value.length, start + 48000)
  if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--
  const truncated = end < value.length
  return { value: value.slice(start, end), truncated,
    nextBody: truncated ? { body_offset: end, body_revision: revision } : null }
}

async function saveSnapshot(ctx, context, kind, id, data) {
  return saveWorkspaceFile(ctx, context.exec, context.cwd, snapshotPath(kind, id), JSON.stringify(data, null, 2) + '\n')
}

function ensureJiraFields(fields, creating) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length) {
    throw new Error('Provide the exact Jira fields to create or edit.')
  }
  const common = /^(summary|description|assignee|priority|components|labels|timetracking|fixVersions|customfield_\d+)$/
  if (Object.keys(fields).some(key => !common.test(key) && !(creating && ['project', 'issuetype', 'parent'].includes(key)))) {
    throw new Error('The Jira fields include an unsupported operation.')
  }
  if (fields.summary !== undefined && (typeof fields.summary !== 'string' || !fields.summary.trim() || fields.summary.length > 255)) {
    throw new Error('Provide a nonempty Jira summary of at most 255 characters.')
  }
  if (fields.description !== undefined && fields.description !== null && typeof fields.description !== 'string') {
    throw new Error('Provide the raw Jira Server/Data Center wiki description as text.')
  }
  return fields
}

function matchesField(expected, actual) {
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length &&
    expected.every((item, index) => matchesField(item, actual[index]))
  if (expected !== null && typeof expected === 'object') {
    return actual !== null && typeof actual === 'object' &&
      Object.entries(expected).every(([key, value]) => matchesField(value, actual[key]))
  }
  return isDeepStrictEqual(expected, actual)
}

async function verifyJiraFields(call, connection, key, fields) {
  const issue = await jiraIssue(call, connection, key)
  const unverifiedFields = Object.entries(fields).filter(([field, value]) => !matchesField(value, issue.fields[field])).map(([field]) => field)
  return { ...compactIssue(issue), revision: jiraVersion(issue), verified: unverifiedFields.length === 0, unverifiedFields }
}

async function findJiraDuplicate(call, connection, fields) {
  const project = checkKey(connection, fields.project?.key)
  const parent = fields.parent?.key ? checkIssue(connection, fields.parent.key) : null
  const comparable = Object.entries(fields).filter(([name]) => name !== 'project' && name !== 'parent')
  const selectedFields = [...comparable.map(([name]) => name), 'parent'].join(',')
  const query = [`project = ${literal(project)}`]
  if (parent) query.push(`parent = ${literal(parent)}`)
  else {
    // Issue creation at a project root can span thousands of issues. Narrow by
    // a summary phrase, then compare the actual summary and parent on the read.
    const words = fields.summary.match(/[\p{L}\p{N}]+/gu)
    if (words?.length) query.push(`summary ~ ${literal('"' + words.join(' ') + '"')}`)
  }
  let offset = 0
  for (let batch = 0; batch < 8; batch++) {
    const data = await call('rest/api/2/search', { query: {
      jql: query.join(' AND ') + ' ORDER BY key ASC', fields: selectedFields, startAt: offset, maxResults: 100,
    } })
    const { rows, nextOffset } = checkSearchPage(data, 'issues')
    const hit = rows.find(issue => issue.fields && (issue.fields.parent?.key ?? null) === parent
      && comparable.every(([name, expected]) => matchesField(expected, issue.fields[name])))
    if (hit) return checkIssue(connection, hit.key)
    if (nextOffset === null) return null
    offset = nextOffset
  }
  throw new Error('The duplicate check has too many results. Narrow the scope before creating an issue.')
}

export async function jiraWrite(context, args, approve) {
  const { call, connection } = context
  const creating = args.action === 'create'
  if (!creating && args.action !== 'edit') throw new Error('Choose create or edit.')
  const fields = ensureJiraFields(args.fields, creating)
  if (creating) {
    checkKey(connection, fields.project?.key)
    const parent = fields.parent ? checkIssue(connection, fields.parent.key) : null
    if (parent && parent.split('-')[0] !== fields.project.key) {
      throw new Error('A native child must belong to the same Jira project as its parent.')
    }
    if (typeof fields.summary !== 'string' || !fields.issuetype?.id && !fields.issuetype?.name) {
      throw new Error('Creation needs a summary, project and issue type.')
    }
    const existing = await findJiraDuplicate(call, connection, fields)
    if (existing) return { state: 'duplicate', key: existing }
    if (parent) await jiraIssue(call, connection, parent, 'summary,issuetype')
    await approve('POST', '/rest/api/2/issue', { fields })
    const afterApproval = await findJiraDuplicate(call, connection, fields)
    if (afterApproval) return { state: 'duplicate', key: afterApproval }
    if (parent) await jiraIssue(call, connection, parent, 'summary,issuetype')
    let key
    try {
      const issue = await call('rest/api/2/issue', { method: 'POST', body: { fields } })
      key = checkIssue(connection, issue?.key)
    } catch (error) {
      if (error.status || error instanceof AtlassianCredentialError) throw error
      const found = await findJiraDuplicate(call, connection, fields).catch(() => null)
      return { state: 'unknown', connection: connection.id, operation: 'jira.create', object: fields.summary,
        possibleKey: found, verification: { tool: 'jira_search', args: { project: fields.project.key } },
        message: 'Jira creation was not confirmed. Inspect before retrying.' }
    }
    return verifyWrite(() => verifyJiraFields(call, connection, key, fields), { key, connection: connection.id, operation: 'jira.create', object: key })
  }

  const key = checkIssue(connection, args.key)
  const read = () => jiraIssue(call, connection, key)
  const before = await read()
  if (jiraVersion(before) !== args.expected_revision) throw new Error('Jira changed. Read the ticket again before editing.')
  await approve('PUT', `/rest/api/2/issue/${key}`, { fields })
  if (jiraVersion(await read()) !== args.expected_revision) throw new Error('Jira changed during confirmation. Prepare a fresh edit.')
  return updateAndVerify(() => call(`rest/api/2/issue/${key}`, { method: 'PUT', body: { fields } }),
    () => verifyJiraFields(call, connection, key, fields), { key, connection: connection.id, operation: 'jira.edit', object: key })
}

async function verifyWrite(read, target, uncertainty = false) {
  const context = {
    ...(target.connection === undefined ? {} : { connection: target.connection }),
    ...(target.operation === undefined ? {} : { operation: target.operation }),
    ...(target.object === undefined ? {} : { object: target.object }),
  }
  const verification = target.operation?.startsWith('jira.')
    ? { tool: 'jira_get_issue', args: { key: target.key ?? target.object } }
    : target.operation?.startsWith('confluence.')
      ? { tool: 'confluence_get_page', args: { page_id: target.pageId ?? target.object } }
      : undefined
  const result = await read().catch(() => null)
  if (result?.verified) return { ...result, ...context, state: 'verified', ...(uncertainty ? { recoveredByRead: true } : {}) }
  return {
    ...target, ...result, ...context, state: 'unverified',
    ...(verification === undefined ? {} : { verification }),
    message: 'The final state needs inspection before any retry. Read the object again to verify the result.',
  }
}

async function updateAndVerify(write, read, target) {
  try { await write() }
  catch (error) {
    if (!(error instanceof UncertainWrite)) throw error
    return verifyWrite(read, target, true)
  }
  return verifyWrite(read, target)
}

async function transitions(call, key) {
  const data = await call(`rest/api/2/issue/${key}/transitions`)
  if (!Array.isArray(data?.transitions)) throw new Error('Unexpected Jira transition data.')
  return data.transitions.map(item => ({ id: String(item.id), name: item.name, status: item.to?.name ?? null,
    statusId: item.to?.id === undefined ? null : String(item.to.id) }))
}

async function jiraTransition(context, args, approve) {
  const { call, connection } = context
  const key = checkIssue(connection, args.key)
  const transitionId = numericId(args.transition_id)
  const read = () => jiraIssue(call, connection, key, jiraFields)
  const before = await read()
  if (jiraVersion(before) !== args.expected_revision) throw new Error('Jira changed. Read the issue and available transitions again.')
  const target = (await transitions(call, key)).find(item => item.id === transitionId && item.statusId)
  if (!target) throw new Error('The transition is not available for this issue.')
  const path = `rest/api/2/issue/${key}/transitions`
  const body = { transition: { id: transitionId } }
  await approve('POST', '/' + path, body)
  if (jiraVersion(await read()) !== args.expected_revision) throw new Error('Jira changed during confirmation. Prepare a fresh transition.')
  return updateAndVerify(() => call(path, { method: 'POST', body }), async () => {
    const issue = await read()
    return { key, status: issue.fields.status?.name ?? null, verified: String(issue.fields.status?.id) === target.statusId }
  }, { key, connection: connection.id, operation: 'jira.transition', object: key })
}

async function jiraLink(context, args, approve) {
  const { call, connection } = context
  const inward = checkIssue(connection, args.inward_key)
  const outward = checkIssue(connection, args.outward_key)
  const type = args.link_type.trim()
  if (inward === outward || !type || type.length > 128) throw new Error('Enter two different issues and a valid Jira link type.')
  const exists = async () => {
    const issue = await jiraIssue(call, connection, inward, 'issuelinks')
    return (issue.fields.issuelinks ?? []).some(link => link.type?.name === type && link.outwardIssue?.key === outward)
  }
  const target = { inward, outward, linkType: type, connection: connection.id, operation: 'jira.link', object: inward + ' -> ' + outward }
  if (await exists()) return { ...target, state: 'already-linked', verified: true }
  await jiraIssue(call, connection, outward, 'summary')
  const body = { type: { name: type }, inwardIssue: { key: inward }, outwardIssue: { key: outward } }
  await approve('POST', '/rest/api/2/issueLink', body)
  if (await exists()) return { ...target, state: 'already-linked', verified: true }
  return updateAndVerify(() => call('rest/api/2/issueLink', { method: 'POST', body }),
    async () => ({ ...target, verified: await exists() }), target)
}

async function findPageByTitle(call, connection, space, title) {
  const { pages, nextOffset } = await confluenceSearch(call, connection, { space, text: title, limit: 100 }, true)
  if (nextOffset !== null) throw new Error('Unexpected number of matches for this page title.')
  return pages.find(page => page.title === title) ?? null
}

export async function confluenceWrite(context, args, storage, approve) {
  const { call, connection } = context
  if (!storage.trim()) throw new Error('The Confluence Storage draft is empty.')
  const body = { storage: { value: storage, representation: 'storage' } }
  const creating = args.action === 'create'
  if (!creating && args.action !== 'edit') throw new Error('Choose create or edit.')
  if (creating) {
    const space = checkKey(connection, args.space)
    const title = args.title?.trim()
    if (!title || title.length > 255) throw new Error('Provide a Confluence title of at most 255 characters.')
    const data = { type: 'page', title, space: { key: space }, body }
    if (args.parent_id !== undefined) {
      const parent = await confluencePage(call, connection, args.parent_id, 'space')
      if (parent.space.key !== space) throw new Error('The parent page belongs to another space.')
      data.ancestors = [{ id: args.parent_id }]
    }
    const duplicate = await findPageByTitle(call, connection, space, title)
    if (duplicate) return { state: 'duplicate', pageId: duplicate.id }
    await approve('POST', '/rest/api/content', data)
    const afterApproval = await findPageByTitle(call, connection, space, title)
    if (afterApproval) return { state: 'duplicate', pageId: afterApproval.id }
    let id
    try {
      const created = await call('rest/api/content', { method: 'POST', body: data })
      id = numericId(String(created?.id))
    } catch (error) {
      if (error.status || error instanceof AtlassianCredentialError) throw error
      const found = await findPageByTitle(call, connection, space, title).catch(() => null)
      return { state: 'unknown', connection: connection.id, operation: 'confluence.create', object: title, possiblePageId: found?.id ?? null, verification: { tool: 'confluence_get_page', args: { page_id: found?.id ?? null } }, message: 'Confluence creation was not confirmed. Inspect before retrying.' }
    }
    return verifyWrite(async () => {
      const saved = await confluencePage(call, connection, id)
      const actualParent = saved.ancestors?.at(-1)?.id
      return { pageId: id, version: pageVersion(saved), verified: saved.title === title && saved.space.key === space &&
        saved.body.storage.value === storage && (args.parent_id === undefined || String(actualParent) === args.parent_id) }
    }, { pageId: id, connection: connection.id, operation: 'confluence.create', object: title })
  }

  const id = numericId(args.page_id)
  const read = () => confluencePage(call, connection, id)
  const before = await read()
  const version = pageVersion(before)
  const matches = page => pageVersion(page) === args.expected_version &&
    sha256(page.body.storage.value) === args.expected_sha256
  if (!matches(before)) throw new Error('Confluence changed. Read a fresh snapshot before editing.')
  const title = args.title === undefined ? before.title : args.title.trim()
  if (!title || title.length > 255) throw new Error('Provide a Confluence title of at most 255 characters.')
  const data = { id, type: 'page', title, version: { number: version + 1 }, body }
  await approve('PUT', `/rest/api/content/${id}`, data)
  if (!matches(await read())) throw new Error('Confluence changed during confirmation. Prepare a fresh edit.')
  return updateAndVerify(() => call(`rest/api/content/${id}`, { method: 'PUT', body: data }), async () => {
    const saved = await read()
    const savedVersion = pageVersion(saved)
    return { pageId: id, version: savedVersion,
      verified: savedVersion === version + 1 && saved.title === title && saved.body.storage.value === storage }
  }, { pageId: id, connection: connection.id, operation: 'confluence.edit', object: id })
}

async function confirmedWrite(ctx, context, execute) {
  const { connection, exec } = context
  if (!connection.write) throw new Error('Remote writes are disabled for this connection.')
  const lockDirectory = join(dirname(configurationPath()), 'agents3-atlassian-locks')
  await mkdir(lockDirectory, { recursive: true })
  const lockKey = sha256(connection.kind + '\0' + new URL(connection.baseUrl).origin)
  const database = new DatabaseSync(join(lockDirectory, lockKey + '.sqlite'), { timeout: 0 })
  try {
    // SQLite retains the writer lock until this process closes the connection.
    // A second host sharing DSH_HOME cannot start a competing write.
    try { database.exec('BEGIN IMMEDIATE') }
    catch (error) {
      if (error.errcode === 5 || error.errcode === 6) throw new Error('A write is already in progress for this server.')
      throw new Error('Could not reserve the Atlassian write lock.')
    }
    return await execute(async (method, endpoint, body) => {
      const text = JSON.stringify(body, null, 2)
      if (text.length > 65536) throw new Error('This payload is too large for one reviewable operation.')
      const decision = await ctx.approval.request({
        agent: exec.agent, callId: exec.callId, toolName: exec.name, signal: exec.signal,
        reason: `${method} ${connection.baseUrl}${endpoint}\n\n${text}`,
      })
      if (decision !== 'allowed-once') throw new Error('The write was not approved. No remote change was sent.')
      exec.signal.throwIfAborted()
    })
  } finally {
    database.close()
  }
}

export function apply(ctx, config = {}) {
  registerAtlassianTools(ctx, config?.readOnly !== false)
}

export function registerAtlassianTools(ctx, readOnly, options = {}) {
  const credentialStore = options.credentialStore ?? ctx.get?.('agents3ProtectedCredentials')
  const presetOf = exec => ctx.get?.('agentPresets')?.presetForSession(exec.agent.session) ?? null
  const find = async exec => {
    const path = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const cwd = await realpath(path)
    return { cwd, rows: await configuredConnections(cwd, undefined, credentialStore, presetOf(exec)) }
  }
  const createCall = (connection, signal) => {
    const target = connection.credential
    const brokerFetcher = async (url, options) => {
      let result
      try {
        result = await credentialStore.request(target, {
          method: options.method ?? 'GET',
          url: String(url),
          body: options.body ?? null,
        }, signal)
      } catch (error) {
        if (credentialStore.isBrokerError(error)) {
          if (['network', 'redirect', 'response-too-large', 'outcome-unknown'].includes(error.code)) {
            if ((options.method ?? 'GET') === 'GET') throw new AtlassianCredentialError(error.message)
            throw new Error(error.message)
          }
          const formatted = credentialStore.formatError(target, error)
          throw new AtlassianCredentialError(formatted.message)
        }
        throw error
      }
      const body = result.status === 204 || result.status === 205 || result.status === 304 ||
        result.body === null || result.body === '' ? null : result.body
      return new Response(body, { status: result.status, headers: { 'content-type': 'application/json' } })
    }
    return createAtlassianClient(connection, signal, brokerFetcher)
  }
  const readTools = new Set(['jira_search', 'jira_get_issue', 'confluence_search', 'confluence_get_page'])
  if (options.includeReadTree === true) readTools.add('jira_tree')
  const tool = (kind, id, description, fields, required, execute) => {
    if (readOnly && !readTools.has(id)) return
    if (readOnly && Object.hasOwn(fields, 'snapshot')) {
      const { snapshot, attachment_id, ...readFields } = fields
      fields = readFields
      description = description.split(' Optionally save')[0].replace(' or save a dated local JSON snapshot', '')
    }
    return registerTool(ctx, id, description,
    { ...connectionArg, ...fields }, ['connection', ...required], async (args, exec) => {
      const { cwd, rows } = await find(exec)
      const candidates = rows.filter(row => row.kind === kind)
      let connection = candidates.find(row => row.id === args.connection)
      if (!connection) {
        const matches = candidates.filter(row => row.credential === args.connection)
        if (matches.length > 1) throw new Error('Multiple connections use this credential. Specify a connection ID from atlassian_connections.')
        connection = matches[0]
      }
      if (!connection) throw new Error('No matching connection. Check the active preset and use atlassian_connections.')
      if (!readTools.has(id) && id !== 'jira_tree') {
        const status = await credentialStore.status(connection.credential)
        if (!status.configured) throw new AtlassianCredentialError(status.instruction)
        if (!connection.write) throw new Error('В настройках подключения запрещена запись. Сохраните локальный черновик.')
        if (!status.writeEnabled) throw new AtlassianCredentialError(status.instruction)
      }
      const call = createCall(connection, exec.signal)
      return execute({ call, connection, cwd, exec }, readOnly ? { ...args, snapshot: false } : args)
    }, 300000)
  }

  const guides = ['PROCESS.md', 'FSD.md', 'FIGMA.md', 'REDESIGN.md', 'TICKETS.md']
  const templates = ['Coverage.md', 'DesignReview.md', 'Epic.md', 'Implementation.md', 'Questions.md',
    'RedesignParent.txt', 'RedesignSubtask.txt', 'Subtask.md']
  const files = [...guides, ...templates]
  registerTool(ctx, 'bpc_guide', 'Read an installed BPC workflow or ticket template by filename in any BPC folder.',
    { file: { type: 'string', enum: files } }, ['file'], async ({ file }, exec) => {
      if (presetOf(exec) !== 'bpc' || !files.includes(file)) throw Error('Select a BPC guide from the list.')
      const section = guides.includes(file) ? 'workflow' : 'templates'
      // DSH loads this package through a junction in the web profile.
      const path = join(await realpath(import.meta.dirname), '../../team/BPC-Workflow', section, file)
      return { file, text: await readFile(path, 'utf8') }
    })
  registerTool(ctx, 'atlassian_connections', 'Only use these vault connections. Never use shell, scripts or direct HTTP for Atlassian. List available Atlassian connections for the active preset and workspace.', {}, [], async (_args, exec) => {
    const { rows } = await find(exec)
    const connections = await Promise.all(rows.map(async ({ id, kind, keys, credential, write }) => {
      const status = await credentialStore.status(credential)
      const reason = !status.configured ? status.state : readOnly ? 'preset-read-only'
        : !write ? 'connection-read-only' : !status.writeEnabled ? 'vault-read-only' : null
      const instruction = readOnly && status.configured ? 'В этом пресете доступно только чтение.'
        : !write && status.configured ? 'Запись запрещена настройками подключения.' : status.instruction
      return {
        id, kind, keys, credential, write: !reason,
        ...(reason ? { writeBlockedBy: reason, credentialInstruction: instruction } : {}),
        credentialSource: status.source,
        credentialPresent: status.configured,
        credentialState: status.state,
      }
    }))
    return { connections, ...(!rows.length ? { instruction: 'Нет доступных подключений БПЦ. Проверьте проект, пресет и «Ключи → БПЦ». Не запускайте скрипты.' } : {}) }
  })
  tool('jira', 'jira_search', 'Find Jira issues by project, native parent, text or a JQL condition (without ORDER BY) within configured projects.', {
    project: string, parent: string, text: string, jql: string, ...pageArgs,
  }, [], ({ call, connection }, args) => jiraSearch(call, connection, args))
  tool('jira', 'jira_get_issue', 'Read raw Jira fields and get an edit revision. For long descriptions pass nextBody fields back with the same key until null. Optionally include comments or save a dated local JSON snapshot.', {
    key: string, body_offset: integer, body_revision: string, comments: boolean, transitions: boolean, snapshot: boolean, ...pageArgs,
  }, ['key'], async (context, args) => {
    const { call, connection } = context
    const issue = await jiraIssue(call, connection, args.key)
    const comments = args.comments ? await jiraComments(call, issue.key, args) : null
    const availableTransitions = args.transitions ? await transitions(call, issue.key) : null
    const revision = jiraVersion(issue)
    const url = `${connection.baseUrl}/browse/${issue.key}`
    const description = previewValue(issue.fields.description ?? null, revision, args)
    const capture = { capturedAt: new Date().toISOString(), issue, url, revision, comments }
    const snapshot = args.snapshot ? await saveSnapshot(ctx, context, 'jira', issue.key, capture) : null
    const fields = Object.fromEntries(jiraFields.split(',').filter(key => key in issue.fields).map(key => [key, issue.fields[key]]))
    return { ...compactIssue(issue), url, revision, fields: { ...fields, description: description.value },
      descriptionTruncated: description.truncated, nextBody: description.nextBody, comments, transitions: availableTransitions, snapshot, capturedAt: capture.capturedAt }
  })
  tool('jira', 'jira_tree', 'Read a bounded tree of native subtasks and optional children via a named outward Jira issue link (such as Parent).', {
    key: string, link_type: string, limit: integer,
  }, ['key'], (context, args) => jiraTree(context.call, context.connection, args))
  tool('jira', 'jira_write_issue', 'Create or edit one Jira issue. Show the exact proposed fields first. DSH asks for one-shot approval before the write. Edits require the latest revision.', {
    action: { type: 'string', enum: ['create', 'edit'] }, key: string, expected_revision: string, fields: object,
  }, ['action', 'fields'], (context, args) => confirmedWrite(ctx, context, approve => jiraWrite(context, args, approve)))
  tool('jira', 'jira_transition_issue', 'Apply an available Jira transition after one-shot confirmation and verify the resulting status.', {
    key: string, transition_id: string, expected_revision: string,
  }, ['key', 'transition_id', 'expected_revision'], (context, args) =>
    confirmedWrite(ctx, context, approve => jiraTransition(context, args, approve)))
  tool('jira', 'jira_link_issues', 'Add one directional Jira issue link after one-shot confirmation. Verify the exact direction.', {
    inward_key: string, outward_key: string, link_type: string,
  }, ['inward_key', 'outward_key', 'link_type'], (context, args) =>
    confirmedWrite(ctx, context, approve => jiraLink(context, args, approve)))

  tool('confluence', 'confluence_search', 'Search for Confluence pages within configured spaces.', {
    space: string, text: string, ...pageArgs,
  }, [], (context, args) => confluenceSearch(context.call, context.connection, args))
  tool('confluence', 'confluence_get_page', 'Read native Confluence Storage XML, version and hash. Pass nextBody fields back with the same page_id until null. Optionally save a dated exact snapshot with the attachment manifest. Set attachment_id to save one attachment from this manifest page locally through the vault.', {
    page_id: string, body_offset: integer, body_revision: string, snapshot: boolean, attachments: boolean, attachment_id: string, ...pageArgs,
  }, ['page_id'], async (context, args) => {
    const { call, connection } = context
    const page = await confluencePage(call, connection, args.page_id)
    const version = pageVersion(page)
    const hash = sha256(page.body.storage.value)
    const storage = previewValue(page.body.storage.value, `${page.id}:${version}:${hash}`, args)
    const url = `${connection.baseUrl}/pages/viewpage.action?pageId=${page.id}`
    const { startAt: start, maxResults: limit } = pagination(args)
    let attachments = null
    if (args.attachments || args.snapshot || args.attachment_id !== undefined) {
      const data = await call(`rest/api/content/${page.id}/child/attachment`, { query: { start, limit } })
      if (!Array.isArray(data?.results)) throw new Error('Unexpected Confluence attachment manifest.')
      attachments = { items: data.results.map(item => ({ id: String(item.id), title: item.title,
        mediaType: item.metadata?.mediaType ?? null, downloadPath: item._links?.download ?? null })),
        nextOffset: data._links?.next ? start + data.results.length : null }
    }
    if (args.attachment_id !== undefined) {
      if (readOnly) throw new Error('Saving attachments is disabled in this preset.')
      const item = attachments.items.find(row => row.id === numericId(args.attachment_id))
      if (!item || typeof item.downloadPath !== 'string') throw new Error('Select an attachment on this manifest page.')
      const url = new URL(item.downloadPath, connection.baseUrl)
      const prefix = '/download/attachments/' + numericId(String(page.id)) + '/'
      if (url.origin !== connection.baseUrl || url.username || url.password || !url.pathname.startsWith(prefix) ||
          decodeURIComponent(url.pathname.slice(prefix.length)) !== item.title) throw new Error('Unexpected attachment link.')
      const result = await credentialStore.request(connection.credential, { method: 'GET', url: url.href }, context.exec.signal)
      if (result.status !== 200 || result.encoding !== 'base64' || typeof result.bodyBase64 !== 'string')
        throw new Error('Attachment download failed (HTTP ' + result.status + ').')
      const ext = /\.(png|jpe?g|gif|webp|pdf|docx|xlsx|pptx|txt|csv)$/i.exec(item.title)?.[0] ?? '.bin'
      const path = 'atlassian-snapshots/attachment-' + item.id + '-' + randomUUID() + ext
      item.savedPath = await saveWorkspaceFile(ctx, context.exec, context.cwd, path, Buffer.from(result.bodyBase64, 'base64'))
    }
    const capture = { pageId: String(page.id), title: page.title, space: page.space.key, url, version, sha256: hash,
      ancestors: (page.ancestors ?? []).map(parent => String(parent.id)), attachments, capturedAt: new Date().toISOString() }
    const snapshot = args.snapshot ? await saveSnapshot(ctx, context, 'confluence', page.id,
      { ...capture, storage: page.body.storage.value }) : null
    return { ...capture, storage: storage.value, storageTruncated: storage.truncated, nextBody: storage.nextBody, snapshot }
  })
  tool('confluence', 'confluence_publish', 'Create or edit a Confluence page from a complete local UTF-8 Storage draft. Edits require the last version and hash. Show the exact change before approval.', {
    action: { type: 'string', enum: ['create', 'edit'] }, draft_path: string, page_id: string,
    expected_version: integer, expected_sha256: string, title: string, space: string, parent_id: string,
  }, ['action', 'draft_path'], (context, args) => confirmedWrite(ctx, context, async approve => {
    const data = await readWorkspaceFile(ctx, context.exec, context.cwd, args.draft_path, 256 * 1024)
    const storage = new TextDecoder('utf-8', { fatal: true }).decode(data)
    return confluenceWrite(context, args, storage, approve)
  }))
}
