import { registerUpdate } from './update.js'
import { randomUUID } from 'node:crypto'

export const name = 'agents3-lifecycle'
export const inject = ['connection']
const noStore = { 'Cache-Control': 'no-store' }
/** Exit code Start-Agents.ps1 treats as "stop and start again". */
const restartExitCode = 75
/** This process incarnation; a changed id proves the server was restarted. */
const bootId = randomUUID()
const startedAt = new Date().toISOString()
let restartPending = false

function registerLifecycle(ctx) {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/lifecycle',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      return Response.json({
        bootId,
        startedAt,
        restartPending,
        revision: process.env.BPC_REVISION || null,
        updateResult: process.env.BPC_UPDATE_RESULT || null,
        updateError: process.env.BPC_UPDATE_ERROR || null,
      }, { headers: noStore })
    },
  }))
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/restart',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch() {
      if (restartPending) {
        return Response.json({ error: 'Перезапуск уже выполняется. Дождитесь ответа сервера.' },
          { status: 409, headers: noStore })
      }
      const exit = ctx.get('appExit')
      if (typeof exit !== 'function') {
        return Response.json({ error: 'Этот экземпляр не поддерживает штатное завершение. Запустите Start-Agents.cmd заново.' },
          { status: 503, headers: noStore })
      }
      restartPending = true
      // The launcher owns the loop: it sees code 75, waits for this process to
      // release the port, and starts the same profile on the same port again.
      // The response must reach the browser before the tree is disposed.
      setTimeout(() => exit(restartExitCode), 1000)
      return Response.json({ accepted: true, restarting: true }, { status: 202, headers: noStore })
    },
  }))
}

function registerShutdown(ctx) {
  let timer = null
  ctx.effect(() => () => clearTimeout(timer))
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/shutdown',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const body = await request.json().catch(() => null)
      // An older browser tab can still send a bodyless pagehide beacon.
      if (body?.force !== true) return new Response(null, { status: 204, headers: noStore })
      const exit = ctx.get('appExit')
      if (typeof exit !== 'function') {
        return Response.json({ error: 'Этот экземпляр не поддерживает штатное завершение.' },
          { status: 503, headers: noStore })
      }
      if (restartPending) return new Response(null, { status: 409, headers: noStore })
      restartPending = true
      if (timer === null) timer = setTimeout(() => exit(0), 1000)
      return new Response(null, { status: 204, headers: noStore })
    },
  }))
}

export function apply(ctx) {
  registerLifecycle(ctx)
  registerShutdown(ctx)
  registerUpdate(ctx, () => restartPending, () => {
    restartPending = true
    const exit = ctx.get('appExit')
    setTimeout(() => exit(76), 1000)
  })
}
