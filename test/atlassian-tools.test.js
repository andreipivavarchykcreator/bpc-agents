import assert from 'node:assert/strict'
import { mkdtemp, realpath, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createAtlassianClient, jiraVersion, sha256, UncertainWrite } from '../plugins/atlassian/atlassian-client.js'
import { apply as atlassianTools, confluenceWrite, jiraSearch, jiraWrite } from '../plugins/atlassian/atlassian-tools.js'

const controller = new AbortController()
const exec = { agent: { session: {} }, signal: controller.signal }
const jira = { kind: 'jira', baseUrl: 'https://jira.invalid', keys: ['DEV'] }
const confluence = { kind: 'confluence', baseUrl: 'https://confluence.invalid', keys: ['DOC'] }
const issue = description => ({ key: 'DEV-1', fields: { updated: '2026-11-22T10:00:00Z', summary: 'Draft', description } })

test('Jira search scopes JQL and refuses unbalanced filters and foreign targets', async () => {
  const call = async (_path, { query }) => {
    assert.equal(query.jql, 'project in ("DEV") AND (status = "Ready") ORDER BY key ASC')
    return { issues: [issue('Previous')], total: 1, startAt: 0 }
  }
  assert.equal((await jiraSearch(call, jira, { jql: 'status = "Ready"' })).issues[0].key, 'DEV-1')
  await assert.rejects(jiraSearch(call, jira, { jql: 'status = Open) OR (project = OTHER' }), /unbalanced/)
  await assert.rejects(jiraSearch(call, jira, { project: 'OTHER' }), /outside/)
})

test('Jira edit uses exact approved fields, rejects a stale read, and verifies after a timeout', async () => {
  const previous = issue('Previous')
  const args = { action: 'edit', key: 'DEV-1', expected_revision: jiraVersion(previous), fields: { description: 'Revised' } }
  let edited = false
  let reads = 0
  let approved = false
  const call = async (_path, { method } = {}) => {
    if (method === 'PUT') {
      assert.ok(approved)
      edited = true
      throw new UncertainWrite()
    }
    reads++
    return edited ? issue('Revised') : previous
  }
  const result = await jiraWrite({ call, connection: jira }, args, async (_method, path, payload) => {
    assert.equal(path, '/rest/api/2/issue/DEV-1')
    assert.deepEqual(payload, { fields: { description: 'Revised' } })
    approved = true
  })
  assert.equal(reads, 3)
  assert.equal(result.state, 'verified')
  assert.equal(result.recoveredByRead, true)
  await assert.rejects(jiraWrite({ call, connection: jira }, args, () => assert.fail()), /changed/)
})

test('Jira duplicate create does not request approval or post', async () => {
  const args = { action: 'create', fields: { project: { key: 'DEV' }, issuetype: { id: '1' }, summary: 'Draft' } }
  const result = await jiraWrite({ connection: jira, call: async (path, options) => {
    assert.equal(path, 'rest/api/2/search')
    assert.equal(options.method, undefined)
    const duplicate = issue('Previous')
    duplicate.fields.issuetype = { id: '1' }
    return { issues: [duplicate], total: 1, startAt: 0 }
  } }, args, () => assert.fail())
  assert.deepEqual(result, { state: 'duplicate', key: 'DEV-1' })
})

test('Jira native subtask create checks the parent before and after approval', async () => {
  const fields = { project: { key: 'DEV' }, parent: { key: 'DEV-1' }, issuetype: { name: 'Sub-task' }, summary: 'Child' }
  const events = []
  const call = async (path, options = {}) => {
    if (path.endsWith('/search')) return { startAt: 0, total: 0, issues: [] }
    if (path.endsWith('/DEV-1')) {
      events.push('parent GET')
      if (events.includes('approve')) throw new Error('Parent no longer available')
      return issue('Parent')
    }
    events.push(options.method)
    throw new Error('Unexpected request')
  }
  await assert.rejects(jiraWrite({ call, connection: jira }, { action: 'create', fields }, () => {
    events.push('approve')
  }), /Parent no longer available/)
  assert.deepEqual(events, ['parent GET', 'approve', 'parent GET'])
})

test('Confluence edit preserves the draft payload and aborts when the version changes after approval', async () => {
  const args = { action: 'edit', page_id: '12', expected_version: 7, expected_sha256: sha256('<p>Original</p>') }
  const draft = '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Revised</p></ac:rich-text-body></ac:structured-macro>'
  const page = (version, value) => ({ id: '12', type: 'page', title: 'Example', space: { key: 'DOC' },
    version: { number: version }, body: { storage: { value } } })
  let current = page(7, '<p>Original</p>')
  let writes = 0
  const call = async (_path, options) => {
    if (options.method === 'PUT') {
      writes++
      assert.deepEqual(options.body.body.storage, { value: draft, representation: 'storage' })
      current = page(8, draft)
      return null
    }
    return current
  }
  await assert.rejects(confluenceWrite({ call, connection: confluence }, args, draft,
    () => { current = page(8, '<p>Another editor</p>') }), /changed during confirmation/)
  assert.equal(writes, 0)
  current = page(7, '<p>Original</p>')
  const result = await confluenceWrite({ call, connection: confluence }, args, draft, async () => {})
  assert.equal(result.state, 'verified')
  assert.equal(result.version, 8)
  assert.equal(writes, 1)
})

test('HTTP transports pin credentials to the configured origin and classify mutation failures without retrying', async () => {
  let requests = 0
  const call = createAtlassianClient(jira, exec.signal, async (url, options) => {
    requests++
    assert.equal(url.origin, jira.baseUrl)
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, undefined)
    return new Response(null, { status: 503 })
  })
  await assert.rejects(call('rest/api/2/issue', { method: 'POST', body: {} }), UncertainWrite)
  assert.equal(requests, 1)
})

test('Atlassian tools expose read and guarded write operations as scoped registrations', () => {
  const names = new Set()
  atlassianTools({ tools: { register: tool => names.add(tool.name) } }, { readOnly: false })
  for (const name of ['jira_tree', 'jira_write_issue', 'jira_transition_issue', 'jira_link_issues',
    'confluence_get_page', 'confluence_publish']) assert.ok(names.has(name), name)
})

test('Atlassian readOnly config registers only the read-only tool set', () => {
  const names = new Set()
  atlassianTools({ tools: { register: tool => names.add(tool.name) } }, { readOnly: true })
  for (const name of ['jira_search', 'jira_get_issue', 'confluence_search', 'confluence_get_page', 'atlassian_connections']) {
    assert.ok(names.has(name), name)
  }
  for (const name of ['jira_tree', 'jira_write_issue', 'jira_transition_issue', 'jira_link_issues', 'confluence_publish']) {
    assert.ok(!names.has(name), name)
  }
})

test('The registered write waits for the human and never posts a rejected change', async t => {
  const home = await mkdtemp(join(tmpdir(), 'agents3-atlassian-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await rm(home, { recursive: true, force: true })
  })
  const cwd = await realpath(home)
  await writeFile(join(home, 'agents3-atlassian.json'), JSON.stringify({ connections: [
    { id: 'demo', kind: 'jira', baseUrl: jira.baseUrl, workspace: cwd, credential: 'BPC_JIRA', write: true, projects: ['DEV'] },
  ] }))
  const tools = new Map()
  const calls = []
  const resolved = []
  const previous = issue('Before')
  const store = {
    spec: key => key === 'BPC_JIRA',
    bind: row => row.keys,
    status: async () => ({ configured: true, writeEnabled: true, state: 'ready', source: 'broker' }),
    request: async (_key, options) => {
      calls.push(options.method)
      return { status: 200, body: JSON.stringify(previous) }
    },
  }
  let releaseApproval
  let signalApproval
  const waiting = new Promise(resolve => { signalApproval = resolve })
  const decision = new Promise(resolve => { releaseApproval = resolve })
  atlassianTools({
    get: key => key === 'agents3ProtectedCredentials' ? store
      : key === 'agentPresets' ? { presetForSession: () => 'bpc' } : undefined,
    tools: { register: tool => tools.set(tool.name, tool) },
    workingDirectory: { ensure: async () => cwd },
    credentials: { resolve: async name => {
      resolved.push(name)
      return { value: 'fake-secret' }
    } },
    approval: { request: async request => {
      assert.match(request.reason, /PUT https:\/\/jira\.invalid\/rest\/api\/2\/issue\/DEV-1/)
      assert.match(request.reason, /"description": "After"/)
      assert.doesNotMatch(request.reason, /fake-secret/)
      signalApproval()
      return decision
    } },
  }, { readOnly: false })
  const args = {
    connection: 'BPC_JIRA', action: 'edit', key: previous.key, expected_revision: jiraVersion(previous),
    fields: { description: 'After' },
  }
  const write = tools.get('jira_write_issue')
  assert.deepEqual(await tools.get('atlassian_connections').execute({}, exec), {
    connections: [{ id: 'demo', kind: 'jira', keys: ['DEV'], credential: 'BPC_JIRA', write: true,
      credentialPresent: true, credentialSource: 'broker', credentialState: 'ready' }],
  })
  await assert.rejects(write.execute({ ...args, connection: 'OTHER_PAT' }, exec), /No matching connection/)
  const first = assert.rejects(write.execute(args, { ...exec, name: 'jira_write_issue', callId: 'test' }), /not approved/)
  try {
    await Promise.race([waiting, first])
    await assert.rejects(write.execute({ ...args, connection: 'demo' },
      { ...exec, name: 'jira_write_issue', callId: 'concurrent' }), /already in progress/)
  } finally {
    releaseApproval('rejected')
  }
  await first
  assert.deepEqual(calls, ['GET'])
  assert.deepEqual(resolved, [])
})
