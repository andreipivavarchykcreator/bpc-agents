import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBrokerService } from '../plugins/bpc-credentials/bpc-credential-broker-service.js'
import { createBrokerClient } from '../plugins/bpc-credentials/bpc-credential-broker-client.js'
import { registerAtlassianTools, apply } from '../plugins/atlassian/atlassian-tools.js'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function helper(t, options) {
  const token = 'sample-session'
  const server = createBrokerService({
    secrets: { BPC_JIRA: 'fixture-jira', BPC_CONFLUENCE: 'fixture-sandbox' }, token, ...options,
  })
  const { port } = await server.listen()
  t.after(() => server.close())
  return createBrokerClient({ readFile: async () => JSON.stringify({ port, token }) })
}
const issue = { url: 'https://jira.example.invalid/rest/api/2/issue/DEMO-1', method: 'PUT',
  body: JSON.stringify({ fields: { summary: 'fixture' } }) }
const page = { url: 'https://confluence.example.invalid/rest/api/content/12', method: 'PUT',
  body: JSON.stringify({ id: '12', type: 'page', title: 'fixture' }) }

test('a read-only helper denies a valid update and unrelated resources without calling upstream', async t => {
  let count = 0
  const broker = await helper(t, { fetcher: () => { count++ } })
  for (const payload of [issue, { url: issue.url.replace('DEMO', 'OTHER') }, { url: 'https://jira.example.invalid/rest/api/2/user' }])
    await assert.rejects(broker.request('BPC_JIRA', payload), { code: 'invalid-request' })
  assert.equal(count, 0)
})

test('each write requires a separate decision and only a scoped change is sent', async t => {
  let approvals = 0
  const calls = []
  const broker = await helper(t, {
    authorizeWrite: async request => { assert.equal(request.body, issue.body); return ++approvals === 2 },
    fetcher: async url => { calls.push(url); return new Response(null, { status: 204 }) },
  })
  await assert.rejects(broker.request('BPC_JIRA', { ...issue, body: '{"fields":{"project":{"key":"OTHER"}}}' }),
    { code: 'invalid-request' })
  await assert.rejects(broker.request('BPC_JIRA', issue), { code: 'write-denied' })
  assert.equal((await broker.request('BPC_JIRA', issue)).status, 204)
  await assert.rejects(broker.request('BPC_JIRA', issue), { code: 'write-denied' })
  assert.deepEqual(calls, [issue.url])
})

test('Confluence checks the page space before sending edits or returning attachment lists', async t => {
  const calls = []
  const broker = await helper(t, {
    authorizeWrite: async () => true,
    fetcher: async (url, opts) => {
      calls.push([url, opts.method])
      return Response.json({ id: '12', type: 'page', space: { key: 'OTHER' } })
    },
  })
  for (const payload of [page, { url: page.url + '/child/attachment' },
    { url: 'https://confluence.example.invalid/download/attachments/12/file.png?version=1' }])
    await assert.rejects(broker.request('BPC_CONFLUENCE', payload), { code: 'invalid-request' })
  assert.deepEqual(calls, Array(3).fill([page.url + '?expand=space', 'GET']))
})

test('Confluence attachment downloads require a scoped page and return base64 through the broker', async t => {
  const secret = 'fixture-sandbox'
  const calls = []
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff])
  const downloadUrl = 'https://confluence.example.invalid/download/attachments/12/file.png?version=1'
  const broker = await helper(t, {
    fetcher: async (url, opts) => {
      calls.push({ url: String(url), opts })
      if (String(url).startsWith('https://confluence.example.invalid/rest/api/content/12?expand=space')) {
        return Response.json({ id: '12', type: 'page', space: { key: 'Sandbox' } })
      }
      if (String(url).startsWith('https://confluence.example.invalid/download/attachments/12/')) {
        return new Response(bytes, { status: 200, headers: { 'content-type': 'image/png' } })
      }
      throw new Error('unexpected destination ' + url)
    },
  })
  const result = await broker.request('BPC_CONFLUENCE', { url: downloadUrl })
  assert.equal(result.status, 200)
  assert.equal(result.encoding, 'base64')
  assert.equal(result.contentType, 'image/png')
  assert.deepEqual(Buffer.from(result.bodyBase64, 'base64'), bytes)
  assert.equal(result.body, null)
  assert.equal(JSON.stringify(result).includes(secret), false)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer ' + secret)
  assert.equal(calls[1].opts.headers.Authorization, 'Bearer ' + secret)
  assert.equal(calls[1].opts.headers.Accept, '*/*')
  assert.equal(calls[1].opts.headers.Authorization.includes(secret), true)
  for (const url of [
    'https://confluence.example.invalid/download/attachments/12/../other/file.png',
    'https://confluence.example.invalid/download/thumbnails/12/file.png',
    'https://confluence.example.invalid/download/attachments/0/file.png',
  ]) {
    await assert.rejects(broker.request('BPC_CONFLUENCE', { url }), { code: 'invalid-request' })
  }
})

test('missing policy never falls back to ordinary credentials', async t => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'a3-no-provider-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = tmp.path
  t.after(() => {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
  })
  writeFileSync(join(tmp.path, 'agents3-atlassian.json'), JSON.stringify({ connections: [{
    workspace: tmp.path, id: 'jira', credential: 'BPC_JIRA', baseUrl: 'https://jira.example.invalid', kind: 'jira', projects: ['DEMO'],
  }] }))
  const tools = new Map()
  registerAtlassianTools({ tools: { register: tool => tools.set(tool.name, tool) },
    workingDirectory: { ensure: () => tmp.path }, credentials: { resolve: () => assert.fail('Unexpected fallback') } }, true)
  await assert.rejects(tools.get('atlassian_connections').execute({}, { agent: {}, signal: AbortSignal.timeout(3000) }),
    /Protected credential provider is required/)
})

test('missing or malformed readOnly config does not enable writes', () => {
  for (const config of [undefined, {}, { readOnly: 'false' }, { readOnly: null }]) {
    const tools = []
    apply({ tools: { register: tool => tools.push(tool.name) } }, config)
    assert.deepEqual(tools.sort(), ['atlassian_connections', 'bpc_guide', 'confluence_get_page', 'confluence_search', 'jira_get_issue', 'jira_search'])
    assert.ok(!tools.includes('confluence_publish'))
  }
})
