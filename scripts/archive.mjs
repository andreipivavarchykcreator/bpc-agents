import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempDisposableSync, realpathSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const origin = 'https://github.com/andreipivavarchykcreator/bpc-agents.git'

// Prepare metadata off to the side. Never check out remote files over the
// extracted directory, stage private files, or change a parent Git repository.
export function attachArchive(root, run = execFileSync) {
  const marker = join(root, '.git')
  if (existsSync(marker)) return
  const runtime = join(root, '.runtime')
  mkdirSync(runtime, { recursive: true })
  if (realpathSync.native(runtime) !== join(realpathSync.native(root), '.runtime')) throw Error('Unexpected runtime directory link.')
  using scratch = mkdtempDisposableSync(join(runtime, 'zip-git-'))
  const repo = join(scratch.path, 'clone')
  const metadata = join(repo, '.git')
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
  for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY']) delete env[key]
  const git = (...args) => run('git', args, {
    cwd: root, env, windowsHide: true, timeout: 180000, encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
  }).trim()
  console.log('Connecting the ZIP installation to bpc-agents/main...')
  try {
    git('clone', '--no-checkout', '--single-branch', '--branch', 'main', '--no-tags', origin, repo)
  } catch {
    throw Error('Cannot connect to GitHub. Check your connection and run BPC.cmd again. No files replaced.')
  }
  const inTree = (...args) => git('--git-dir=' + metadata, '--work-tree=' + root, ...args)
  // The downloaded ZIP may predate the tip. Match its actual version so
  // a later click can fast-forward it, including changes to the installer.
  for (const revision of inTree('rev-list', '--first-parent', 'refs/remotes/origin/main').split(/\r?\n/)) {
    inTree('read-tree', revision)
    if (inTree('diff', '--no-ext-diff', '--name-only', revision, '--')) continue
    if (inTree('ls-files', '--others', '--exclude-standard', '--directory')) continue
    inTree('update-ref', 'refs/heads/main', revision)
    if (inTree('status', '--porcelain')) throw Error('Archive changed during setup. Run BPC.cmd again.')
    renameSync(metadata, marker)
    console.log('Git updates ready. Installed source: ' + revision.slice(0, 7))
    return revision
  }
  throw Error('Files differ from the official ZIP. Extract a fresh ZIP into an empty folder. Your files were not replaced.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { attachArchive(resolve(import.meta.dirname, '..')) }
  catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
