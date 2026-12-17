import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seal, open, isProtected } from '../plugins/credentials/dpapi.js'

test('DPAPI binds a stored value to a reference and rejects damaged ciphertext', { skip: process.platform !== 'win32' }, async () => {
  const secret = 'fixture-ключ-123'
  const encoded = await seal('DEMO', secret)
  assert.ok(isProtected(encoded))
  assert.ok(!encoded.includes(secret))
  assert.equal(await open('DEMO', encoded), secret)
  await assert.rejects(open('OTHER', encoded), /mismatch/)
  await assert.rejects(open('DEMO', encoded.slice(0, -12)), /DPAPI/)
})
