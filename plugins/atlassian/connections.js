import { workspaceConnections } from './atlassian-client.js'
import { apply as applyTools } from './atlassian-tools.js'

export const name = 'agents3-connections'
export const inject = ['connection']
const noStore = { 'Cache-Control': 'no-store' }

async function describe(ctx, workspace) {
  const store = ctx.get('agents3ProtectedCredentials')
  // This settings view describes the BPC preset. Tool calls independently
  // check the session's actual preset before resolving protected credentials.
  const configured = await workspaceConnections(workspace, undefined, store, false, 'bpc')
  const credentials = ctx.get('credentials')
  const connections = await Promise.all(configured.connections.map(async row => {
    const protectedSpec = store?.spec(row.credential)
    const protectedStatus = protectedSpec ? await store.status(row.credential) : null
    const present = protectedSpec
      ? protectedStatus.configured
      : (await credentials?.describe(row.credential))?.configured === true
    const write = row.write && (!protectedSpec || protectedStatus.writeEnabled)
    return {
      id: row.id,
      kind: row.kind,
      baseUrl: row.baseUrl,
      write,
      keys: row.keys,
      credential: row.credential,
      credentialPresent: present,
      ...(protectedSpec ? {
        credentialSource: protectedStatus.source,
        credentialState: protectedStatus.state,
        credentialInstruction: protectedStatus.instruction,
      } : {}),
      status: !present ? 'credential-missing' : write ? 'ready' : 'write-disabled',
      operations: !present ? [] : row.kind === 'jira'
        ? (write ? ['чтение', 'запись'] : ['чтение'])
        : (write ? ['чтение', 'публикация'] : ['чтение']),
      ...(present ? {} : { reason: protectedSpec ? protectedStatus.instruction : 'нужен секрет ' + row.credential }),
    }
  }))
  return { workspace, status: configured.status, connections }
}

export function apply(ctx) {
  ctx.provide('agents3Atlassian', { apply: applyTools, describe: workspace => describe(ctx, workspace) })
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/workspace-connections',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const workspace = new URL(request.url).searchParams.get('workspace')
      if (!workspace) {
        return Response.json({ error: 'workspace is required' }, { status: 400, headers: noStore })
      }
      try {
        return Response.json(await describe(ctx, workspace), { headers: noStore })
      } catch (error) {
        return Response.json({ error: error.message }, { status: 422, headers: noStore })
      }
    },
  }))
}
