import { homedir } from 'node:os'
import { join } from 'node:path'

export function credentialHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

export function brokerDiscoveryPath() {
  return join(credentialHome(), 'bpc-credential-broker.json')
}

export function vaultPath() {
  return join(credentialHome(), 'bpc-credential-vault.json')
}
