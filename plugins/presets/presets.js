import { registerPresetSettings } from './preset-settings.js'
import { readinessRows } from './preset-readiness.js'
export const name = 'agents3-presets'
export const inject = ['connection', 'sessionQuery']
const noStore = { 'Cache-Control': 'no-store' }

export function apply(ctx) {
  ctx.inject(['connection', 'configEditor'], scope => {
    scope.effect(() => registerPresetSettings(scope))
  })

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/preset-readiness',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const workspace = new URL(request.url).searchParams.get('workspace') ?? ''
      let connections
      if (workspace) {
        try {
          const integration = ctx.get('agents3Atlassian')
          const result = await integration?.describe(workspace)
          const rows = result?.connections ?? []
          const missing = rows.filter(row => !row.credentialPresent)
          const managed = missing.filter(row => row.credentialSource)
          connections = {
            total: rows.length, missing: missing.length, status: result?.status,
            protectedMissing: [...new Set(managed.map(row => row.credential))],
            instruction: managed[0]?.credentialInstruction,
          }
        } catch (error) {
          connections = { total: 0, missing: 0, error: error.message }
        }
      }
      const model = ctx.get('agents3Models')?.defaultModel() ?? null
      return Response.json({
        workspace,
        connections,
        model,
        rows: readinessRows({ connections, model }),
      }, { headers: noStore })
    },
  }))
}
