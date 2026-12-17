import { collectAnswerRoutes, collectSessionSkills } from './session-answers.js'
import { summarizeProgress } from './session-progress.js'

export const name = 'agents3-sessions'
export const inject = ['connection', 'sessionQuery']
const noStore = { 'Cache-Control': 'no-store' }

export function apply(ctx) {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/session-answers',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const sessionId = new URL(request.url).searchParams.get('sessionId')
      if (!sessionId) {
        return Response.json({ error: 'sessionId is required' }, { status: 400, headers: noStore })
      }
      try {
        const observation = await ctx.sessionQuery.observeSession(sessionId, {
          signal: AbortSignal.timeout(15_000),
          projectionMode: 'none',
        })
        try {
          const result = new URL(request.url).searchParams.get('view') === 'skills'
            ? collectSessionSkills(observation.events)
            : { answers: collectAnswerRoutes(observation.events) }
          return Response.json(result, { headers: noStore })
        } finally {
          observation[Symbol.dispose]?.()
        }
      } catch {
        return Response.json({ error: 'session is unavailable' }, { status: 503, headers: noStore })
      }
    },
  }))

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/session-progress',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const sessionId = new URL(request.url).searchParams.get('sessionId')
      if (!sessionId) {
        return Response.json({ error: 'sessionId is required' }, { status: 400, headers: noStore })
      }
      try {
        const observation = await ctx.sessionQuery.observeSession(sessionId, {
          signal: AbortSignal.timeout(15_000),
          projectionMode: 'none',
        })
        try {
          return Response.json(
            summarizeProgress(observation.events, { live: observation.source === 'live' }),
            { headers: noStore },
          )
        } finally {
          observation[Symbol.dispose]?.()
        }
      } catch {
        return Response.json({ error: 'session is unavailable' }, { status: 503, headers: noStore })
      }
    },
  }))
}
