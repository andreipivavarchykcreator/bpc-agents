import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configureConnections, syncTeam, workspaceFor } from '../scripts/team.mjs'
import { validateSite } from '../scripts/site.mjs'

const read = file => readFileSync(file, 'utf8')
test('Reject unsafe origins, project identifiers and secrets in site settings', () => {
  const site = JSON.parse(read(join(import.meta.dirname, '../site.example.json')))
  assert.deepEqual(validateSite(site), site)
  for (const change of [{jira: 'http://example.org'}, {confluence: 'https://other.invalid/private'},
    {project: 'BAD.*'}, {space: 'a/b'}, {jira: 'https://user@host'}, {password: 'fixture'}])
    assert.throws(() => validateSite({...site, ...change}))
})
function fixture(path) {
  const docs = join(path, 'documents'), old = join(path, 'old'), next = join(path, 'next')
  cpSync(join(import.meta.dirname, '../team'), old, { recursive: true })
  cpSync(old, next, { recursive: true })
  writeFileSync(join(next, 'AGENTS.md'), 'Updated guidance')
  const workspace = syncTeam(docs, null, old, () => {})
  assert.ok(existsSync(join(workspace, '.git', 'HEAD')))
  return { docs, workspace, old, next }
}

test('Update and rollback keep user files and refresh the managed workflow', () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'bpc-team-'))
  const { docs, workspace, old, next } = fixture(tmp.path)
  const data = join(workspace, 'FSD/private.txt')
  const rules = join(workspace, 'AGENTS.md')
  const template = join(workspace, 'BPC-Workflow/templates/RedesignParent.txt')
  assert.match(read(template), /unless \{BANK\} supplies/)
  assert.match(read(join(workspace, '.dsh/skills/bpc-figma/SKILL.md')), /github.com\/andreipivavarchykcreator\/bpc-figma-exporter/)
  writeFileSync(data, 'local')
  writeFileSync(join(next, 'BPC-Workflow/templates/RedesignParent.txt'), 'new AC')
  syncTeam(docs, old, next, () => {})
  assert.equal(read(rules), 'Updated guidance')
  assert.equal(read(template), 'new AC')
  syncTeam(docs, next, old, () => {})
  assert.equal(read(rules), read(join(old, 'AGENTS.md')))
  assert.match(read(template), /unless \{BANK\} supplies/)
  assert.equal(read(data), 'local')
})
test('Local changes stop setup before activation and partial writes', () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'bpc-team-'))
  const { docs, workspace, old, next } = fixture(tmp.path)
  writeFileSync(join(workspace, '.dsh/skills/bpc-jira/SKILL.md'), 'mine')
  assert.throws(() => syncTeam(docs, old, next, () => assert.fail()), /Local edit/)
  assert.equal(read(join(workspace, 'AGENTS.md')), read(join(old, 'AGENTS.md')))
})
test('If switching release fails, restore previous rules', () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'bpc-team-'))
  const { docs, workspace, old, next } = fixture(tmp.path)
  assert.throws(() => syncTeam(docs, old, next, () => { throw Error('busy') }), /busy/)
  assert.equal(read(join(workspace, 'AGENTS.md')), read(join(old, 'AGENTS.md')))
})
test('Default template keeps the legacy workspace path and an existing profile survives setup', () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'bpc-team-'))
  const home = join(tmp.path, 'profile'), file = join(home, 'agents3-atlassian.json')
  const template = join(import.meta.dirname, '../atlassian.example.json')
  configureConnections(home, tmp.path, template)
  const { connections } = JSON.parse(read(file))
  assert.equal(connections.length, 2)
  assert.ok(connections.every(c => c.workspace === workspaceFor(tmp.path) && !c.token))
  writeFileSync(file, '{"connections":[]}')
  configureConnections(home, tmp.path, template)
  assert.equal(read(file), '{"connections":[]}')
})
