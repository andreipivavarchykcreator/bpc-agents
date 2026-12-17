import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  AtlassianCredentialError, UncertainWrite, createAtlassianClient, workspaceConnections,
} from '../plugins/atlassian/atlassian-client.js'
import { createProtectedCredentialStore, defaultProtectedCredentialStore } from '../plugins/bpc-credentials/atlassian-credentials.js'
import { createBrokerClient } from '../plugins/bpc-credentials/bpc-credential-broker-client.js'
import { createBrokerService } from '../plugins/bpc-credentials/bpc-credential-broker-service.js'
import { decryptVaultDocument, encryptVaultDocument } from '../plugins/bpc-credentials/bpc-credential-vault.js'
import { registerAtlassianTools } from '../plugins/atlassian/atlassian-tools.js'
import { readinessRows } from '../plugins/presets/preset-readiness.js'

const exec = { agent: { session: {} }, signal: new AbortController().signal, name: 'jira_get_issue', callId: 'test' }
const issue = (summary = 'Sample', description = 'Draft') => ({
  key: 'DEMO-17',
  fields: {
    summary, description, status: { id: '1', name: 'Open' }, issuetype: { id: '1', name: 'Task' },
    updated: '2026-12-15T10:00:00Z',
  },
})
const jiraConnection = (overrides = {}) => ({
  id: 'bpc-jira', kind: 'jira', baseUrl: 'https://jira.example.invalid', credential: 'BPC_JIRA',
  projects: ['DEMO'], write: false, ...overrides,
})
const confluenceConnection = (overrides = {}) => ({
  id: 'bpc-confluence', kind: 'confluence', baseUrl: 'https://confluence.example.invalid',
  credential: 'BPC_CONFLUENCE', spaces: ['Sandbox'], write: false, ...overrides,
})

async function tempHome(t) {
  const home = await mkdtemp(join(tmpdir(), 'agents3-bpc-credentials-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  })
  return home
}

async function writeConfig(home, connections) {
  const cwd = await realpath(home)
  await writeFile(join(home, 'agents3-atlassian.json'), JSON.stringify({
    connections: connections.map(row => ({ workspace: cwd, ...row })),
  }))
  return cwd
}

async function startBroker(t, home, { secrets, fetcher, token = 'test-broker-token' }) {
  const service = createBrokerService({ secrets, token, fetcher })
  const address = await service.listen()
  t.after(() => service.close())
  await writeFile(join(home, 'bpc-credential-broker.json'), JSON.stringify({
    version: 1, port: address.port, token, pid: process.pid, startedAt: new Date().toISOString(),
  }))
  return { address, token, service }
}

function toolContext({ cwd, store, fetcher, preset = 'bpc', resolve = async () => ({ value: 'generic-fallback' }) }) {
  const tools = new Map()
  const genericCalls = []
  registerAtlassianTools({
    get: key => key === 'agentPresets' ? { presetForSession: () => preset } : undefined,
    tools: { register: tool => tools.set(tool.name, tool) },
    workingDirectory: { ensure: async () => cwd },
    credentials: {
      resolve: async name => {
        genericCalls.push(name)
        return resolve(name)
      },
    },
    approval: { request: async () => 'rejected' },
  }, false, { credentialStore: store, fetcher })
  return { tools, genericCalls }
}

test('protected Atlassian credentials pin their origin and resource while generic connections keep their scope', async t => {
  const home = await tempHome(t)
  const file = join(home, 'agents3-atlassian.json')
  const cwd = await realpath(home)
  const writeLocal = connections => writeFile(file, JSON.stringify({
    connections: connections.map(row => ({ workspace: cwd, ...row })),
  }))

  await writeLocal([jiraConnection({ projects: ['DEMO', 'ANOTHER'] }), confluenceConnection({ spaces: ['Sandbox', 'OTHER'] })])
  let result = await workspaceConnections(cwd, file, defaultProtectedCredentialStore)
  assert.deepEqual(result.connections.map(row => [row.id, row.keys]), [
    ['bpc-jira', ['DEMO']], ['bpc-confluence', ['Sandbox']],
  ])

  await writeLocal([jiraConnection({ baseUrl: 'https://jira.example.invalid.evil.test' })])
  await assert.rejects(workspaceConnections(cwd, file, defaultProtectedCredentialStore), /fixed server/)
  await writeLocal([jiraConnection({ baseUrl: 'https://jira.example.invalid/other' })])
  await assert.rejects(workspaceConnections(cwd, file, defaultProtectedCredentialStore), /fixed server/)
  await writeLocal([jiraConnection({ kind: 'confluence', spaces: ['DEMO'] })])
  await assert.rejects(workspaceConnections(cwd, file, defaultProtectedCredentialStore), /fixed server/)
  await writeLocal([jiraConnection({ projects: ['ANOTHER'] })])
  await assert.rejects(workspaceConnections(cwd, file, defaultProtectedCredentialStore), /bound project or space/)
  await writeLocal([confluenceConnection({ baseUrl: 'https://confluence.example.invalid.evil.test' })])
  await assert.rejects(workspaceConnections(cwd, file, defaultProtectedCredentialStore), /fixed server/)

  await writeLocal([jiraConnection({ id: 'generic', baseUrl: 'https://jira.example.test/path', credential: 'GENERIC_PAT', projects: ['DEV', 'OPS'] })])
  result = await workspaceConnections(cwd, file, defaultProtectedCredentialStore)
  assert.equal(result.connections[0].baseUrl, 'https://jira.example.test/path')
  assert.deepEqual(result.connections[0].keys, ['DEV', 'OPS'])
})

test('the encrypted vault round-trips fake secrets and does not expose plaintext or the password', () => {
  const secrets = { BPC_JIRA: 'fake-jira-secret', BPC_CONFLUENCE: 'fake-confluence-secret' }
  const password = 'correct horse battery staple'
  const document = encryptVaultDocument(secrets, password)
  assert.equal(document.includes('fake-jira-secret'), false)
  assert.equal(document.includes('fake-confluence-secret'), false)
  assert.equal(document.includes(password), false)
  assert.deepEqual(decryptVaultDocument(document, password), secrets)
  assert.throws(() => decryptVaultDocument(document, 'wrong master password'), /incorrect or the credential vault is damaged/)
  const tampered = JSON.parse(document)
  tampered.ciphertext = Buffer.from('tampered').toString('base64')
  assert.throws(() => decryptVaultDocument(JSON.stringify(tampered), password), /incorrect or the credential vault is damaged/)
  assert.throws(() => encryptVaultDocument(secrets, 'short'), /at least 12/)
})

test('the broker serves sanitized status and fixed-origin requests with fake secrets', async t => {
  const home = await tempHome(t)
  const secret = 'fake-jira-pat-value'
  const calls = []
  const fetcher = async (url, options) => {
    calls.push({ url: String(url), options })
    return Response.json({ key: 'DEMO-17', fields: { description: 'echo ' + secret } })
  }
  const { address } = await startBroker(t, home, { secrets: { BPC_JIRA: secret }, fetcher })
  const client = createBrokerClient({ discoveryPath: join(home, 'bpc-credential-broker.json') })

  const status = await client.status()
  assert.deepEqual(status, { state: 'ready', writeEnabled: false, targets: { BPC_JIRA: true, BPC_CONFLUENCE: false } })
  assert.equal(JSON.stringify(status).includes(secret), false)

  const result = await client.request('BPC_JIRA', {
    method: 'GET', url: 'https://jira.example.invalid/rest/api/2/issue/DEMO-17', body: null,
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.includes('[redacted]'), true)
  assert.equal(result.body.includes(secret), false)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://jira.example.invalid/rest/api/2/issue/DEMO-17')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer ' + secret)
  assert.equal(calls[0].options.redirect, 'error')

  for (const url of [
    'https://jira.example.invalid.evil.test/rest/api/2/issue/DEMO-17',
    'http://jira.example.invalid/rest/api/2/issue/DEMO-17',
    'https://jira.example.invalid/login',
  ]) {
    await assert.rejects(client.request('BPC_JIRA', { url }), error => error.code === 'invalid-request')
  }
  await assert.rejects(client.request('BPC_JIRA', {
    method: 'DELETE', url: 'https://jira.example.invalid/rest/api/2/issue/DEMO-17',
  }), error => error.code === 'invalid-request')
  await assert.rejects(client.request('BPC_OTHER', {
    url: 'https://jira.example.invalid/rest/api/2/issue/DEMO-17',
  }), error => error.code === 'invalid-request')
  assert.equal(calls.length, 1)

  await assert.rejects(client.request('BPC_CONFLUENCE', {
    url: 'https://confluence.example.invalid/rest/api/content/123',
  }), error => error.code === 'missing-credential')
  assert.equal(calls.length, 1)

  const unauthorized = await fetch('http://127.0.0.1:' + address.port + '/status', {
    headers: { Authorization: 'Bearer wrong-token' },
  })
  assert.equal(unauthorized.status, 401)
  assert.equal((await unauthorized.text()).includes(secret), false)
})

test('the broker classifies server refusals, redirects and network failures without leaking the PAT', async t => {
  const home = await tempHome(t)
  const secret = 'fake-jira-pat-value'
  let mode = '401'
  const fetcher = async () => {
    if (mode === 'network') throw new Error('socket failed while sending ' + secret)
    if (mode === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://evil.example' } })
    if (mode === '403') return new Response(null, { status: 403 })
    return new Response(null, { status: 401 })
  }
  await startBroker(t, home, { secrets: { BPC_JIRA: secret }, fetcher })
  const client = createBrokerClient({ discoveryPath: join(home, 'bpc-credential-broker.json') })
  const request = { url: 'https://jira.example.invalid/rest/api/2/issue/DEMO-17' }

  for (const status of [401, 403]) {
    mode = String(status)
    const result = await client.request('BPC_JIRA', request)
    assert.deepEqual(result, { status, body: null })
    assert.equal(JSON.stringify(result).includes(secret), false)
  }
  mode = 'redirect'
  await assert.rejects(client.request('BPC_JIRA', request), error => {
    assert.equal(error.code, 'redirect')
    assert.equal(error.message.includes(secret), false)
    return true
  })
  mode = 'network'
  await assert.rejects(client.request('BPC_JIRA', request), error => {
    assert.equal(error.code, 'network')
    assert.equal(error.message.includes(secret), false)
    return true
  })
})

test('BPC uses the same protected broker from a different folder and keeps fake PATs out of results', async t => {
  const home = await tempHome(t)
  const cwd = await realpath(tmpdir())
  await writeConfig(home, [
    jiraConnection({ projects: ['DEMO', 'ANOTHER'], write: true }),
    confluenceConnection({ write: true }),
  ])
  const jiraSecret = 'fake-jira-pat-value'
  const confluenceSecret = 'fake-confluence-pat-value'
  const upstream = []
  const fetcher = async (url, options) => {
    upstream.push({ url: String(url), options })
    if (String(url).startsWith('https://jira.example.invalid/')) {
      return Response.json(issue('DEMO-17', 'contains ' + jiraSecret))
    }
    if (String(url).startsWith('https://confluence.example.invalid/')) {
      return Response.json({
        id: '123', type: 'page', title: 'FSD Analysys & Estimations', space: { key: 'Sandbox' },
        version: { number: 7 }, body: { storage: { value: '<p>' + confluenceSecret + '</p>' } }, ancestors: [],
      })
    }
    throw new Error('unexpected destination')
  }
  await startBroker(t, home, {
    secrets: { BPC_JIRA: jiraSecret, BPC_CONFLUENCE: confluenceSecret }, fetcher,
  })
  const store = createProtectedCredentialStore({
    broker: createBrokerClient({ discoveryPath: join(home, 'bpc-credential-broker.json') }),
  })
  const { tools, genericCalls } = toolContext({
    cwd, store, fetcher: async () => {
      throw new Error('direct fetch must not be used for protected credentials')
    },
  })
  const jira = await tools.get('jira_get_issue').execute({ connection: 'bpc-jira', key: 'DEMO-17' }, exec)
  assert.equal(jira.key, 'DEMO-17')
  assert.equal(jira.fields.description, 'contains [redacted]')
  const page = await tools.get('confluence_get_page').execute({ connection: 'bpc-confluence', page_id: '123' }, exec)
  assert.equal(page.pageId, '123')
  assert.equal(page.storage, '<p>[redacted]</p>')
  const output = JSON.stringify({ jira, page })
  assert.equal(output.includes(jiraSecret), false)
  assert.equal(output.includes(confluenceSecret), false)
  assert.deepEqual(genericCalls, [])
  assert.equal(upstream.length, 2)
  assert.equal(upstream[0].options.headers.Authorization, 'Bearer ' + jiraSecret)
  assert.equal(upstream[1].options.headers.Authorization, 'Bearer ' + confluenceSecret)

  const listed = await tools.get('atlassian_connections').execute({}, exec)
  const jiraRow = listed.connections.find(row => row.id === 'bpc-jira')
  const confluenceRow = listed.connections.find(row => row.id === 'bpc-confluence')
  assert.deepEqual(jiraRow.keys, ['DEMO'])
  assert.equal(jiraRow.credentialSource, 'bpc-credential-broker')
  assert.equal(jiraRow.credentialPresent, true)
  assert.equal(jiraRow.credentialState, 'ready')
  assert.deepEqual(confluenceRow.keys, ['Sandbox'])
  assert.equal(confluenceRow.credentialPresent, true)
})

test('a missing broker or missing PAT fails clearly without a YAML or environment fallback', async t => {
  const home = await tempHome(t)
  const cwd = await writeConfig(home, [jiraConnection()])
  const previousEnvironment = process.env.BPC_JIRA
  process.env.BPC_JIRA = 'fake-env-fallback'
  t.after(() => {
    if (previousEnvironment === undefined) delete process.env.BPC_JIRA
    else process.env.BPC_JIRA = previousEnvironment
  })
  let fetches = 0
  const upstream = async () => {
    fetches++
    return Response.json(issue())
  }
  const store = createProtectedCredentialStore({
    broker: createBrokerClient({ discoveryPath: join(home, 'bpc-credential-broker.json') }),
  })
  const { tools, genericCalls } = toolContext({ cwd, store, fetcher: upstream })

  await assert.rejects(tools.get('jira_get_issue').execute({ connection: 'bpc-jira', key: 'DEMO-17' }, exec), error => {
    assert.ok(error instanceof AtlassianCredentialError)
    assert.match(error.message, /Хранилище BPC не запущено/)
    assert.match(error.message, /Ключи → БПЦ/)
    assert.equal(error.message.includes('fake-env-fallback'), false)
    return true
  })
  assert.equal(fetches, 0)
  assert.deepEqual(genericCalls, [])
  let listed = await tools.get('atlassian_connections').execute({}, exec)
  assert.equal(listed.connections[0].credentialPresent, false)
  assert.equal(listed.connections[0].credentialState, 'not-running')
  assert.match(listed.connections[0].credentialInstruction, /Ключи → БПЦ/)

  await startBroker(t, home, { secrets: { BPC_CONFLUENCE: 'fake-confluence' }, fetcher: upstream })
  await assert.rejects(tools.get('jira_get_issue').execute({ connection: 'bpc-jira', key: 'DEMO-17' }, exec), error => {
    assert.ok(error instanceof AtlassianCredentialError)
    assert.match(error.message, /PAT для BPC_JIRA не добавлен/)
    assert.match(error.message, /Добавить ключ/)
    return true
  })
  assert.equal(fetches, 0)
  assert.deepEqual(genericCalls, [])
  listed = await tools.get('atlassian_connections').execute({}, exec)
  assert.equal(listed.connections[0].credentialPresent, false)
  assert.equal(listed.connections[0].credentialState, 'missing')
  assert.match(listed.connections[0].credentialInstruction, /Добавить ключ/)
})

test('generic Atlassian credentials keep using the Harness credential store', async t => {
  const home = await tempHome(t)
  const cwd = await writeConfig(home, [{
    id: 'generic-jira', kind: 'jira', baseUrl: 'https://jira.example.test', credential: 'DEMO_PAT',
    projects: ['DEV'], write: false,
  }])
  let protectedCalls = 0
  const store = createProtectedCredentialStore({
    broker: {
      async status() {
        protectedCalls++
        return { state: 'ready', targets: {} }
      },
      async request() {
        protectedCalls++
        throw new Error('protected broker must not be used for generic credentials')
      },
    },
  })
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).origin, 'https://jira.example.test')
    assert.equal(options.headers.Authorization, 'Bearer generic-secret')
    return Response.json({
      key: 'DEV-1',
      fields: {
        summary: 'Generic', description: 'Draft', status: { name: 'Open' }, issuetype: { name: 'Task' },
        updated: '2026-01-01T00:00:00Z',
      },
    })
  }
  const { tools, genericCalls } = toolContext({
    cwd, store, fetcher,
    resolve: async name => {
      assert.equal(name, 'DEMO_PAT')
      return { value: 'generic-secret' }
    },
  })
  const result = await tools.get('jira_get_issue').execute({ connection: 'generic-jira', key: 'DEV-1' }, exec)
  assert.equal(result.key, 'DEV-1')
  assert.deepEqual(genericCalls, ['DEMO_PAT'])
  assert.equal(protectedCalls, 0)
})

test('the host broker transport omits Authorization and keeps uncertain writes uncertain', async () => {
  const signal = new AbortController().signal
  let requests = 0
  const call = createAtlassianClient({ kind: 'jira', baseUrl: 'https://jira.example.test', keys: ['DEV'] },
    null, signal, async (_url, options) => {
      requests++
      assert.equal(Object.hasOwn(options.headers, 'Authorization'), false)
      return Response.json({ ok: true })
    })
  assert.deepEqual(await call('rest/api/2/issue/DEV-1'), { ok: true })
  assert.equal(requests, 1)
  const write = createAtlassianClient({ kind: 'jira', baseUrl: 'https://jira.example.test', keys: ['DEV'] },
    null, signal, async () => {
      throw new Error('network down')
    })
  await assert.rejects(write('rest/api/2/issue/DEV-1', { method: 'PUT', body: { fields: {} } }), UncertainWrite)
})

test('readiness names missing protected credentials and the BPC broker instruction', () => {
  const rows = readinessRows({
    connections: { total: 2, missing: 2, instruction: 'Ключи → БПЦ', protectedMissing: ['BPC_JIRA', 'BPC_CONFLUENCE'] },
    model: { provider: 'p', model: 'm' },
  })
  const label = rows.find(row => row.id === 'connections').label
  assert.match(label, /BPC_JIRA, BPC_CONFLUENCE/)
  assert.match(label, /Ключи → БПЦ/)
  assert.doesNotMatch(label, /Windows Credential Manager/)
})

test('BPC follows the session preset, leaves generic connections local and rejects unlisted guide paths', async t => {
  const home = await tempHome(t)
  const cwd = await realpath(tmpdir())
  const store = defaultProtectedCredentialStore
  await writeConfig(home, [jiraConnection(), confluenceConnection(),
    jiraConnection({ id: 'local', credential: 'LOCAL_PAT' })])
  const list = async preset => {
    const { tools } = toolContext({ cwd, store, preset })
    const data = await tools.get('atlassian_connections').execute({ preset: 'bpc' }, exec)
    return data.connections.map(c => c.id)
  }
  assert.deepEqual(await list('bpc'), ['bpc-jira', 'bpc-confluence'])
  assert.deepEqual(await list('standard'), [])
  assert.deepEqual(await list(null), [])
  const { tools } = toolContext({ cwd, store })
  const guide = file => tools.get('bpc_guide').execute({ file }, exec)
  assert.match((await guide('RedesignParent.txt')).text, /Errors and notifications/)
  await assert.rejects(guide('../site.json'), /Select a BPC guide/)
  const other = toolContext({ cwd, store, preset: 'standard' })
  await assert.rejects(other.tools.get('bpc_guide').execute({ file: 'FSD.md' }, exec), /Select a BPC guide/)
  await writeConfig(home, [jiraConnection({ baseUrl: 'https://other.example.invalid' })])
  await assert.rejects(list('bpc'), /fixed server/)
  await writeConfig(home, [confluenceConnection({ spaces: ['Other'] })])
  await assert.rejects(list('bpc'), /bound project or space/)
})
