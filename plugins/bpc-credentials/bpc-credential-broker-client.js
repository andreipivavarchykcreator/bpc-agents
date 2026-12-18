// Host-side client for the local BPC credential broker. It exchanges only
// request parameters and sanitized responses; no endpoint returns a PAT.
import { readFile } from 'node:fs/promises'
import { brokerDiscoveryPath } from './bpc-credential-paths.js'
import { protectedCredentialNames, protectedCredentialSpec } from './bpc-credential-specs.js'

export class CredentialBrokerError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.name = 'CredentialBrokerError'
    this.code = code
  }
}

export function brokerErrorMessage(code, target) {
  switch (code) {
    case 'not-running':
      return 'Хранилище BPC не запущено. Откройте «Ключи → БПЦ» и выберите режим доступа.'
    case 'unauthorized':
      return 'Помощник хранилища BPC отклонил локальный токен. Проверьте состояние в «Ключи → БПЦ».'
    case 'missing-credential':
      return 'PAT для ' + target + ' не добавлен в хранилище BPC. Нажмите «Добавить ключ» у нужного сервиса в разделе «Ключи → БПЦ».'
    case 'write-denied':
      return 'Запись отклонена в помощнике BPC.'
    case 'outcome-unknown':
      return 'Нет ответа на запрос записи. Перед повтором перечитайте объект.'
    case 'network':
      return 'Сетевая ошибка или ошибка ответа сервера Atlassian.'
    case 'redirect':
      return 'Сервер Atlassian вернул редирект; запрос не выполнен.'
    case 'response-too-large':
      return 'Превышен лимит ответа Atlassian (6 МБ для данных, 32 МБ для вложения).'
    case 'invalid-request':
      return 'Недопустимый запрос к хранилищу BPC.'
    case 'broker-error':
      return 'Ошибка помощника хранилища BPC.'
    default:
      return 'Хранилище BPC недоступно.'
  }
}

function readDiscovery(file, readFileImpl = readFile) {
  return readFileImpl(file, 'utf8').then(text => {
    let document
    try {
      document = JSON.parse(text)
    } catch {
      throw new CredentialBrokerError('unavailable', brokerErrorMessage('unavailable'))
    }
    if (!document || !Number.isInteger(document.port) || document.port < 1 || document.port > 65535 ||
        typeof document.token !== 'string' || !document.token) {
      throw new CredentialBrokerError('unavailable', brokerErrorMessage('unavailable'))
    }
    return document
  }, error => {
    if (error?.code === 'ENOENT') {
      throw new CredentialBrokerError('not-running', brokerErrorMessage('not-running'))
    }
    throw new CredentialBrokerError('unavailable', brokerErrorMessage('unavailable'))
  })
}

async function sendBrokerRequest({ file, fetcher, readFileImpl, timeoutMs }, path, { method = 'GET', body, target }, signal) {
  const discovery = await readDiscovery(file, readFileImpl)
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs)
  const headers = {
    Accept: 'application/json',
    Authorization: 'Bearer ' + discovery.token,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8'
  let response
  try {
    response = await fetcher('http://127.0.0.1:' + discovery.port + path, {
      method, headers, body, signal: requestSignal, redirect: 'error', cache: 'no-store',
    })
  } catch (error) {
    if (signal?.aborted) throw error
    if (path === '/request' && JSON.parse(body).method !== 'GET')
      throw new CredentialBrokerError('outcome-unknown', brokerErrorMessage('outcome-unknown'))
    throw new CredentialBrokerError('not-running', brokerErrorMessage('not-running'))
  }
  let text
  try {
    text = await response.text()
  } catch {
    throw new CredentialBrokerError('unavailable', brokerErrorMessage('unavailable'))
  }
  let data
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (response.status === 401 || data?.error === 'unauthorized') {
    throw new CredentialBrokerError('unauthorized', brokerErrorMessage('unauthorized'))
  }
  if (!response.ok) {
    const code = typeof data?.error === 'string' ? data.error : 'broker-error'
    throw new CredentialBrokerError(code, brokerErrorMessage(code, target))
  }
  if (data && typeof data.error === 'string') {
    throw new CredentialBrokerError(data.error, brokerErrorMessage(data.error, target))
  }
  return data
}

/**
 * @param {{discoveryPath?: string, fetcher?: Function, readFile?: Function,
 *   timeoutMs?: number, statusTimeoutMs?: number}} options
 */
export function createBrokerClient({
  discoveryPath = brokerDiscoveryPath(),
  fetcher = fetch,
  readFile: readFileImpl = readFile,
  timeoutMs = 25000,
  statusTimeoutMs = 3000,
} = {}) {
  const transport = { file: discoveryPath, fetcher, readFileImpl, timeoutMs }
  return {
    async lock() {
      const result = await sendBrokerRequest({ ...transport, timeoutMs: statusTimeoutMs }, '/lock', { method: 'POST' })
      if (result?.locked !== true) throw new Error('Could not lock helper')
    },
    async status() {
      let data
      try {
        data = await sendBrokerRequest({ ...transport, timeoutMs: statusTimeoutMs }, '/status', {}, undefined)
      } catch (error) {
        if (error instanceof CredentialBrokerError && (error.code === 'not-running' || error.code === 'unavailable' || error.code === 'unauthorized')) {
          return { state: error.code === 'not-running' ? 'not-running' : 'unavailable', targets: {} }
        }
        return { state: 'unavailable', targets: {} }
      }
      const targets = {}
      for (const name of protectedCredentialNames()) targets[name] = data?.targets?.[name] === true
      return { state: 'ready', targets, writeEnabled: data?.writeEnabled === true }
    },
    async check(target) {
      if (!protectedCredentialSpec(target)) throw new CredentialBrokerError('invalid-request', brokerErrorMessage('invalid-request'))
      const data = await sendBrokerRequest({ ...transport, timeoutMs }, '/check/' + target, { method: 'POST', target })
      if (!Number.isInteger(data?.status) || data.status < 100 || data.status > 599)
        throw new CredentialBrokerError('broker-error', brokerErrorMessage('broker-error'))
      return { status: data.status, authenticated: data.status === 200 && data.authenticated === true }
    },
    async request(target, request, signal) {
      if (!protectedCredentialSpec(target)) {
        throw new CredentialBrokerError('invalid-request', brokerErrorMessage('invalid-request', target))
      }
      const download = target === 'BPC_CONFLUENCE' && URL.parse(request?.url)?.pathname.startsWith('/download/attachments/')
      const options = download ? { ...transport, timeoutMs: Math.max(150000, timeoutMs) }
        : request?.method && request.method !== 'GET'
        ? { ...transport, timeoutMs: Math.max(95000, timeoutMs) } : transport
      const data = await sendBrokerRequest(options, '/request', {
        method: 'POST',
        body: JSON.stringify({
          target,
          method: request?.method ?? 'GET',
          url: request?.url,
          body: request?.body ?? null,
        }),
        target,
      }, signal)
      if (!data || !Number.isInteger(data.status) || (data.body !== null && typeof data.body !== 'string') ||
          (data.bodyBase64 !== undefined && typeof data.bodyBase64 !== 'string')) {
        throw new CredentialBrokerError('broker-error', brokerErrorMessage('broker-error', target))
      }
      return {
        status: data.status,
        body: data.body,
        ...(typeof data.bodyBase64 === 'string' ? { bodyBase64: data.bodyBase64 } : {}),
        ...(typeof data.encoding === 'string' ? { encoding: data.encoding } : {}),
        ...(typeof data.contentType === 'string' ? { contentType: data.contentType } : {}),
      }
    },
  }
}
