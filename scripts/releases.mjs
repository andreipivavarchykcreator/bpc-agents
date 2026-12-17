// Install to a new directory. No CLI, package link or database of an active
// release is modified. Only the small selector is replaced after validation.
import { configureConnections, syncTeam } from './team.mjs'
import { renderSite } from './site.mjs'
import { buildBpc } from './standard.mjs'
import { verifyCandidate } from './verify-candidate.mjs'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempDisposableSync, readFileSync,
  readdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { dirname, join, relative, sep } from 'node:path'

const root = dirname(import.meta.dirname)
const runtime = join(root, '.runtime')
const releases = join(runtime, 'releases')
const selector = join(runtime, 'active.json')
const cliPin = join(root, 'scripts', 'cli')
const json = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
const version = json(join(cliPin, 'package.json')).dependencies['@deepseek-ai/dsh']
const state = existsSync(selector) ? json(selector) : {}
const cliEntry = 'node_modules/@deepseek-ai/dsh/lib/bin.js'
const profile = home => join(home, 'profiles', 'web')
const activeVersion = dir => json(join(dir, 'node_modules/@deepseek-ai/dsh/package.json')).version
const releasePath = id => {
  if (!/^(?:baseline|[0-9a-f]{12})$/.test(id ?? '')) throw new Error('Invalid or missing release. Run Setup-Agents.ps1.')
  return join(releases, id)
}
const packageAt = path => json(join(path, 'package.json'))
const packages = dir => readdirSync(join(dir, 'plugins'), { withFileTypes: true })
  .filter(e => e.isDirectory()).map(e => join(dir, 'plugins', e.name)).sort()
const modules = ['aether', 'atlassian', 'bpc-credentials', 'credentials', 'lifecycle', 'models', 'plugin-catalog', 'presets',
  'project-memory', 'resource-keys', 'sessions', 'skills'].map(name => 'agents3-' + name)

function describe(id) {
  const dir = releasePath(id)
  const meta = json(join(dir, 'release.json'))
  const cliDir = meta.cli === 'original' ? join(runtime, 'cli') : join(releasePath(meta.cli), 'cli')
  const cli = join(cliDir, cliEntry)
  const home = join(dir, 'home')
  const legacy = id === 'baseline'
  const deployment = join(dir, 'deployment.yml')
  const broker = join(dir, legacy ? 'extension' : 'plugins/bpc-credentials', 'bpc-credential-broker.js')
  if (!existsSync(cli) || activeVersion(cliDir) !== meta.version || !existsSync(deployment) ||
      !existsSync(broker) || !existsSync(join(profile(home), 'package.json'))) throw new Error('Incomplete release ' + id)
  const installed = packageAt(profile(home))
  for (const path of legacy ? [join(dir, 'extension')] : packages(dir)) {
    const { name } = packageAt(path)
    if (!installed.dsh.profile.bundles.includes(name) ||
        realpathSync.native(join(profile(home), 'node_modules', name)) !== realpathSync.native(path))
      throw new Error('Incorrect plugin link: ' + name)
  }
  const workspaces = join(root, 'workspace')
  return { unified: meta.unified === true, id, dir, cli, home, deployment, legacy, broker, workspaces, version: meta.version, owner: meta.cli, revision: meta.revision }
}

function dsh(info, args, home = info.home, extraEnv = {}) {
  const env = { ...process.env, DSH_HOME: home, AGENTS3_WORKSPACES: join(root, 'workspace'),
    AGENTS3_UNIFIED: info.unified ? '1' : '0', AGENTS3_LEGACY: info.legacy ? '1' : '0', ...extraEnv }
  try {
    return execFileSync(process.execPath, [info.cli, ...args], { cwd: root, env,
      encoding: 'utf8', windowsHide: true, timeout: args[0] === 'plugin' ? 180000 : extraEnv.AGENTS3_HISTORY ? 180000 : 45000,
      maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    // Never print a composed profile, startup URLs or credentials to a build log.
    const reason = error.code ?? ('exit ' + error.status)
    throw new Error('DSH ' + args[0] + ' failed (' + reason + '). Check plugins, profile and Node/pnpm versions.')
  }
}

async function freePort() {
  const server = createServer()
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
  const port = server.address().port
  await new Promise(ok => server.close(ok))
  return String(port)
}

async function check(info) {
  using scratch = mkdtempDisposableSync(join(runtime, 'check-'))
  const home = scratch.path
  const target = profile(home)
  mkdirSync(target, { recursive: true })
  for (const file of ['package.json', 'cordis.yml', 'cordis.patch.yml']) {
    const source = join(profile(info.home), file)
    // A new DSH profile can use the built-in base without a local cordis.yml.
    if (file !== 'cordis.yml' || existsSync(source)) cpSync(source, join(target, file))
  }
  const installed = join(profile(info.home), 'node_modules')
  mkdirSync(join(target, 'node_modules'))
  for (const entry of readdirSync(installed, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.isFile()) continue
    symlinkSync(realpathSync.native(join(installed, entry.name)), join(target, 'node_modules', entry.name), 'junction')
  }
  const sharedPatch = join(info.home, 'cordis.patch.yml')
  if (existsSync(sharedPatch)) cpSync(sharedPatch, join(home, 'cordis.patch.yml'))
  const args = ['--profile', 'web', '--patch', info.deployment]
  const env = { BPC_DEEPSEEK_ONLY: json(join(info.dir, 'release.json')).deepSeekOnly ? '1' : '0',
    AGENTS3_WORKSPACES: join(home, 'documents'), DSH_AGENTS_HOME: join(home, 'agents') }
  syncTeam(env.AGENTS3_WORKSPACES, null, join(info.dir, 'team'), () => {})
  configureConnections(home, env.AGENTS3_WORKSPACES, join(info.dir, 'connections.json'))
  if (existsSync(join(info.dir, 'plugins/resource-keys/package.json'))) env.AGENTS3_KEY_UI = '1'
  const cfg = dsh(info, [...args, '--dump-config'], home, env)
  for (const id of ['agents3-instructions', 'agents3-lifecycle', 'agents3-models', 'agents3-sessions',
    'agents3-presets', 'agents3-skills', 'agents3-connections', 'agents3-aether-navigation',
    'agents3-aether-model-usage', ...(info.legacy ? [] : ['agents3-theme-host', 'agents3-credentials', 'agents3-bpc-credentials'])]) {
    if (!cfg.split(/\r?\n/).includes('- id: ' + id)) throw new Error('Missing profile entry: ' + id)
  }
  const report = join(home, 'check.json')
  try {
    dsh(info, [...args, '--patch', join(import.meta.dirname, 'check.yml'), '--host', '127.0.0.1',
      '--port', await freePort(), '--no-open'], home, env)
  } catch (error) {
    if (existsSync(report) && !json(report).ok) throw new Error('Startup check failed at ' + json(report).stage)
    throw error
  }
  if (!existsSync(report) || !json(report).ok) throw new Error('Missing startup check result.')
  console.log('OK ' + info.id + ' / DSH ' + info.version + ' / ' + json(report).presets.join(', '))
}

function copyHome(source, home) {
  if (!existsSync(source)) return
  const skip = new Set(['profiles/web/node_modules', 'bpc-credential-broker.json'])
  cpSync(source, home, { recursive: true, force: false, errorOnExist: true, filter: file => {
    if (skip.has(relative(source, file).split(sep).join('/'))) return false
    if (lstatSync(file).isSymbolicLink()) throw new Error('External data link requires manual review: ' + relative(source, file))
    return true
  } })
}

function linkBundles(dir, home, cli, paths) {
  const file = join(profile(home), 'package.json')
  if (existsSync(file)) {
    const pkg = json(file)
    for (const path of paths) {
      const name = packageAt(path).name
      if (pkg.dependencies?.[name]) pkg.dependencies[name] = 'link:' + path.replaceAll('\\', '/')
    }
    writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
  }
  dsh({ dir, home, cli }, ['plugin', '--profile', 'web', 'add', ...paths])
}

function cliFor(id, dir, current) {
  if (current?.version === version) return current.owner
  const cli = join(dir, 'cli')
  cpSync(cliPin, cli, { recursive: true })
  if (!process.env.AGENTS3_NPM_CLI) throw new Error('npm is required to install the pinned CLI.')
  execFileSync(process.execPath, [process.env.AGENTS3_NPM_CLI, 'ci', '--prefix', cli, '--no-audit', '--no-fund'],
    { stdio: 'inherit', windowsHide: true, cwd: cli })
  if (activeVersion(cli) !== version) throw new Error('Unexpected installed CLI version.')
  return id
}

function activate(current, previous) {
  const tmp = selector + '.' + randomBytes(6).toString('hex')
  save(tmp, { current, previous })
  renameSync(tmp, selector)
}

async function setup(requested) {
  if (requested && requested !== version) throw new Error('Version differs from the verified release pin ' + version)
  if (json(join(cliPin, 'package-lock.json')).packages['node_modules/@deepseek-ai/dsh'].version !== version)
    throw new Error('CLI lockfile and version disagree.')
  const names = new Set()
  for (const path of packages(root)) {
    const pkg = packageAt(path)
    if (pkg.engines.dsh !== version || !pkg.dsh.bundle.patch || names.has(pkg.name))
      throw new Error('Review plugin compatibility: ' + pkg.name)
    names.add(pkg.name)
  }
  for (const name of modules) if (!names.has(name)) throw new Error('Missing package: ' + name)
  const current = state.current ? describe(state.current) : undefined
  const id = randomBytes(6).toString('hex')
  const dir = releasePath(id)
  mkdirSync(dir, { recursive: true })
  const owner = cliFor(id, dir, current)
  const cli = join(owner === 'original' ? runtime : releasePath(owner), 'cli', cliEntry)
  const home = join(dir, 'home')
  cpSync(join(root, 'plugins'), join(dir, 'plugins'), { recursive: true })
  cpSync(join(root, 'deployment.yml'), join(dir, 'deployment.yml'))
  cpSync(join(root, 'team'), join(dir, 'team'), { recursive: true })
  renderSite(root, dir, current)
  // Ship the rendered BPC skills with the release, without writing into user folders.
  cpSync(join(dir, 'team/skills'), join(dir, 'plugins/skills/skills'), { recursive: true })
  if (current) copyHome(current.home, home)
  configureConnections(home, join(root, 'workspace'), join(dir, 'connections.json'))
  buildBpc(cli, dir, current)
  const official = createRequire(cli)('@deepseek-ai/dsh-official-bundles')
  const metadata = { local: [...names], hidden: [...official.HIDDEN_BUNDLES, ...official.DESKTOP_ONLY_BUNDLES],
    beta: [...official.EXPERIMENTAL_BUNDLES] }
  const catalog = join(dir, 'plugins/plugin-catalog/client.js')
  const source = readFileSync(catalog, 'utf8')
  const placeholder = '/* release metadata */ { local: [], hidden: [], beta: [] }'
  if (!source.includes(placeholder)) throw new Error('Missing plugin catalog metadata slot')
  writeFileSync(catalog, source.replace(placeholder, () => JSON.stringify(metadata)))
  linkBundles(dir, home, cli, packages(dir))
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim()
  const revision = existsSync(join(root, '.git')) && !git('status', '--porcelain') ? git('rev-parse', 'HEAD') : null
  if (process.env.BPC_EXPECTED_REVISION && revision !== process.env.BPC_EXPECTED_REVISION)
    throw Error('Update source changed before activation. Check local changes and retry.')
  save(join(dir, 'release.json'), { version, cli: owner, unified: true, deepSeekOnly: true, revision })
  await verifyCandidate(() => check(describe(id)))
  const project = syncTeam(join(root, 'workspace'), current && join(current.dir, 'team'), join(dir, 'team'), () => activate(id, current?.id))
  console.log('BPC workspace: ' + project)
  console.log('Activated ' + id + '. Home: ' + home)
}

async function main([command, value]) {
  if (command === 'setup') return setup(value)
  if (command === 'check') return check(describe(value ?? state.current))
  if (command === 'info') {
    // PowerShell 5 pipes use the console code page on localized installations.
    const data = JSON.stringify(describe(state.current)).replace(/[^\x00-\x7f]/g,
      c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
    return console.log(data)
  }
  if (command === 'rollback') {
    if (!state.previous) throw new Error('No previous release.')
    await check(describe(state.previous))
    syncTeam(join(root, 'workspace'), join(releasePath(state.current), 'team'), join(releasePath(state.previous), 'team'), () => activate(state.previous, state.current))
    console.log('Restored ' + state.previous + ' and its data snapshot.')
    return
  }
  throw new Error('Expected setup, info, check or rollback.')
}
main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
