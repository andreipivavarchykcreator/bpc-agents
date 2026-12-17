// Used only inside the broker. The UI process and the broker exchange values
// over anonymous pipes. Harness receives a ready signal and an exit status.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

let active
export function cancelDialog() { active?.kill() }

export function dialog(mode, text = '') {
  if (active || process.platform !== 'win32') throw new Error('Dialog unavailable')
  return new Promise((resolve, reject) => {
    const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    const child = active = spawn(shell, ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass',
      '-File', join(import.meta.dirname, 'dialog.ps1'), mode], {
      stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: mode === 'approve' ? 45000 : 600000,
    })
    let result = ''
    const failed = () => reject(new Error('Dialog unavailable'))
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => { result += chunk })
    child.stdin.on('error', failed)
    child.on('error', failed)
    child.on('close', code => {
      active = undefined
      if (code !== 0) return failed()
      if (!result.trim()) return resolve(null)
      try { resolve(JSON.parse(result.replace(/^\uFEFF/, ''))) } catch { failed() }
    })
    child.stdin.end(text, 'utf8')
  })
}

export async function confirmWrite({ method, url, body }) {
  try {
    const content = JSON.stringify(JSON.parse(body), null, 2).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '?')
    return (await dialog('approve', method + ' ' + url.href + '\r\n\r\n' + content))?.approved === true
  } catch { return false }
}
