import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempDisposableSync, writeFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrokerService } from '../plugins/bpc-credentials/bpc-credential-broker-service.js'
import { createBrokerClient } from '../plugins/bpc-credentials/bpc-credential-broker-client.js'
import { createProtectedCredentialStore, PROTECTED_CREDENTIALS } from '../plugins/bpc-credentials/atlassian-credentials.js'
import { vaultGuard } from '../plugins/bpc-credentials/host.js'
import { registerAtlassianTools } from '../plugins/atlassian/atlassian-tools.js'

const { BPC_JIRA: jira, BPC_CONFLUENCE: wiki } = PROTECTED_CREDENTIALS

test('legacy commands, direct web access and discovery files are blocked without blocking local work', () => {
  const check = (name, args) => vaultGuard({ name, arguments: args })
  for (const command of ['.\\Jira\\jx.ps1', 'python _cf_work/apply_1.py', 'python "Git Confluence/sync.py"',
    'curl ' + jira.origin, 'Start-BpcCredentialBroker.cmd', 'cat CREDENTIALS/Confluence_Token.txt'])
    assert.match(check('pwsh', { command }), /atlassian_connections/)
  assert.match(check('web_fetch', { url: wiki.origin + '/wiki' }), /БПЦ/)
  assert.match(check('read', { path: 'bpc-credential-broker.json' }), /БПЦ/)
  assert.equal(check('pwsh', { command: 'git status' }), undefined)
  assert.equal(check('jira_get_issue', { connection: 'BPC_JIRA' }), undefined)
})

test('Jira and Confluence edits go through both decisions, verification and live mode changes', async t => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'bpc-integration-'))
  const cwd = realpathSync(tmp.path)
  const before = process.env.DSH_HOME
  process.env.DSH_HOME = cwd
  t.after(() => {
    if (before === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = before
  })
  writeFileSync(join(cwd, 'agents3-atlassian.json'), JSON.stringify({ connections: [
    { workspace: cwd, id: 'bpc-jira', kind: 'jira', credential: 'BPC_JIRA', baseUrl: jira.origin, projects: [jira.resource], write: true },
    { workspace: cwd, id: 'bpc-confluence', kind: 'confluence', credential: 'BPC_CONFLUENCE', baseUrl: wiki.origin, spaces: [wiki.resource], write: true },
  ] }))
  const issue = { key: jira.resource + '-1', fields: { updated: 't0', description: 'old' } }
  const page = { type: 'page', id: '12', title: 'Sample', space: { key: wiki.resource },
    version: { number: 2 }, body: { storage: { value: '<p>old</p>' } } }
  const token = 'session-fixture'
  const events = []
  let allow = false, downloaded
  const service = createBrokerService({
    secrets: { BPC_JIRA: 'fixture-j', BPC_CONFLUENCE: 'fixture-c' }, token,
    fetcher: async (target, options) => {
      const url = new URL(target)
      const isJira = url.origin === jira.origin
      assert.equal(options.headers.Authorization, isJira ? 'Bearer fixture-j' : 'Bearer fixture-c')
      if (options.method === 'PUT') {
        events.push('PUT')
        const data = JSON.parse(options.body)
        if (isJira) {
          Object.assign(issue.fields, data.fields, { updated: 't1' })
          return new Response(null, { status: 204 })
        }
        Object.assign(page, data)
      }
      if (url.pathname.endsWith('/child/attachment'))
        return Response.json({ results: [{ id: '17', title: 'test.png', _links: { download: '/download/attachments/12/test.png' } }] })
      if (url.pathname.endsWith('/test.png')) return new Response(new Uint8Array([0, 255, 13]))
      return Response.json(isJira ? issue : page)
    },
  })
  const { port } = await service.listen()
  t.after(() => service.close())
  const broker = createBrokerClient({ readFile: async () => JSON.stringify({ port, token }) })
  const store = createProtectedCredentialStore({ broker })
  const tools = new Map()
  registerAtlassianTools({
    tools: { register: tool => tools.set(tool.name, tool) },
    get: name => name === 'agentPresets' ? { presetForSession: () => 'bpc' } : undefined,
    workingDirectory: { ensure: () => cwd },
    approval: { request: async () => { events.push('app'); return 'allowed-once' } },
    fs: {
      resolve: path => join(cwd, path), processPath: path => path, stat: () => ({ type: 'file' }),
      readBytes: () => Buffer.from('<p>new</p>'),
      writeBytes: (path, data, intent) => {
        assert.match(path, /attachment-17-.*\.png$/)
        assert.equal(intent.kind, 'createIfAbsent')
        downloaded = data
      },
    },
  }, false, { credentialStore: store })
  const run = (name, args = {}) => tools.get(name).execute(args, {
    agent: { session: {} }, signal: AbortSignal.timeout(6000), name, callId: 'test',
  })
  const list = async () => (await run('atlassian_connections')).connections
  for (const row of await list()) {
    assert.equal(row.writeBlockedBy, 'vault-read-only')
    assert.match(row.credentialInstruction, /Включить запись/)
  }
  const j = { connection: 'bpc-jira', key: issue.key }
  const c = { connection: 'bpc-confluence', page_id: '12' }
  const snapshot = await run('confluence_get_page', { ...c, attachment_id: '17' })
  assert.deepEqual([...downloaded], [0, 255, 13])
  const edit = { ...j, action: 'edit', fields: { description: 'new' },
    expected_revision: (await run('jira_get_issue', j)).revision }
  await assert.rejects(run('jira_write_issue', edit), /Ключи → БПЦ/)
  assert.deepEqual(events, [])
  assert.ok(service.setWritePolicy(async () => {
    assert.equal(service.setWritePolicy(undefined), false)
    events.push('window')
    return allow
  }))
  assert.ok((await list()).every(row => row.write))
  await assert.rejects(run('jira_write_issue', edit), /отклонена/)
  assert.deepEqual(events, ['app', 'window'])
  allow = true
  assert.equal((await run('jira_write_issue', edit)).state, 'verified')
  const publish = { ...c, action: 'edit', draft_path: 'draft.xml', expected_version: snapshot.version, expected_sha256: snapshot.sha256 }
  assert.equal((await run('confluence_publish', publish)).state, 'verified')
  await assert.rejects(run('confluence_publish', publish), /changed/)
  assert.deepEqual(events.slice(2), ['app', 'window', 'PUT', 'app', 'window', 'PUT'])
  assert.ok(service.setWritePolicy(undefined))
  await assert.rejects(run('confluence_publish', publish), /Ключи → БПЦ/)
  assert.ok((await list()).every(row => !row.write))
})
