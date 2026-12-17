import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { attachArchive } from '../scripts/archive.mjs'

const git = (cwd, ...args) => execFileSync('git', args, { cwd, windowsHide: true, encoding: 'utf8' }).trim()
function fixture(base) {
  const repository = join(base, 'origin')
  const root = join(base, 'ZIP with spaces')
  for (const dir of [repository, root]) {
    mkdirSync(dir)
    writeFileSync(join(dir, '.gitignore'), '/.runtime/\n/workspace/\n')
    writeFileSync(join(dir, 'BPC.cmd'), 'first\n')
  }
  mkdirSync(join(root, '.runtime'))
  writeFileSync(join(root, '.runtime/site.json'), 'local')
  git(repository, 'init', '-q', '-b', 'main')
  const commit = () => {
    git(repository, 'add', '--', 'BPC.cmd', '.gitignore')
    git(repository, '-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgSign=false', 'commit', '-qm', 'sample')
    return git(repository, 'rev-parse', 'HEAD')
  }
  const first = commit()
  writeFileSync(join(repository, 'BPC.cmd'), 'second\n')
  const latest = commit()
  const run = (binary, args, options) => {
    if (args[0] === 'clone') {
      assert.equal(args.at(-2), 'https://github.com/andreipivavarchykcreator/bpc-agents.git')
      args[args.length - 2] = repository
    }
    return execFileSync(binary, args, options)
  }
  return { root, run, first, latest }
}

test('ZIP attaches the exact older revision, then fast-forwards without touching local settings', () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'bpc-archive-'))
  const { root, run, first, latest } = fixture(tmp.path)
  assert.equal(attachArchive(root, run), first)
  assert.equal(git(root, 'status', '--porcelain'), '')
  assert.equal(git(root, 'rev-parse', '--abbrev-ref', '@{u}'), 'origin/main')
  assert.equal(readFileSync(join(root, 'BPC.cmd'), 'utf8'), 'first\n')
  git(root, 'merge', '--ff-only', '--no-overwrite-ignore', 'origin/main')
  assert.equal(git(root, 'rev-parse', 'HEAD'), latest)
  assert.equal(readFileSync(join(root, '.runtime/site.json'), 'utf8'), 'local')
  attachArchive(root, () => assert.fail('Existing checkout must be left alone'))
})
test('Changed sources and failed downloads never replace local files or leave partial Git state', () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'bpc-archive-'))
  const { root, run } = fixture(tmp.path)
  const file = join(root, 'BPC.cmd')
  writeFileSync(file, 'local change')
  assert.throws(() => attachArchive(root, run), /Files differ/)
  assert.throws(() => attachArchive(root, () => { throw Error('offline') }), /Cannot connect/)
  assert.equal(readFileSync(file, 'utf8'), 'local change')
  assert.equal(existsSync(join(root, '.git')), false)
})
