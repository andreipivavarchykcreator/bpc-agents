import assert from 'node:assert/strict'
import { test } from 'node:test'
import { UncertainWrite, jiraVersion } from '../plugins/atlassian/atlassian-client.js'
import { jiraWrite } from '../plugins/atlassian/atlassian-tools.js'

const jira = { kind: 'jira', baseUrl: 'https://jira.invalid', id: 'bpc-jira', keys: ['DEV'], write: true }
const issue = (summary, description = 'Draft') => ({
  key: 'DEV-1',
  fields: { updated: '2026-11-24T10:00:00Z', summary, description, issuetype: { id: '1' }, status: { id: '1', name: 'Open' } },
})
const createFields = { project: { key: 'DEV' }, issuetype: { id: '1' }, summary: 'Created by test' }

test('a lost response is reported with connection, operation and object, and not retried automatically', async () => {
  let created = false
  let posts = 0
  const searches = []
  const result = await jiraWrite({ connection: jira, call: async (path, options = {}) => {
    if (path === 'rest/api/2/search') {
      searches.push(options.query.jql)
      // Первый поиск - до подтверждения; второй - после потери ответа.
      if (created && searches.length >= 3) return { issues: [issue('Created by test')], startAt: 0, total: 1 }
      return { issues: [], startAt: 0, total: 0 }
    }
    if (options.method === 'POST') {
      posts++
      created = true
      throw new UncertainWrite()
    }
    throw new Error('Unexpected request ' + path)
  } }, { action: 'create', fields: createFields }, async () => {})

  assert.equal(posts, 1, 'повторной записи быть не должно')
  assert.equal(result.state, 'unknown')
  assert.equal(result.connection, 'bpc-jira')
  assert.equal(result.operation, 'jira.create')
  assert.equal(result.object, 'Created by test')
  assert.equal(result.possibleKey, 'DEV-1')
  assert.deepEqual(result.verification, { tool: 'jira_search', args: { project: 'DEV' } })
  assert.match(result.message, /Inspect before retrying/)
})

test('repeating a verified create does not post a duplicate', async () => {
  let posts = 0
  const call = async (path, options = {}) => {
    if (path === 'rest/api/2/search') return { issues: [issue('Created by test')], startAt: 0, total: 1 }
    if (options.method === 'POST') { posts++; throw new Error('must not post') }
    throw new Error('Unexpected request ' + path)
  }
  const result = await jiraWrite({ connection: jira, call }, { action: 'create', fields: createFields }, () => assert.fail('approval must not be requested'))
  assert.deepEqual(result, { state: 'duplicate', key: 'DEV-1' })
  assert.equal(posts, 0)
})

test('an issue with the same summary and a different type still needs approval to create', async () => {
  const existing = issue(createFields.summary)
  existing.fields.issuetype.id = '2'
  const call = async path => {
    assert.equal(path, 'rest/api/2/search')
    return { issues: [existing], startAt: 0, total: 1 }
  }
  await assert.rejects(jiraWrite({ connection: jira, call }, { action: 'create', fields: createFields },
    async () => { throw new Error('approval required for a different issue type') }), /approval required/)
})

test('an unverified edit keeps the target and asks for inspection', async () => {
  const previous = issue('Previous')
  const edited = issue('Previous', 'Other value')
  let reads = 0
  const result = await jiraWrite({ connection: jira, call: async (_path, options = {}) => {
    if (options.method === 'PUT') throw new UncertainWrite()
    reads++
    return reads < 3 ? previous : edited
  } }, { action: 'edit', key: 'DEV-1', expected_revision: jiraVersion(previous), fields: { description: 'Revised' } },
  async () => {})

  assert.equal(reads, 3)
  assert.equal(result.state, 'unverified')
  assert.equal(result.connection, 'bpc-jira')
  assert.equal(result.operation, 'jira.edit')
  assert.equal(result.object, 'DEV-1')
  assert.deepEqual(result.verification, { tool: 'jira_get_issue', args: { key: 'DEV-1' } })
  assert.match(result.message, /Read the object again/)
})

test('a stale revision blocks the write before any approval', async () => {
  const previous = issue('Previous')
  let approved = false
  await assert.rejects(jiraWrite({ connection: jira, call: async () => previous },
    { action: 'edit', key: 'DEV-1', expected_revision: 'stale', fields: { description: 'Revised' } },
    async () => { approved = true }), /Jira changed/)
  assert.equal(approved, false)
})
