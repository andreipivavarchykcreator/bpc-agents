import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const read = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
const origin = /^https:\/\/[a-z0-9][a-z0-9.-]*[a-z0-9](?::[0-9]{1,5})?$/
const name = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,48}$/
export function validateSite(data) {
  const { jira, confluence, project, space, bank, design } = data
  for (const url of [jira, confluence]) {
    if (typeof url !== 'string' || !origin.test(url) || new URL(url).origin !== url)
      throw Error('Use an HTTPS origin without path, trailing slash or credentials.')
  }
  for (const [value, pattern] of [[project, /^[A-Z][A-Z0-9_]{0,40}$/], [space, /^[a-zA-Z0-9_]{1,50}$/], [bank, name], [design, name]]) {
    if (typeof value !== 'string' || !pattern.test(value)) throw Error('Invalid project, space, customer or design team name.')
  }
  if (Object.keys(data).length !== 6) throw Error('Unexpected site settings. Never put tokens here.')
  return { jira, confluence, project, space, bank, design }
}

// Render only into the unpublished release. The credential broker's target
// allowlist is fixed when installing, never supplied by a chat or workspace.
export function renderSite(root, dir, previous) {
  const site = validateSite(JSON.parse(read(join(root, '.runtime/site.json'))))
  const prior = previous && join(previous.dir, 'site.json')
  if (prior && existsSync(prior) && !isDeepStrictEqual(JSON.parse(read(prior)), site))
    throw Error('Site changed. Use a separate installation and a new vault for different servers.')
  writeFileSync(join(dir, 'site.json'), JSON.stringify(site), { flag: 'wx' })
  const values = {
    'https://jira.example.invalid': site.jira, 'https://confluence.example.invalid': site.confluence,
    DEMO: site.project, Sandbox: site.space,
  }
  const compile = s => s.replace(/https:\/\/(?:jira|confluence)\.example\.invalid|\bDEMO\b|\bSandbox\b/g, key => values[key])
  const config = join(dir, 'connections.json')
  writeFileSync(config, compile(read(join(root, 'atlassian.example.json'))))
  for (const file of ['bpc-credential-specs.js', 'scope.js', 'dialog.ps1']) {
    const path = join(dir, 'plugins/bpc-credentials', file)
    writeFileSync(path, (file.endsWith('.ps1') ? '\uFEFF' : '') + compile(read(path)))
  }
  const docs = join(dir, 'team')
  for (const file of readdirSync(docs, { recursive: true })) {
    if (!/\.(txt|md)$/.test(file)) continue
    const path = join(docs, file)
    writeFileSync(path, read(path).replace(/\{(BANK|DESIGN|PROJECT|SPACE)\}/g, (_, key) => site[key.toLowerCase()]))
  }
}
