// Encrypted at-rest vault for BPC PATs. The master password and plaintext are
// used only inside the broker process and are never written to the vault.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

export const VAULT_VERSION = 1
export const VAULT_KDF = Object.freeze({
  name: 'scrypt', N: 65536, r: 8, p: 1, keyLength: 32, maxmem: 128 * 1024 * 1024,
})
const AAD = Buffer.from('agents3-bpc-credential-vault-v1')
const MIN_PASSWORD = 12

function validateSecrets(secrets) {
  if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) {
    throw new Error('The credential vault must contain an object of named secrets.')
  }
  for (const [name, value] of Object.entries(secrets)) {
    if (typeof name !== 'string' || !name || typeof value !== 'string' || !value) {
      throw new Error('The credential vault contains an invalid secret entry.')
    }
  }
  return secrets
}

function deriveKey(password, salt) {
  return scryptSync(password, salt, VAULT_KDF.keyLength, {
    N: VAULT_KDF.N, r: VAULT_KDF.r, p: VAULT_KDF.p, maxmem: VAULT_KDF.maxmem,
  })
}

export function encryptVaultDocument(secrets, password) {
  validateSecrets(secrets)
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error('The master password must be at least ' + MIN_PASSWORD + ' characters.')
  }
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = deriveKey(password, salt)
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(AAD)
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(secrets), 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return JSON.stringify({
      version: VAULT_VERSION,
      kdf: { name: VAULT_KDF.name, N: VAULT_KDF.N, r: VAULT_KDF.r, p: VAULT_KDF.p, keyLength: VAULT_KDF.keyLength },
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    }, null, 2) + '\n'
  } finally {
    key.fill(0)
  }
}

function decodeField(value) {
  if (typeof value !== 'string' || !value) throw new Error('The credential vault is damaged.')
  const bytes = Buffer.from(value, 'base64')
  if (!bytes.length) throw new Error('The credential vault is damaged.')
  return bytes
}

export function decryptVaultDocument(text, password) {
  if (typeof password !== 'string' || !password) throw new Error('The master password is required.')
  let document
  try {
    document = JSON.parse(text)
  } catch {
    throw new Error('The credential vault is not valid JSON.')
  }
  const kdf = document?.kdf
  if (document?.version !== VAULT_VERSION || kdf?.name !== VAULT_KDF.name || kdf?.N !== VAULT_KDF.N ||
      kdf?.r !== VAULT_KDF.r || kdf?.p !== VAULT_KDF.p || kdf?.keyLength !== VAULT_KDF.keyLength) {
    throw new Error('The credential vault uses an unsupported format.')
  }
  const salt = decodeField(document.salt)
  const iv = decodeField(document.iv)
  const tag = decodeField(document.tag)
  const ciphertext = decodeField(document.ciphertext)
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) {
    throw new Error('The credential vault is damaged.')
  }
  const key = deriveKey(password, salt)
  let plaintext
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(AAD)
    decipher.setAuthTag(tag)
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    throw new Error('The master password is incorrect or the credential vault is damaged.')
  } finally {
    key.fill(0)
  }
  let parsed
  try {
    parsed = JSON.parse(plaintext)
  } catch {
    throw new Error('The credential vault contains invalid data.')
  }
  return validateSecrets(parsed)
}
