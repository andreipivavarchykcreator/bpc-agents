import { spawn } from 'node:child_process'
import { join } from 'node:path'

const prefix = 'agents3-dpapi-v1:'
export const isProtected = value => typeof value === 'string' && value.startsWith(prefix)

// Only the operation is interpolated. The data travels through anonymous pipes.
function crypt(bytes, decrypt) {
  const operation = decrypt ? 'Unprotect' : 'Protect'
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$data=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
    '$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser',
    '$result=[Security.Cryptography.ProtectedData]::' + operation + '($data,$null,$scope)',
    '[Console]::Out.Write([Convert]::ToBase64String($result))',
  ].join(';')
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Windows DPAPI could not process the credential for this account.'))
    if (process.platform !== 'win32') return fail()
    const { SystemRoot, USERPROFILE, TEMP, TMP, APPDATA, LOCALAPPDATA } = process.env
    const exe = join(SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { SystemRoot, USERPROFILE, TEMP, TMP, APPDATA, LOCALAPPDATA },
      stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: 12000,
    })
    let result = ''
    child.stdout.on('data', chunk => { result += chunk })
    child.stdin.on('error', fail)
    child.on('error', fail)
    child.on('close', code => {
      if (code !== 0 || !/^[a-zA-Z0-9+/]+=*$/.test(result)) return fail()
      resolve(result)
    })
    child.stdin.end(bytes.toString('base64'))
  })
}

export async function seal(ref, value) {
  if (typeof value !== 'string' || !value) throw new Error('Empty credential.')
  return prefix + await crypt(Buffer.from(JSON.stringify([ref, value])), false)
}

export async function open(ref, value) {
  if (!isProtected(value)) throw new Error('Expected a protected credential.')
  const result = await crypt(Buffer.from(value.slice(prefix.length), 'base64'), true)
  const [storedRef, plain] = JSON.parse(Buffer.from(result, 'base64').toString('utf8'))
  if (ref !== storedRef || !plain) throw new Error('Credential reference mismatch.')
  return plain
}
