// UI-owned helper. Keep decrypted credentials and write approval inside this process.
import {
  existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { dialog, cancelDialog, confirmWrite } from './windows-dialog.js'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { decryptVaultDocument, encryptVaultDocument } from './bpc-credential-vault.js'
import { brokerDiscoveryPath, vaultPath } from './bpc-credential-paths.js'
import { editEntry } from './edit-entry.js'
import { protectedCredentialNames, editTargets } from './bpc-credential-specs.js'
import { createBrokerService } from './bpc-credential-broker-service.js'

function writeAtomic(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + '.' + randomBytes(6).toString('hex') + '.tmp'
  try {
    writeFileSync(temporary, text, { mode: 0o600 })
    renameSync(temporary, file)
  } finally {
    if (existsSync(temporary)) rmSync(temporary, { force: true })
  }
}

async function alreadyRunning() {
  const file = brokerDiscoveryPath()
  if (!existsSync(file)) return false
  let discovery
  try {
    discovery = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return false
  }
  if (!discovery || !Number.isInteger(discovery.port) || typeof discovery.token !== 'string') return false
  try {
    const response = await fetch('http://127.0.0.1:' + discovery.port + '/status', {
      headers: { Authorization: 'Bearer ' + discovery.token }, redirect: 'error',
      signal: AbortSignal.timeout(1500),
    })
    return response.ok
  } catch {
    return false
  }
}

async function openWindow(mode) {
  const file = vaultPath()
  if (editTargets.has(mode)) {
    const updated = await editEntry(mode, { file, prompt: dialog, save: writeAtomic, canSave: () => process.connected })
    if (typeof updated !== 'string') return updated
    process.exitCode = updated === 'cancelled' ? 2 : updated === 'password' ? 3 : 1
    return
  }
  const editing = mode === 'setup'
  const existing = existsSync(file)
  if (!editing && !existing) throw new Error('Vault missing')
  const result = await dialog(editing ? (existing ? 'edit' : 'create') : mode)
  if (!result) { process.exitCode = 2; return }
  let secrets = {}
  if (existing) {
    try { secrets = decryptVaultDocument(readFileSync(file, 'utf8'), result.password) }
    catch { process.exitCode = 3; return }
  }
  if (editing) {
    for (const name of protectedCredentialNames()) {
      if (result[name]?.trim()) secrets[name] = result[name].trim()
    }
    if (!protectedCredentialNames().some(name => secrets[name])) throw new Error('Empty vault')
    if (existing !== existsSync(file) || await alreadyRunning()) throw new Error('Vault changed')
    writeAtomic(file, encryptVaultDocument(secrets, result.password))
  }
  return secrets
}

async function serve(authorizeWrite, windowMode) {
  if (await alreadyRunning()) throw new Error('Already running')
  const file = vaultPath()
  const secrets = await openWindow(windowMode)
  if (!secrets) return
  const activeSecrets = {}
  for (const name of protectedCredentialNames()) {
    if (typeof secrets[name] === 'string' && secrets[name].length > 0) activeSecrets[name] = secrets[name]
  }

  let stopping = false
  const token = randomBytes(32).toString('base64url')
  if (await alreadyRunning()) throw new Error('Another helper is running')
  const service = createBrokerService({ secrets: activeSecrets, token, authorizeWrite,
    onLock: () => cleanup(0) })
  const address = await service.listen()
  const discoveryFile = brokerDiscoveryPath()
  writeAtomic(discoveryFile, JSON.stringify({
    version: 1,
    port: address.port,
    token,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  }, null, 2) + '\n')
  let editing = false, cancelled = false
  process.on('message', async mode => {
    if (mode === 'cancel-edit' && editing) {
      cancelled = true
      cancelDialog()
      return
    }
    if (mode === 'enable-write' || mode === 'disable-write') {
      const ok = !editing && !stopping && service.setWritePolicy(mode === 'enable-write' ? confirmWrite : undefined)
      process.send?.(ok ? 'switched' : 'busy')
      return
    }
    if (!editTargets.has(mode) || editing || stopping) return
    if (!service.canEdit()) { process.send?.('busy'); return }
    editing = true
    cancelled = false
    let outcome = 'failed'
    try {
      const updated = await editEntry(mode, { file, prompt: dialog, save: writeAtomic, live: activeSecrets,
        canSave: () => !cancelled && !stopping && service.canEdit() })
      outcome = typeof updated === 'string' ? updated : 'saved'
    } catch {
      if (cancelled) outcome = 'cancelled'
    } finally {
      editing = false
      if (process.connected) process.send(cancelled ? 'cancelled' : outcome)
    }
  })
  process.send?.('ready')
  const cleanup = (code = 0) => {
    if (stopping) return
    stopping = true
    cancelDialog()
    try {
      const current = JSON.parse(readFileSync(discoveryFile, 'utf8'))
      if (current?.token === token) rmSync(discoveryFile, { force: true })
    } catch {}
    service.close().finally(() => process.exit(code))
  }
  process.on('SIGINT', () => cleanup(0))
  process.on('SIGTERM', () => cleanup(0))
  process.on('exit', () => {
    try {
      const current = JSON.parse(readFileSync(discoveryFile, 'utf8'))
      if (current?.token === token) rmSync(discoveryFile, { force: true })
    } catch {}
  })
}

async function main() {
  const mode = process.argv[2]
  if (!process.connected || process.argv[3] !== '--window' ||
      !['setup', 'serve', 'write', ...editTargets.keys()].includes(mode)) throw new Error('Invalid launcher')
  process.once('disconnect', () => { cancelDialog(); process.exit(process.exitCode ?? 2) })
  await serve(mode === 'write' ? confirmWrite : undefined, mode)
}

main().catch(() => {
  cancelDialog()
  process.exitCode = 1
}).finally(() => { if (process.exitCode && process.connected) process.disconnect() })
