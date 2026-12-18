import { desktopProvider } from './controls.js'
import { PROTECTED_CREDENTIALS, defaultProtectedCredentialStore } from './atlassian-credentials.js'

export const name = 'agents3-bpc-credentials'
export const inject = ['connection', 'tools']
const noStore = { 'Cache-Control': 'no-store' }

// Catch accidental legacy commands before dispatch. This cannot isolate arbitrary
// user processes. The broker enforces its own origin, scope and approval checks.
const hosts = Object.values(PROTECTED_CREDENTIALS).map(spec => new URL(spec.origin).hostname)
const protectedFiles = /bpc-credential-(?:vault|broker)|Start-BpcCredentialBroker|agents3-atlassian\.json|\.credentials\.ya?ml|(?:jira|confluence)[_-]token\.txt/i
const legacy = /\bjx\.ps1\b|_cf_work[\\/][^\\/\r\n]*\.py\b|Git Confluence[\\/]sync\.py\b|(?:jira|confluence|atlassian|cf_|broker_)[\w.-]*\.(?:ps1|py|cmd|bat|[cm]?js|sh)\b|\bBPC_(?:JIRA|CONFLUENCE)\b|\/rest\/api\/(?:2\/|content\b)|\/api\/agents3\/key-providers/i
const blocked = 'Используйте только atlassian_connections и инструменты jira_* или confluence_*. Доступом управляет пользователь в «Ключи → БПЦ».'
export function vaultGuard({ name, arguments: args }) {
  if (!args || typeof args !== 'object') return
  const shell = ['pwsh', 'bash', 'powershell', 'shell', 'terminal', 'exec_command'].includes(name)
  const web = name === 'web_fetch' || name === 'web_search'
  const text = shell ? String(args.command ?? args.cmd ?? '') : web ? JSON.stringify(args) : ''
  if (protectedFiles.test(text) || protectedFiles.test(args.path ?? args.file_path ?? args.draft_path ?? '')) return blocked
  if (text && (hosts.some(host => text.toLowerCase().includes(host)) || legacy.test(text))) return blocked
}

export function apply(ctx) {
  ctx.tools.guard(vaultGuard)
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
