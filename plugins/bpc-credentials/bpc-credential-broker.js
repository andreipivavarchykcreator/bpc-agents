// Standalone BPC credential helper. It reads the encrypted vault after a
// master password prompt in its own console window, keeps PATs in memory and
// performs Jira/Confluence HTTPS requests itself. Harness receives only
// sanitized results from the local broker.
import {
  existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { dialog, cancelDialog, confirmWrite } from './windows-dialog.js'
import { writePolicy } from './write-policy.js'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { decryptVaultDocument, encryptVaultDocument } from './bpc-credential-vault.js'
import { brokerDiscoveryPath, vaultPath } from './bpc-credential-paths.js'
import { editEntry } from './edit-entry.js'
import { protectedCredentialNames, editTargets } from './bpc-credential-specs.js'
import { createBrokerService } from './bpc-credential-broker-service.js'

const HELP = 'Запуск: Start-BpcCredentialBroker.cmd [setup]. '
  + 'Без параметров помощник открывает хранилище и ждёт запросы инструментов. '
  + 'setup создаёт или обновляет зашифрованное хранилище.'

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

function readSecret(prompt) {
  return new Promise((resolve, reject) => {
    const input = process.stdin
    const output = process.stdout
    if (!input.isTTY) {
      reject(new Error('Требуется ввод в окне помощника.'))
      return
    }
    output.write(prompt)
    input.setRawMode(true)
    input.resume()
    input.setEncoding('utf8')
    let value = ''
    let done = false
    const finish = (error, result) => {
      if (done) return
      done = true
      input.off('data', onData)
      try {
        input.setRawMode(false)
      } catch {}
      input.pause()
      output.write('\n')
      if (error) reject(error)
      else resolve(result)
    }
    const onData = chunk => {
      for (const char of chunk) {
        if (char === '\u0003') {
          finish(new Error('Отменено.'))
          return
        }
        if (char === '\r' || char === '\n') {
          finish(null, value)
          return
        }
        if (char === '\u007f' || char === '\b') {
          const chars = Array.from(value)
          chars.pop()
          value = chars.join('')
          output.write('\b \b')
          continue
        }
        if (char >= ' ') {
          value += char
          output.write('*')
        }
      }
    }
    input.on('data', onData)
  })
}

async function setupVault() {
  const file = vaultPath()
  let current = {}
  let password
  if (existsSync(file)) {
    password = await readSecret('Мастер-пароль: ')
    try {
      current = decryptVaultDocument(readFileSync(file, 'utf8'), password)
    } catch {
      throw new Error('Не удалось открыть хранилище: неверный мастер-пароль или файл повреждён.')
    }
  } else {
    password = await readSecret('Новый мастер-пароль (не короче 12 символов): ')
    if (password.length < 12) throw new Error('Мастер-пароль должен быть не короче 12 символов.')
    const repeated = await readSecret('Повторите мастер-пароль: ')
    if (repeated !== password) throw new Error('Мастер-пароли не совпали.')
  }
  const next = { ...current }
  for (const target of protectedCredentialNames()) {
    const present = typeof current[target] === 'string' && current[target].length > 0
    const value = await readSecret(target + (present
      ? ' уже сохранён. Новый PAT (пусто - оставить): '
      : ': '))
    if (value) next[target] = value
  }
  if (!protectedCredentialNames().some(name => typeof next[name] === 'string' && next[name].length > 0)) {
    throw new Error('Не задан ни один PAT.')
  }
  writeAtomic(file, encryptVaultDocument(next, password))
  console.log('Хранилище сохранено: ' + file)
  console.log('Сохранённые записи: ' + protectedCredentialNames().filter(name => next[name]).join(', '))
  return { password, secrets: next }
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
  if (await alreadyRunning()) {
    console.error('Помощник хранилища BPC уже запущен. Используйте его окно.')
    process.exitCode = 1
    return
  }
  const file = vaultPath()
  let secrets
  if (windowMode) {
    secrets = await openWindow(windowMode)
    if (!secrets) return
  } else if (!existsSync(file)) {
    console.log('Хранилище ещё не создано. Создаём его перед запуском.')
    ;({ secrets } = await setupVault())
  } else {
    const password = await readSecret('Мастер-пароль: ')
    try {
      secrets = decryptVaultDocument(readFileSync(file, 'utf8'), password)
    } catch {
      throw new Error('Не удалось открыть хранилище: неверный мастер-пароль или файл повреждён.')
    }
  }
  const activeSecrets = {}
  for (const name of protectedCredentialNames()) {
    if (typeof secrets[name] === 'string' && secrets[name].length > 0) activeSecrets[name] = secrets[name]
  }
  secrets = null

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
  if (windowMode) {
    let editing = false, cancelled = false
    process.on('message', async mode => {
      if (mode === 'cancel-edit' && editing) {
        cancelled = true
        cancelDialog()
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
  }
  console.log('Хранилище BPC разблокировано. Помощник слушает 127.0.0.1:' + address.port + '.')
  console.log('Записи: ' + Object.keys(activeSecrets).join(', '))
  const missing = protectedCredentialNames().filter(name => !activeSecrets[name])
  if (missing.length) {
    console.log('Не заданы: ' + missing.join(', ') + '. Для добавления: Start-BpcCredentialBroker.cmd setup.')
  }
  console.log('Окно должно оставаться открытым. Закрытие окна или Ctrl+C остановит помощника.')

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
  const mode = process.argv[2] ?? 'serve'
  if (process.argv[3] === '--window') {
    if (!process.connected || !['setup', 'serve', 'write', ...editTargets.keys()].includes(mode)) throw new Error('Invalid launcher')
    process.once('disconnect', () => { cancelDialog(); process.exit(process.exitCode ?? 2) })
    await serve(mode === 'write' ? confirmWrite : undefined, mode)
    return
  }
  if (mode === 'setup') {
    if (await alreadyRunning()) {
      console.error('Помощник хранилища BPC уже запущен. Остановите его, затем повторите setup и снова запустите помощника.')
      process.exitCode = 1
      return
    }
    await setupVault()
    return
  }
  if (mode === 'serve' || mode === 'write') {
    const authorize = writePolicy(mode)
    console.log(authorize ? 'Запись с подтверждением каждой операции.' : 'Только чтение.')
    await serve(authorize)
    return
  }
  if (mode === '--help' || mode === '-h' || mode === 'help') {
    console.log(HELP)
    return
  }
  console.error('Неизвестный режим. ' + HELP)
  process.exitCode = 2
}

main().catch(error => {
  cancelDialog()
  console.error('Ошибка: ' + (error?.message ?? 'неизвестная ошибка'))
  process.exitCode = 1
}).finally(() => { if (process.exitCode && process.connected) process.disconnect() })
