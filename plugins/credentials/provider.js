import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { isProtected, open, seal } from './dpapi.js'

// Use the exact service class from the booted DSH instance.
const resolver = createRequire(process.argv[1])
const { LocalCredentialProvider } = await import(pathToFileURL(resolver.resolve('@deepseek-ai/dsh-credentials-local')).href)

export default class AgentsCredentialProvider extends LocalCredentialProvider {
  get protectsResourceKeys() { return process.platform === 'win32' }

  reserved(ref) {
    // Fail closed for existing BPC bindings even while the provider is disabled.
    return /^BPC_(JIRA|CONFLUENCE)$/i.test(ref) || this.ctx.get('agents3KeyProviders')?.owns(ref)
  }

  async set(ref, value) {
    if (this.reserved(ref)) throw new Error('Use the dedicated key provider.')
    if (process.platform !== 'win32') throw new Error('Set the provider key in the launch environment on Linux.')
    await super.set(ref, await seal(ref, value))
  }

  async unset(ref) {
    if (this.reserved(ref)) throw new Error('Use the dedicated key provider.')
    await super.unset(ref)
  }

  async describe(ref) {
    if (this.reserved(ref)) return { configured: false, writable: false }
    const info = await super.describe(ref)
    if (process.platform !== 'win32') return { ...info, writable: false }
    if (info.source === 'file') return { ...info, masked: '••••••••' }
    return info
  }

  async resolve(ref) {
    if (this.reserved(ref)) return undefined
    const item = await super.resolve(ref)
    if (item?.source !== 'file' || !isProtected(item.value)) return item
    return { ...item, value: await open(ref, item.value) }
  }
}
