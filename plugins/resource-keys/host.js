export const name = 'agents3-resource-keys'
export const inject = ['connection', 'webServer']
const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// A provider owns its protected references, presentation and a fixed action map.
// Only public status fields cross the browser boundary.
export function keyProviders() {
  const providers = new Map()
  const owners = new Map()
  return {
    owns: ref => owners.has(ref.toUpperCase()),
    register(provider) {
      const { id, resources } = provider
      const refs = resources.map(r => r.ref.toUpperCase())
      if (providers.has(id) || refs.some(ref => owners.has(ref)) || new Set(refs).size !== refs.length)
        throw new Error('Duplicate resource key provider or reference')
      providers.set(id, provider)
      for (const ref of refs) owners.set(ref, id)
      return () => {
        if (providers.get(id) !== provider) return
        providers.delete(id)
        for (const ref of refs) owners.delete(ref)
      }
    },
    async list() {
      return Promise.all([...providers.values()].map(async ({ id, title, resources, actions, status }) => {
        const base = { id, title, resources: resources.map(({ ref, label }) => ({ ref, label })) }
        try {
          const info = await status()
          return { ...base, message: info.message, pending: !!info.pending,
            resources: base.resources.map(row => ({ ...row, state: info.states[row.ref] })),
            actions: info.allowed.map(key => {
              const action = actions.get(key)
              return { key, label: info.labels?.[key] ?? action.label, resource: action.resource }
            }) }
        } catch { return { ...base, message: 'Не удалось получить статус.', actions: [] } }
      }))
    },
    async run(id, key) {
      const provider = providers.get(id)
      const action = provider?.actions.get(key)
      if (!action || !(await provider.status()).allowed.includes(key)) return false
      return await action.run()
    },
  }
}

export function endpoint(providers, getOrigin, canStore) {
  return async request => {
    if (request.method === 'GET') return json({ local: canStore(), providers: await providers.list() })
    const origin = new URL(getOrigin())
    if (request.method !== 'POST' || !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname) ||
        request.headers.get('origin') !== origin.origin || request.headers.get('x-agents3-keys') !== '1' ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/json') return json({}, 403)
    const data = await request.json().catch(() => null)
    if (!data || typeof data.id !== 'string' || typeof data.action !== 'string' ||
        Object.keys(data).length !== 2) return json({}, 400)
    try {
      return await providers.run(data.id, data.action) ? json({ accepted: true }, 202) : json({}, 409)
    } catch { return json({}, 503) }
  }
}

export function apply(ctx) {
  const providers = keyProviders()
  ctx.provide('agents3KeyProviders', providers)
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/agents3/key-providers', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: endpoint(providers, () => ctx.get('webServer').getOrigin(), () => ctx.get('credentials')?.protectsResourceKeys === true),
  }))
}
