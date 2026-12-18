// Constrained local broker for BPC Jira and Confluence PATs. The broker holds
// the decrypted secrets, performs HTTPS itself and returns only sanitized
// results. It never offers an endpoint that returns a secret.
import { inScope, pageToVerify, responseInScope } from './scope.js'
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { PROTECTED_CREDENTIALS } from './bpc-credential-specs.js'

const MAX_REQUEST_BYTES = 1024 * 1024
const MAX_RESPONSE_BYTES = 6 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024
const DOWNLOAD_TIMEOUT_MS = 120000
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT'])
const ALLOWED_PATH = /^\/rest\/api\//
const DOWNLOAD_PATH = /^\/download\/attachments\/[1-9]\d{0,29}\/[^/]+$/
const REDACTED = '[redacted]'
const REQUEST_TIMEOUT_MS = 20000

class RequestError extends Error {
  constructor(code, status = 400) {
    super(code)
    this.name = 'RequestError'
    this.code = code
    this.status = status
  }
}

function sendJson(response, status, value) {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  response.end(body)
}

function isAuthorized(request, tokenBytes) {
  const header = request.headers.authorization
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false
  const supplied = Buffer.from(header.slice(7), 'utf8')
  if (supplied.length !== tokenBytes.length) return false
  return timingSafeEqual(supplied, tokenBytes)
}

function readRequestBody(request, limit = MAX_REQUEST_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    let finished = false
    const fail = error => {
      if (finished) return
      finished = true
      reject(error)
    }
    request.on('data', chunk => {
      if (finished) return
      bytes += chunk.length
      if (bytes > limit) {
        fail(new RequestError('invalid-request', 413))
        request.resume()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (finished) return
      finished = true
      resolve(Buffer.concat(chunks).toString('utf8'))
    })
    request.on('error', fail)
  })
}

function validateRequest(payload, specs) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new RequestError('invalid-request')
  }
  const { target, method, url, body } = payload
  const spec = typeof target === 'string' && Object.hasOwn(specs, target) ? specs[target] : undefined
  if (!spec || !ALLOWED_METHODS.has(method) || typeof url !== 'string') {
    throw new RequestError('invalid-request')
  }
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new RequestError('invalid-request')
  }
  if (parsed.protocol !== 'https:' || parsed.origin !== spec.origin || parsed.username ||
      parsed.password || parsed.hash || !(ALLOWED_PATH.test(parsed.pathname) ||
        (spec.kind === 'confluence' && DOWNLOAD_PATH.test(parsed.pathname)))) {
    throw new RequestError('invalid-request')
  }
  if (body !== undefined && body !== null && typeof body !== 'string') {
    throw new RequestError('invalid-request')
  }
  if (body !== undefined && body !== null && Buffer.byteLength(body, 'utf8') > 256 * 1024) {
    throw new RequestError('invalid-request', 413)
  }
  return { target, spec, method, url: parsed, body: body ?? null }
}

async function readResponseBytes(response, limit = MAX_RESPONSE_BYTES) {
  if (!response.body) return Buffer.alloc(0)
  const reader = response.body.getReader()
  const chunks = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > limit) throw new RequestError('response-too-large', 502)
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  return Buffer.concat(chunks)
}

async function readResponseText(response, limit = MAX_RESPONSE_BYTES) {
  return (await readResponseBytes(response, limit)).toString('utf8')
}

function isRedirectError(error) {
  const message = String(error?.cause?.message ?? error?.message ?? '')
  return /redirect/i.test(message)
}

function authenticatedUser(kind, text) {
  let user
  try { user = JSON.parse(text) } catch { return false }
  if (kind === 'confluence' && user?.type !== 'known') return false
  const id = kind === 'jira' ? user?.key || user?.name : user.userKey || user.username
  return typeof id === 'string' && !!id.trim() && id.trim().toLowerCase() !== 'anonymous'
}

async function performRequest({ secrets, fetcher }, { target, spec, method, url, body }, checkLogin = false) {
  const secret = secrets[target]
  if (typeof secret !== 'string' || !secret) {
    return { status: 409, body: { error: 'missing-credential' } }
  }
  const download = spec.kind === 'confluence' && method === 'GET' && DOWNLOAD_PATH.test(url.pathname)
  const headers = {
    Authorization: 'Bearer ' + secret,
    Accept: download ? '*/*' : 'application/json',
    'Accept-Encoding': 'identity',
  }
  if (body !== null) headers['Content-Type'] = 'application/json; charset=utf-8'
  let response
  try {
    response = await fetcher(url.href, {
      method,
      headers,
      body: body ?? undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(download ? DOWNLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    return { status: 200, body: { error: isRedirectError(error) ? 'redirect' : 'network' } }
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {})
    return { status: 200, body: { error: 'redirect', upstreamStatus: response.status } }
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    return { status: 200, body: { status: response.status, body: null } }
  }
  try {
    if (download) {
      const bytes = await readResponseBytes(response, MAX_DOWNLOAD_BYTES)
      const contentType = response.headers.get('content-type') || 'application/octet-stream'
      if (bytes.includes(secret) || contentType.includes(secret)) throw new RequestError('invalid-request')
      return { status: 200, body: {
        status: response.status,
        body: null,
        bodyBase64: bytes.toString('base64'),
        encoding: 'base64',
        contentType,
      } }
    }
    let text = await readResponseText(response)
    if (checkLogin) {
      // The identity response never leaves the helper, including for unexpected HTTP 200 pages.
      return { status: 200, body: { status: response.status,
        authenticated: response.status === 200 && authenticatedUser(spec.kind, text) } }
    }
    if (!responseInScope({ spec, method, url }, text)) return { status: 403, body: { error: 'invalid-request' } }
    if (text.includes(secret)) text = text.split(secret).join(REDACTED)
    return { status: 200, body: { status: response.status, body: text } }
  } catch (error) {
    return { status: 200, body: { error: error instanceof RequestError ? error.code : 'network' } }
  }
}

/**
 * Create the local broker HTTP handler/server.
 * @param {{secrets: Record<string,string>, token: string, fetcher?: Function,
 *   specs?: Record<string, object>}} options
 */
export function createBrokerService({ secrets, token, fetcher = fetch, specs = PROTECTED_CREDENTIALS, authorizeWrite, onLock } = {}) {
  if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) {
    throw new Error('Broker secrets are required.')
  }
  if (typeof token !== 'string' || !token) throw new Error('A broker token is required.')
  const tokenBytes = Buffer.from(token, 'utf8')
  let locked = false
  let writing = false
  const server = createServer(async (request, response) => {
    let ownsWrite = false
    try {
      if (!isAuthorized(request, tokenBytes)) {
        sendJson(response, 401, { error: 'unauthorized' })
        return
      }
      if (locked) return sendJson(response, 409, { error: 'locked' })
      const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
      if (request.method === 'POST' && path === '/lock' && onLock) {
        if (writing) return sendJson(response, 409, { error: 'busy' })
        locked = true
        response.once('finish', onLock)
        return sendJson(response, 200, { locked: true })
      }
      if (request.method === 'GET' && path === '/status') {
        const targets = Object.fromEntries(Object.keys(specs).map(name =>
          [name, typeof secrets[name] === 'string' && secrets[name].length > 0]))
        sendJson(response, 200, { targets, writeEnabled: !!authorizeWrite })
        return
      }
      if (request.method === 'POST' && path.startsWith('/check/')) {
        const target = path.slice('/check/'.length)
        if (!Object.hasOwn(specs, target)) return sendJson(response, 400, { error: 'invalid-request' })
        const spec = specs[target]
        const url = new URL(spec.kind === 'jira' ? '/rest/api/2/myself' : '/rest/api/user/current', spec.origin)
        const result = await performRequest({ secrets, fetcher }, { target, spec, method: 'GET', url, body: null }, true)
        return sendJson(response, result.status, result.body)
      }
      if (request.method === 'POST' && path === '/request') {
        let payload
        try {
          payload = JSON.parse(await readRequestBody(request))
        } catch (error) {
          sendJson(response, error instanceof RequestError ? error.status : 400, { error: 'invalid-request' })
          return
        }
        let parsed
        try {
          parsed = validateRequest(payload, specs)
        } catch (error) {
          sendJson(response, error instanceof RequestError ? error.status : 400, { error: 'invalid-request' })
          return
        }
        if (!inScope(parsed) || (parsed.method !== 'GET' && !authorizeWrite)) {
          return sendJson(response, 403, { error: 'invalid-request' })
        }
        if (locked || (parsed.method !== 'GET' && writing)) return sendJson(response, 409, { error: 'busy' })
        if (parsed.method !== 'GET') {
          writing = true
          ownsWrite = true
        }
        if (parsed.method !== 'GET' && await authorizeWrite(parsed) !== true) {
          return sendJson(response, 403, { error: 'write-denied' })
        }
        if (response.destroyed) return
        const pageId = pageToVerify(parsed)
        if (pageId) {
          const url = new URL('/rest/api/content/' + pageId + '?expand=space', parsed.spec.origin)
          const check = await performRequest({ secrets, fetcher }, { ...parsed, method: 'GET', body: null, url })
          if (check.body.status !== 200 || !check.body.body) return sendJson(response, 403, { error: 'invalid-request' })
        }
        if (response.destroyed) return
        const outcome = await performRequest({ secrets, fetcher }, parsed)
        sendJson(response, outcome.status, outcome.body)
        return
      }
      sendJson(response, 404, { error: 'not-found' })
    } catch {
      if (!response.headersSent) sendJson(response, 500, { error: 'broker-error' })
      else response.destroy()
    } finally {
      if (ownsWrite) writing = false
    }
  })
  return {
    server,
    // Only the owning process can switch via IPC. Never accept a mode over HTTP.
    setWritePolicy(confirm) {
      if (locked || writing || (confirm !== undefined && typeof confirm !== 'function')) return false
      authorizeWrite = confirm
      return true
    },
    canEdit: () => !locked && !writing,
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        const onError = error => {
          server.off('listening', onListening)
          reject(error)
        }
        const onListening = () => {
          server.off('error', onError)
          resolve(server.address())
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port, host)
      })
    },
    close() {
      return new Promise(resolve => {
        if (!server.listening) {
          resolve()
          return
        }
        server.close(() => resolve())
      })
    },
  }
}
