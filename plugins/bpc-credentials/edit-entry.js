import { readFileSync } from 'node:fs'
import { editTargets } from './bpc-credential-specs.js'
import { decryptVaultDocument, encryptVaultDocument } from './bpc-credential-vault.js'

// The broker is the sole writer. Reauthenticate each edit instead of retaining
// the master password. Publish to the running helper only after atomic replace.
export async function editEntry(mode, { file, prompt, save, live, canSave }) {
  const name = editTargets.get(mode)
  if (!name) return 'failed'
  const before = readFileSync(file, 'utf8')
  const result = await prompt(mode)
  if (!result) return 'cancelled'
  const value = result[name]?.trim()
  if (!value) return 'failed'
  let entries
  try { entries = decryptVaultDocument(before, result.password) }
  catch { return 'password' }
  if (!canSave() || readFileSync(file, 'utf8') !== before) return 'busy'
  entries[name] = value
  save(file, encryptVaultDocument(entries, result.password))
  if (live) live[name] = value
  return entries
}
