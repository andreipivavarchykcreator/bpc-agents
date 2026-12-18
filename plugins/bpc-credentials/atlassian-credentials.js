// Host facade for BPC Atlassian credentials. The PATs live in the separate
// credential broker process; this module only asks for status and sanitized
// request results.
import {
  CredentialBrokerError, brokerErrorMessage, createBrokerClient,
} from './bpc-credential-broker-client.js'
import {
  PROTECTED_CREDENTIALS, bindProtectedConnection, protectedCredentialNames, protectedCredentialSpec,
} from './bpc-credential-specs.js'

export {
  PROTECTED_CREDENTIALS, bindProtectedConnection, protectedCredentialNames, protectedCredentialSpec,
}

export const CREDENTIAL_SOURCE = 'bpc-credential-broker'

const START_INSTRUCTION = 'Хранилище BPC не запущено. Откройте «Ключи → БПЦ», настройте ключи или выберите режим доступа.'
const SETUP_ACTION = 'В разделе «Ключи → БПЦ» нажмите «Добавить ключ» рядом с нужным сервисом. Введите PAT в окне Windows.'
const SETUP_INSTRUCTION = 'PAT не добавлен в хранилище BPC. ' + SETUP_ACTION
const READY_INSTRUCTION = 'Хранилище BPC разблокировано. PAT вводится только в окне помощника.'
const UNAVAILABLE_INSTRUCTION = 'Хранилище BPC недоступно. Проверьте состояние в разделе «Ключи → БПЦ».'

function instructionFor(state) {
  if (state === 'ready') return READY_INSTRUCTION
  if (state === 'missing') return SETUP_INSTRUCTION
  if (state === 'not-running') return START_INSTRUCTION
  return UNAVAILABLE_INSTRUCTION
}

function statusFor(name, overall) {
  const spec = protectedCredentialSpec(name)
  if (!spec) throw new Error('This credential is not managed by the BPC credential broker.')
  const state = overall.state === 'ready' ? (overall.targets[name] ? 'ready' : 'missing') : overall.state
  return {
    configured: state === 'ready',
    state,
    source: CREDENTIAL_SOURCE,
    writable: false,
    writeEnabled: state === 'ready' && overall.writeEnabled === true,
    targetName: name,
    instruction: state === 'ready' && !overall.writeEnabled
      ? 'Включено только чтение. В «Ключи → БПЦ» нажмите «Включить запись с подтверждением».'
      : instructionFor(state),
  }
}

export function createProtectedCredentialStore({ broker = createBrokerClient() } = {}) {
  const names = protectedCredentialNames()
  return {
    names: Object.freeze(names),
    spec: protectedCredentialSpec,
    bind: bindProtectedConnection,
    isBrokerError: error => error instanceof CredentialBrokerError,
    formatError: formatProtectedCredentialError,
    async status(name) {
      return statusFor(name, await broker.status())
    },
    async statusAll() {
      const overall = await broker.status()
      return Object.fromEntries(names.map(name => [name, statusFor(name, overall)]))
    },
    async request(name, request, signal) {
      if (!protectedCredentialSpec(name)) {
        throw new CredentialBrokerError('invalid-request', brokerErrorMessage('invalid-request', name))
      }
      return broker.request(name, request, signal)
    },
  }
}

export const defaultProtectedCredentialStore = createProtectedCredentialStore()

export function formatProtectedCredentialError(name, error) {
  if (error instanceof CredentialBrokerError) {
    if (error.code === 'missing-credential') {
      return new Error('PAT для ' + name + ' не добавлен в хранилище BPC. ' + SETUP_ACTION)
    }
    if (error.code === 'not-running') return new Error(START_INSTRUCTION)
    return new Error(error.message)
  }
  return new Error('Не удалось получить доступ к хранилищу BPC для ' + name + '.')
}
