import { createInterface } from 'node:readline/promises'

// No write capability is granted on normal startup.
export function writePolicy(mode) {
  if (mode !== 'write') return undefined
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Interactive console required.')
  let busy = false
  return async ({ method, url, body }) => {
    if (busy) return false
    busy = true
    const input = createInterface({ input: process.stdin, output: process.stdout })
    try {
      console.log(method, url.href)
      console.log(JSON.stringify(JSON.parse(body), null, 2).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '?'))
      const answer = await input.question('Разрешить эту запись? Введите YES за 45 секунд: ',
        { signal: AbortSignal.timeout(45000) })
      return answer === 'YES'
    } catch { return false }
    finally { input.close(); busy = false }
  }
}
