import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { promisify } from 'node:util'

const run = promisify(execFile)
const repository = 'https://github.com/andreipivavarchykcreator/bpc-agents.git'
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// Only inspect the fixed distribution repository. Never accept a command,
// remote, branch or filesystem path from the browser.
export async function inspectUpdate(root, installed, execute = run) {
  async function git(...args) {
    const { stdout } = await execute('git.exe', ['-C', root, ...args], {
      windowsHide: true, timeout: 20000, maxBuffer: 128 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    })
    return stdout.trim()
  }
  const remote = await git('remote', 'get-url', 'origin')
  if (![repository, repository.slice(0, -4)].includes(remote) || await git('branch', '--show-current') !== 'main')
    return { error: 'Проверьте, что BPC запущен через BPC.cmd и приложение находится на ветке main.' }
  if (await git('status', '--porcelain'))
    return { error: 'В исходниках приложения есть локальные изменения. Сохраните их отдельно перед обновлением.' }
  const head = await git('rev-parse', 'HEAD')
  const target = (await git('ls-remote', '--exit-code', 'origin', 'refs/heads/main')).split(/\s+/)[0]
  if (!/^[a-f0-9]{40}$/.test(target)) throw new Error('Invalid remote revision')
  return { current: installed, target, available: target !== installed || head !== installed }
}

export function updateEndpoint({ origin, inspect, schedule, busy, supported, blocked }) {
  let checking = false, offered = null
  return async request => {
    const local = new URL(origin())
    if (request.method !== 'POST' || local.hostname !== '127.0.0.1' ||
        request.headers.get('origin') !== local.origin || request.headers.get('x-bpc-update') !== '1' ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/json') return json({}, 403)
    if (!supported()) return json({ error: 'Для обновления запустите приложение через BPC.cmd.' }, 503)
    if (busy() || checking) return json({ error: 'Операция уже выполняется.' }, 409)
    const body = await request.json().catch(() => null)
    if (body?.action === 'check') {
      checking = true
      offered = null
      try {
        const info = await inspect()
        if (info.error) return json(info, 409)
        if (info.available) offered = { target: info.target, expires: Date.now() + 120000 }
        return json({ ...info, automatic: Boolean(blocked) })
      } catch {
        return json({ error: 'Не удалось проверить GitHub. Проверьте сеть и доступность Git. Приложение продолжает работать.' }, 502)
      } finally { checking = false }
    }
    if (body?.action !== 'install' || !offered || offered.target !== body.target ||
        Date.now() > offered.expires || busy()) return json({ error: 'Проверьте обновления заново.' }, 409)
    const target = offered.target
    offered = null
    if (blocked) {
      const reason = await blocked()
      if (reason || busy()) return json({ error: reason || 'Операция уже выполняется.' }, 409)
    }
    try { schedule(target) } catch { return json({ error: 'Не удалось передать запрос программе запуска.' }, 500) }
    return json({ accepted: true }, 202)
  }
}

export function registerUpdate(ctx, pending, stop) {
  const { BPC_INSTALL_ROOT: root, BPC_UPDATE_TICKET: ticket, BPC_REVISION: revision } = process.env
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/update', methods: ['POST'], requestBody: 'buffered',
    fetch: updateEndpoint({
      origin: () => ctx.get('webServer').getOrigin(),
      supported: () => Boolean(root && ticket && typeof ctx.get('appExit') === 'function'),
      busy: pending,
      blocked: async () => {
        const stores = await ctx.get('agents3KeyProviders')?.list()
        if (stores?.some(store => store.pending)) return 'Завершите настройку ключей и повторите обновление.'
        if (ctx.get('agents')?.list().some(agent => agent.status === 'running'))
          return 'Выполняется задача. Дождитесь её завершения и нажмите «Обновить BPC» снова.'
      },
      inspect: () => inspectUpdate(root, revision),
      schedule(target) {
        writeFileSync(ticket, target, { flag: 'wx' })
        stop()
      },
    }),
  }))
}
