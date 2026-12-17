// Fixed BPC Atlassian credential targets. The host and the broker share only
// these non-secret rules: exact target names, origins and allowed resources.
export const PROTECTED_CREDENTIALS = Object.freeze({
  BPC_JIRA: Object.freeze({ kind: 'jira', origin: 'https://jira.example.invalid', resource: 'DEMO' }),
  BPC_CONFLUENCE: Object.freeze({ kind: 'confluence', origin: 'https://confluence.example.invalid', resource: 'Sandbox' }),
})

// UI actions map to a single token. Never accept a path or a command from the browser.
export const editTargets = new Map([['edit-jira', 'BPC_JIRA'], ['edit-confluence', 'BPC_CONFLUENCE']])

export function protectedCredentialSpec(name) {
  return typeof name === 'string' && Object.hasOwn(PROTECTED_CREDENTIALS, name) ? PROTECTED_CREDENTIALS[name] : undefined
}

export function protectedCredentialNames() {
  return Object.keys(PROTECTED_CREDENTIALS)
}

/**
 * Keep a protected credential connection on its fixed HTTPS origin and resource.
 * Extra configured projects or spaces are not part of the protected credential's
 * scope; the existing project/space check then runs against the returned one.
 */
export function bindProtectedConnection({ credential, kind, baseUrl, keys }) {
  const spec = protectedCredentialSpec(credential)
  if (!spec) return keys
  if (kind !== spec.kind || baseUrl !== spec.origin) {
    throw new Error('The protected Atlassian credential is bound to its fixed server and resource type.')
  }
  if (!Array.isArray(keys) || !keys.includes(spec.resource)) {
    throw new Error('The protected Atlassian credential is not enabled for its bound project or space.')
  }
  return [spec.resource]
}
