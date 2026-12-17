import { existsSync, lstatSync, readFileSync, readdirSync, mkdirSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

export const workspaceFor = documents => join(documents, 'deepseek-harness', 'default-workspace')

// Only the managed files in the release can be replaced. Local changes abort
// the whole transaction before the first write, including during rollback.
function inventory(dir) {
  const files = new Map()
  if (!dir) return files
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Links are not supported in team files.')
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    const key = relative(dir, path).split(sep).join('/')
    if (!/^(AGENTS\.md|BPC-Workflow\/(workflow|templates)\/[^/]+\.(md|txt)|skills\/bpc-[a-z-]+\/(SKILL\.md|check-blocks\.mjs))$/.test(key))
      throw new Error('Unexpected team file: ' + key)
    files.set(key.replace(/^skills\//, '.dsh/skills/'), readFileSync(path))
  }
  for (const name of ['AGENTS.md', 'BPC-Workflow/workflow/REDESIGN.md', '.dsh/skills/bpc-jira/SKILL.md'])
    if (!files.has(name)) throw new Error('Incomplete workflow: ' + name)
  return files
}

function replace(path, data) {
  if (!data) return unlinkSync(path)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.' + randomUUID()
  writeFileSync(tmp, data, { flag: 'wx' })
  renameSync(tmp, path)
}

export function syncTeam(documents, previous, next, activate) {
  const workspace = workspaceFor(documents)
  const before = inventory(previous), after = inventory(next)
  const changes = []
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const path = join(workspace, key)
    for (let p = path; p !== dirname(documents); p = dirname(p)) {
      if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Unexpected link in workspace: ' + p)
    }
    const local = existsSync(path) ? readFileSync(path) : undefined
    const incoming = after.get(key)
    if (incoming ? local?.equals(incoming) : !local) continue
    if (local && (!before.has(key) || !local.equals(before.get(key)))) throw new Error('Local edit in ' + path + '. Save your version separately before updating.')
    changes.push({ path, local, incoming })
  }
  mkdirSync(join(workspace, 'FSD'), { recursive: true })
  // The skill provider walks up to the nearest Git root. Keep project files
  // isolated from the application repository, including its public remote.
  if (!existsSync(join(workspace, '.git'))) {
    execFileSync('git', ['init', '--quiet', workspace], { windowsHide: true })
  }
  const applied = []
  try {
    for (const item of changes) {
      replace(item.path, item.incoming)
      applied.push(item)
    }
    activate()
  } catch (error) {
    for (const item of applied.reverse()) replace(item.path, item.local)
    throw error
  }
  return workspace
}

export function configureConnections(home, documents, template) {
  const path = join(home, 'agents3-atlassian.json')
  if (existsSync(path)) return
  const config = JSON.parse(readFileSync(template, 'utf8'))
  for (const connection of config.connections) connection.workspace = workspaceFor(documents)
  mkdirSync(home, { recursive: true })
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' })
}
