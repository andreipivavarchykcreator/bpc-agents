import { setTimeout as wait } from 'node:timers/promises'

// The first local login can race with the web server on a cold machine.
// check() uses a fresh disposable profile. Never retry writes or activation.
export async function verifyCandidate(check, delay = wait) {
  try {
    await check()
  } catch (error) {
    if (!/^(Startup check failed at (disposable web login|API [\w-]+)$|Missing startup check result\.|DSH .*ETIMEDOUT)/.test(error.message)) throw error
    console.warn('Local startup check did not finish. Retrying with a fresh test profile...')
    await delay(2000)
    await check()
  }
}
