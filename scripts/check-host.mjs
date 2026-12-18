// Mounted only in a disposable DSH_HOME by releases.mjs.
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const name = 'agents3-startup-check'
export const inject = ['agentPresets', 'tools', 'skills']
export function apply(ctx) {
  const home = process.env.DSH_HOME
  const unified = process.env.AGENTS3_UNIFIED === '1'
  const legacy = process.env.AGENTS3_LEGACY === '1'
  const timer = setTimeout(async () => {
    let code = 1
    let stage = 'plugins'
    try {
      if (!legacy) {
        for (const service of ['agents3Atlassian', 'agents3Models', 'agents3ProtectedCredentials', 'credentials']) {
          if (!ctx.get(service)) throw new Error('Missing ' + service)
        }
        stage = 'protected credentials'
        const credentials = ctx.get('credentials')
        if ((await credentials.describe('BPC_JIRA')).writable !== false ||
            (await credentials.describe('BPC_CONFLUENCE')).writable !== false) throw new Error('BPC provider missing')
        if (process.env.BPC_CHECK_GUARD === '1') {
          stage = 'Atlassian access policy'
          const blocked = ctx.tools.checkGuards({ name: 'pwsh', arguments: { command: './jira.ps1' } })
          if (!blocked?.reason.includes('atlassian_connections')) throw new Error('Missing vault guard')
        }
        if (process.env.AGENTS3_TEST_DPAPI === '1') {
          stage = 'DPAPI'
          await credentials.set('AGENTS3_FIXTURE', 'offline-demo')
          if ((await credentials.resolve('AGENTS3_FIXTURE'))?.value !== 'offline-demo') throw new Error('DPAPI')
          await credentials.unset('AGENTS3_FIXTURE')
        }
      }
      const clients = ctx.get('clientModules')
      for (const id of [...(unified ? ['plugin-catalog'] : []), 'aether', 'aether-navigation', 'aether-model-usage', 'resource-keys-ui',
        'shutdown-ui', 'provider-settings-ui', 'preset-editor', 'session-config-ui', 'session-alert-ui']) {
        stage = 'client agents3-' + id
        if (!clients?.clientPath('agents3-' + id)) throw new Error('Missing client')
      }
      const origin = ctx.get('webServer').getOrigin()
      if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Expected loopback server')
      stage = 'disposable web login'
      const entries = []
      ctx.emit(ctx.get('webServer'), 'webserver/entry-url', origin, entries)
      const entry = entries.find(item => item.open && new URL(item.url).origin === new URL(origin).origin)
      if (!entry) throw new Error('No local web entry')
      const login = await fetch(entry.url, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
      const cookie = login.headers.getSetCookie().map(line => line.split(';')[0]).join('; ')
      if (!cookie) throw new Error('No login cookie')
      await login.body?.cancel()
      for (const [path, status] of Object.entries({
        'lifecycle': 200, 'model-usage': 200, 'preset-readiness': 200,
        'bpc-credentials': 200, 'session-answers': 400, 'workspace-connections': 400,
      })) {
        stage = 'API ' + path
        const response = await fetch(new URL('/api/agents3/' + path, origin), {
          signal: AbortSignal.timeout(process.env.AGENTS3_HISTORY ? 90000 : 15000), redirect: 'error', headers: { cookie, origin },
        })
        if (response.status !== status) {
          stage += ' HTTP ' + response.status
          throw new Error('Unexpected API status')
        }
        await response.json()
      }
      if (process.env.AGENTS3_KEY_UI === '1') {
        stage = 'resource key providers'
        const endpoint = new URL('/api/agents3/key-providers', origin)
        const response = await fetch(endpoint, { headers: { origin, cookie } })
        const data = await response.json()
        if (data.local !== (process.platform === 'win32') || !data.providers.some(p => p.id === 'bpc' && p.actions.some(a => a.key === 'setup')))
          throw new Error('Key provider missing')
        stage = 'key action validation'
        const invalid = await fetch(endpoint, { method: 'POST', headers: { origin: endpoint.origin, cookie,
          'Content-Type': 'application/json', 'X-Agents3-Keys': '1' }, body: JSON.stringify({ id: 'bpc', action: 'invalid' }) })
        if (invalid.status !== 409) {
          stage += ' HTTP ' + invalid.status
          throw new Error('Unexpected response')
        }
      }
      if (process.env.BPC_DEEPSEEK_ONLY === '1') {
        stage = 'DeepSeek model providers'
        const llm = ctx.get('llm')
        const active = llm.listProviders().map(row => row.id)
        const choices = (await llm.listConfigurableProviders()).map(row => row.provider)
        const allowed = id => id === 'deepseek-official' || id === 'deepseek-account'
        for (const items of [active, choices]) {
          if (!items.includes('deepseek-official') || !items.every(allowed)) throw Error('Unexpected provider')
        }
        if (!allowed(ctx.get('agentDefaultModel')?.currentSelection()?.provider)) throw Error('Missing DeepSeek default')
      }
      const result = []
      stage = 'preset inventory'
      const presets = (await ctx.agentPresets.list()).map(item => item.id)
      if (presets.length !== 1 || presets[0] !== 'bpc' || ctx.agentPresets.defaultId !== 'bpc') throw new Error('BPC must be the only default preset')
      for (const id of presets) {
        stage = id
        await using scope = await ctx.agentPresets.acquireScope(id)
        const tools = ctx.tools.getAll(scope.key).map(t => t.name)
        if (!tools.length) throw new Error('No tools')
        if (id !== 'cordis') {
          for (const tool of ['jira_search', 'jira_get_issue', 'confluence_search', 'confluence_get_page', 'atlassian_connections']) {
            if (!tools.includes(tool)) throw new Error('Missing ' + tool)
          }
          for (const tool of [...(unified ? ['jira_tree'] : []), 'jira_write_issue', 'jira_transition_issue', 'jira_link_issues', 'confluence_publish']) {
            if (tools.includes(tool) !== (unified || id === 'agents3-atlassian')) throw new Error('Unexpected permissions ' + tool)
          }
          stage = id + ' skills'
          const skills = await ctx.skills.list({
            scope: scope.key, cwd: join(process.env.AGENTS3_WORKSPACES, 'deepseek-harness/default-workspace'), signal: AbortSignal.timeout(8000),
          })
          const bundled = skills.filter(s => s.provider === 'agents3')
          if (unified) {
            stage = 'draw.io templates'
            const dir = join(home, 'profiles/web/node_modules/agents3-skills/skills/requirements-diagrams')
            if (!bundled.some(s => s.name === 'requirements-diagrams') ||
                !['flow.drawio', 'rules.drawio'].every(file => existsSync(join(dir, file)))) throw new Error('Missing diagram skill')
          }
          stage = id + ' skills'
          if (bundled.length < 10 || !bundled.some(s => s.name === 'atlassian-workflow')) throw new Error('Missing skills')
          const cwd = join(process.env.AGENTS3_WORKSPACES, 'deepseek-harness/default-workspace')
          for (const name of ['bpc-atlassian','bpc-delivery','bpc-figma','bpc-fsd','bpc-jira','bpc-risk']) {
            stage = name
            if (!skills.some(s => s.name === name)) throw new Error('Missing BPC skill')
          }
          stage = 'BPC workspace'
          if (!existsSync(join(cwd, 'BPC-Workflow/workflow/REDESIGN.md'))) throw new Error('Missing workflow')
          const status = await ctx.get('agents3Atlassian').describe(cwd)
          if (status.connections.length !== 2) throw new Error('Missing connections')
          if (tools.includes('bpc_guide')) {
            stage = 'BPC outside default workspace'
            const outside = process.env.AGENTS3_WORKSPACES
            const other = await ctx.get('agents3Atlassian').describe(outside)
            if (other.connections.length !== 2) throw new Error('Missing BPC preset connections')
            const portable = await ctx.skills.list({ scope: scope.key, cwd: outside, signal: AbortSignal.timeout(8000) })
            if (new Set(portable.filter(s => s.provider === 'agents3' && s.name.startsWith('bpc-')).map(s => s.name)).size !== 6)
              throw new Error('Missing bundled BPC skills')
            if (process.env.BPC_CHECK_SESSION === '1') {
              stage = 'create test session'
              const handle = await ctx.get('agents').create({
                sessionId: 'session-' + crypto.randomUUID(),
                meta: { cwd: outside, agentPreset: id },
                setup: async agentCtx => { await ctx.agentPresets.mount(agentCtx, id) },
              })
              try {
                const call = (name, args) => ctx.tools.getAll(scope.key).find(t => t.name === name)
                  .execute(args, { agent: handle.agent, signal: AbortSignal.timeout(8000) })
                stage = 'BPC session connections'
                const listed = await call('atlassian_connections', {})
                if (listed.connections.length !== 2) throw Error('Missing connections')
                stage = 'BPC session template'
                const guide = await call('bpc_guide', { file: 'RedesignParent.txt' })
                if (!guide.text.includes('Errors and notifications')) throw Error('Missing guide')
                stage = 'dispose test session'
              } finally { await handle.dispose() }
            }
          }
        }
        result.push(id)
      }
      writeFileSync(join(home, 'check.json'), JSON.stringify({ ok: true, presets: result }))
      code = 0
    } catch (error) {
      writeFileSync(join(home, 'check.json'), JSON.stringify({ ok: false, stage, error: error.name }))
    } finally {
      const exit = ctx.get('appExit')
      if (exit) exit(code)
      else process.exit(code)
    }
  }, 1500)
  ctx.effect(() => () => clearTimeout(timer))
}
