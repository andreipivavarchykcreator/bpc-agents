import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    click: { type: 'string' },
    visible: { type: 'string' },
    count: { type: 'string' },
    equals: { type: 'string' },
  },
})
if (positionals.length !== 1 || !(values.visible || values.count) ||
    (values.count !== undefined) !== (values.equals !== undefined) ||
    (values.equals !== undefined && !/^\d+$/.test(values.equals))) {
  throw new Error('Usage: node check-html.mjs FILE [--click SELECTOR] [--visible SELECTOR] [--count SELECTOR --equals NUMBER]')
}
const file = await realpath(positionals[0])
const require = createRequire(import.meta.url)
const playwright = process.env.AGENTS3_PLAYWRIGHT || require.resolve('playwright', {
  paths: [process.cwd(), dirname(process.execPath)],
})
const { chromium } = require(playwright)
const useEdge = process.platform === 'win32' && !existsSync(chromium.executablePath())
const browser = await chromium.launch(process.env.AGENTS3_BROWSER
  ? { executablePath: process.env.AGENTS3_BROWSER } : useEdge ? { channel: 'msedge' } : {})
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  page.setDefaultTimeout(5000)
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' })
  if (values.click) await page.locator(values.click).click()
  if (values.visible) await page.locator(values.visible).waitFor({ state: 'visible' })
  if (values.count) assert.equal(await page.locator(values.count).count(), Number(values.equals), values.count)
  console.log(JSON.stringify({ file, ...values, verified: true }))
} finally {
  await browser.close()
}
