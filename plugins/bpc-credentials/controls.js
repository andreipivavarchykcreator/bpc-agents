import { existsSync } from 'node:fs'
import { fork } from 'node:child_process'
import { join } from 'node:path'
import { credentialHome, vaultPath } from './bpc-credential-paths.js'
import { brokerErrorMessage, createBrokerClient } from './bpc-credential-broker-client.js'
import { PROTECTED_CREDENTIALS, editTargets } from './bpc-credential-specs.js'

function launch(mode) {
  // Never run shell input, selected workspace code, Node preloads, or a program named by the client.
  const env = { DSH_HOME: credentialHome() }
  for (const key of ['SystemRoot', 'WINDIR', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'ProgramFiles'])
    if (process.env[key]) env[key] = process.env[key]
  return fork(join(import.meta.dirname, 'bpc-credential-broker.js'), [mode, '--window'], {
    env, cwd: import.meta.dirname, execArgv: [], windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
}

async function checkLogin(broker, ref) {
  try {
    const { status, authenticated } = await broker.check(ref)
    if (authenticated) return 'Вход подтверждён'
    switch (status) {
      case 200: return 'Сервис не подтвердил вход. Проверьте ключ.'
      case 401: return 'HTTP 401 · Проверьте токен и срок его действия.'
      case 403: return 'HTTP 403 · Сервис запретил доступ.'
      case 429: return 'HTTP 429 · Слишком много запросов. Повторите позже.'
      default: return 'HTTP ' + status + ' · Не удалось подтвердить вход.'
    }
  } catch (error) {
    return brokerErrorMessage(error?.code, ref)
  }
}

export function desktopProvider({ broker = createBrokerClient(), hasVault = () => existsSync(vaultPath()),
  start = launch } = {}) {
  let switching = false
  let child, waiting = false, editing = false, busy = false, notice = '', disposed = false
  const resources = Object.entries(PROTECTED_CREDENTIALS).map(([ref, spec]) =>
    ({ ref, label: (spec.kind === 'jira' ? 'Jira' : 'Confluence') + ' · ' + spec.resource }))
  const checks = new Map(resources.map(({ ref }) => ['check-' + PROTECTED_CREDENTIALS[ref].kind, ref]))
  const results = new Map()
  const actions = new Map([
    ['setup', { label: 'Настроить ключи', run: () => run('setup') }],
    ['serve', { label: 'Открыть для чтения', run: () => run('serve') }],
    ['write', { label: 'Открыть с подтверждением записи', run: () => run('write') }],
    ['enable-write', { label: 'Включить запись с подтверждением', run: () => run('enable-write') }],
    ['disable-write', { label: 'Оставить только чтение', run: () => run('disable-write') }],
    ['lock', { label: 'Заблокировать', run: () => run('lock') }],
    ['cancel', { label: 'Отменить', run: () => run('cancel') }],
  ])
  for (const [mode, resource] of editTargets) {
    actions.set(mode, { resource, label: 'Добавить или изменить', run: () => run(mode) })
  }
  for (const [mode, resource] of checks) {
    actions.set(mode, { resource, label: 'Проверить подключение', run: () => run(mode) })
  }
  async function status() {
    const current = await broker.status()
    const active = current.state === 'ready'
    const vault = hasVault()
    const edits = [...editTargets.keys()]
    const availableChecks = [...checks.keys()].filter(key => current.targets?.[checks.get(key)])
    for (const [ref, result] of results) {
      if (!active || !current.targets[ref] || Date.now() - result.at > 300000) results.delete(ref)
    }
    const labels = active ? Object.fromEntries([...editTargets].map(([key, ref]) =>
      [key, current.targets[ref] ? 'Изменить' : 'Добавить ключ'])) : {}
    const modes = child?.connected ? [current.writeEnabled ? 'disable-write' : 'enable-write', ...edits] : []
    const allowed = busy || disposed || switching ? [] : waiting ? ['cancel']
      : active ? ['lock', ...modes, ...availableChecks]
      : child || current.state === 'unavailable' ? [] : vault ? ['serve', 'write', ...edits] : ['setup']
    const mode = current.writeEnabled ? 'Чтение и запись. Каждая запись требует двух подтверждений.' : 'Открыто только для чтения.'
    const message = switching ? 'Меняем режим доступа…' : waiting ? 'Завершите ввод в отдельном окне Windows.'
      : active ? [notice, mode, child?.connected
        ? 'Режим действует для Jira и Confluence до блокировки или выхода из приложения.'
        : 'Для управления из этого окна нажмите «Заблокировать» и снова выберите режим.'].filter(Boolean).join(' ')
      : current.state === 'unavailable' ? 'Помощник недоступен. Проверьте состояние ещё раз.'
      : notice || (vault ? 'Хранилище заблокировано. Выберите сервис для изменения ключа или режим доступа. После сохранения включится чтение.'
        : 'Задайте мастер-пароль и введите личные токены в отдельном окне Windows. После сохранения откроется доступ для чтения.')
    const states = Object.fromEntries(resources.map(({ ref }) => [ref, active
      ? current.targets[ref] ? results.get(ref)?.text ?? 'Ключ есть' : 'Ключ не добавлен'
      : vault ? 'Заблокировано' : 'Не настроено']))
    return { allowed, labels, states, message, pending: switching || waiting || busy || (!!child && !active) }
  }
  async function run(mode) {
    if (disposed || busy || switching) return false
    busy = true
    try {
      if (mode === 'cancel') {
        if (!waiting || !child?.connected) return false
        if (editing) child.send('cancel-edit')
        else child.disconnect()
        return true
      }
      if (waiting) return false
      if (mode === 'enable-write' || mode === 'disable-write') {
        if (!child?.connected) return false
        notice = ''
        child.send(mode)
        switching = true
        return true
      }
      if (checks.has(mode)) {
        const ref = checks.get(mode)
        const message = await checkLogin(broker, ref)
        const at = Date.now()
        results.set(ref, { at, text: new Date(at).toLocaleTimeString('ru-RU') + ' · ' + message })
        return true
      }
      if (editTargets.has(mode)) results.delete(editTargets.get(mode))
      if (editTargets.has(mode) && child?.connected) {
        notice = ''
        child.send(mode)
        editing = waiting = true
        return true
      }
      if (mode === 'lock') {
        results.clear()
        await broker.lock()
        notice = ''
        return true
      }
      if (child || (await broker.status()).state !== 'not-running' || disposed) return false
      const worker = child = start(mode)
      waiting = true
      notice = ''
      const finish = code => {
        if (worker !== child) return
        results.clear()
        switching = false
        child = undefined
        editing = waiting = false
        notice = code === 2 ? 'Ввод отменён.' : code === 3 ? 'Проверьте мастер-пароль и повторите попытку.'
          : code ? 'Не удалось открыть хранилище. Повторите попытку.' : ''
      }
      worker.on('message', data => {
        if (child !== worker) return
        if (switching && (data === 'switched' || data === 'busy')) {
          switching = false
          if (data === 'busy') notice = 'Идёт операция. Повторите смену режима после её завершения.'
        }
        if (data === 'ready') waiting = false
        if (editing && typeof data === 'string') {
          const messages = new Map([
            ['saved', 'Ключ сохранён.'], ['cancelled', 'Изменение отменено.'],
            ['password', 'Неверный мастер-пароль или повреждено хранилище.'],
            ['busy', 'Дождитесь завершения текущей операции.'],
            ['failed', 'Не удалось сохранить ключ. Повторите попытку.'],
          ])
          if (!messages.has(data)) return
          editing = waiting = false
          notice = messages.get(data)
        }
      })
      worker.once('error', () => finish(1))
      worker.once('exit', code => finish(code ?? 1))
      return true
    } finally { busy = false }
  }
  return { id: 'bpc', title: 'БПЦ', resources, actions, status,
    dispose() {
      disposed = true
      if (child?.connected) child.disconnect()
    } }
}
