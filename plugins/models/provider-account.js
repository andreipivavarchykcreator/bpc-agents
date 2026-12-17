import { createHmac, randomUUID } from 'node:crypto'

export const deepseekOrigin = 'https://api.deepseek.com'

export const providerSettings = ctx => ctx.settings.describe({ redactSecrets: true })
  .find(namespace => namespace.ns === 'llm-pi-ai')

export const deepSeekSettings = ctx => ctx.settings.describe({ redactSecrets: true })
  .find(namespace => namespace.ns === 'llm-deepseek')

export function isOfficialDeepSeek(ctx, config) {
  const environment = ctx.get('launchEnvironment')
  const endpoint = config.baseURL ?? (environment ? environment.get('DEEPSEEK_BASE_URL')?.value : process.env.DEEPSEEK_BASE_URL)
  return endpoint === undefined || URL.parse(endpoint)?.origin === deepseekOrigin
}

const decimal = value => (typeof value === 'number' || typeof value === 'string') && /^-?\d+(\.\d+)?$/.test(String(value))
const currencyCode = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value)

const encode = value => encodeURIComponent(value).replace(/[!'()*]/g,
  char => '%' + char.charCodeAt(0).toString(16).toUpperCase())

async function readQwenAccount(ctx, signal, fetcher) {
  const environment = ctx.get('launchEnvironment')
  const env = name => environment?.get(name)?.value ?? process.env[name]
  const [id, secret, token] = await Promise.all([
    'ALIBABA_CLOUD_ACCESS_KEY_ID',
    'ALIBABA_CLOUD_ACCESS_KEY_SECRET',
    'ALIBABA_CLOUD_SECURITY_TOKEN',
  ].map(async name => (await ctx.credentials.resolve(name))?.value ?? env(name)))
  if (!id || !secret) return { status: 'no-billing-key' }

  const now = new Date()
  const month = new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 7)
  const product = env('QWEN_BILLING_PRODUCT_CODE')?.trim()
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(8000)])
  async function query(action, parameters = {}) {
    const fields = {
      ...parameters,
      AccessKeyId: id, Action: action, Format: 'JSON', Version: '2017-12-14',
      SignatureMethod: 'HMAC-SHA1', SignatureVersion: '1.0', SignatureNonce: randomUUID(),
      Timestamp: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      ...(token ? { SecurityToken: token } : {}),
    }
    const canonical = Object.keys(fields).sort().map(key => encode(key) + '=' + encode(fields[key])).join('&')
    const signature = createHmac('sha1', secret + '&').update('GET&%2F&' + encode(canonical)).digest('base64')
    const response = await fetcher('https://business.ap-southeast-1.aliyuncs.com/?' + canonical + '&Signature=' + encode(signature), {
      redirect: 'error', signal: requestSignal,
    })
    if (!response.ok) throw new Error('Billing API request failed')
    const body = await response.json()
    if (body.Success !== true || !body.Data) throw new Error('Billing API returned an error')
    return body.Data
  }

  const [balance, bill] = await Promise.allSettled([
    query('QueryAccountBalance'),
    product ? query('QueryBillOverview', { BillingCycle: month }) : undefined,
  ])
  signal.throwIfAborted()
  const data = balance.status === 'fulfilled' ? balance.value : null
  const balances = currencyCode(data?.Currency) && decimal(data.AvailableAmount)
    ? [{ currency: data.Currency, total: String(data.AvailableAmount) }] : []
  const items = bill.status === 'fulfilled' ? bill.value?.Items?.Item : null
  const matching = Array.isArray(items) ? items.filter(item => item.ProductCode === product) : []
  const totals = new Map()
  if (matching.every(item => currencyCode(item.Currency) && decimal(item.PretaxAmount))) {
    for (const item of matching) totals.set(item.Currency, (totals.get(item.Currency) ?? 0) + Number(item.PretaxAmount))
  }
  const monthlySpend = Array.from(totals, ([currency, total]) => ({ currency, total: String(total) }))
  return {
    status: balances.length || monthlySpend.length ? 'ready' : 'unavailable',
    balances, monthlySpend, month,
    spendStatus: product ? monthlySpend.length ? 'ready' : 'unavailable' : 'no-product-code',
    ...(balances.length || monthlySpend.length ? { updatedAt: now.toISOString() } : {}),
  }
}

const endpoints = {
  moonshotai: { baseURL: 'https://api.moonshot.ai/v1', path: 'users/me/balance', key: 'MOONSHOT_API_KEY' },
  routerai: { baseURL: 'https://routerai.ru/api/v1', path: 'credits', key: 'ROUTERAI_API_KEY' },
  'opencode-go': { baseURL: 'https://opencode.ai/inference/go/v1', path: 'usage', key: 'OPENCODE_API_KEY' },
}

export async function readProviderAccount(ctx, provider, signal, readDeepSeek, fetcher = fetch) {
  try {
    if (provider === 'deepseek-official') return await readDeepSeek(ctx, signal, fetcher)
    if (provider === 'qwencloud') return await readQwenAccount(ctx, signal, fetcher)
    if (!Object.hasOwn(endpoints, provider)) return { status: 'unsupported' }
    const source = endpoints[provider]
    const config = providerSettings(ctx)?.value?.providers?.[provider]
    if (!config || (config.baseURL && config.baseURL.replace(/\/$/, '') !== source.baseURL)) return { status: 'unsupported' }
    const credential = await ctx.credentials.resolve(config.apiKeyEnv ?? source.key)
    if (!credential?.value) return { status: 'no-key' }
    const response = await fetcher(`${source.baseURL}/${source.path}`, {
      headers: { Authorization: `Bearer ${credential.value}` }, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    })
    if (!response.ok) return { status: 'unavailable' }
    const body = await response.json()
    if (provider === 'opencode-go') {
      const limits = Object.fromEntries(['rolling', 'weekly', 'monthly'].flatMap(window => {
        const meter = body.usage?.[window]
        return Number.isInteger(meter?.percent) && meter.percent >= 0 && meter.percent <= 100
          ? [[window, {
            percent: meter.percent,
            ...(typeof meter.status === 'string' && meter.status ? { status: meter.status } : {}),
            resetsAt: typeof meter.resetsAt === 'string' && Number.isFinite(Date.parse(meter.resetsAt)) ? meter.resetsAt : null,
          }]]
          : []
      }))
      return Object.keys(limits).length ? { status: 'ready', limits } : { status: 'unavailable' }
    }
    if (provider === 'moonshotai') {
      const value = body.data?.available_balance
      return body.code === 0 && body.status === true && decimal(value)
        ? { status: 'ready', balances: [{ currency: 'USD', total: String(value) }] } : { status: 'unavailable' }
    }
    const { credits, total_credits: totalCredits, total_usage: used } = body.data ?? {}
    // RouterAI's balance example also accepts total_credits when the response omits usage.
    const balance = credits ?? (used == null ? totalCredits : undefined)
    if (!decimal(balance)) return { status: 'unavailable' }
    const currency = 'RUB'
    return {
      status: 'ready', balances: [{ currency, total: String(balance) }],
      ...(decimal(used) ? { spend: { currency, total: String(used) } } : {}),
    }
  } catch {
    signal.throwIfAborted()
    return { status: 'unavailable' }
  }
}
