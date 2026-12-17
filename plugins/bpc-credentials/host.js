import { desktopProvider } from './controls.js'
import { defaultProtectedCredentialStore } from './atlassian-credentials.js'

export const name = 'agents3-bpc-credentials'
export const inject = ['connection']
const noStore = { 'Cache-Control': 'no-store' }

export function apply(ctx) {
  ctx.provide('agents3ProtectedCredentials', defaultProtectedCredentialStore)
  ctx.inject(['agents3KeyProviders'], scope => {
    scope.effect(() => {
      const provider = desktopProvider()
      const unregister = scope.get('agents3KeyProviders').register(provider)
      return () => { unregister(); provider.dispose() }
    })
  })
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/bpc-credentials',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      return Response.json({ credentials: await defaultProtectedCredentialStore.statusAll() }, { headers: noStore })
    },
  }))
}
