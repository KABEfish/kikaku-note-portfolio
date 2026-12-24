import assert from 'node:assert/strict'
import { generateKeyPair, SignJWT } from 'jose'
import worker, { owner } from '../cloud/worker.mjs'
import { readFileSync } from 'node:fs'

const { dev, demo } = JSON.parse(readFileSync('wrangler.jsonc')).env
for (const config of [dev, demo]) {
  assert.equal(config.assets.run_worker_first, true)
  assert.equal(config.workers_dev, true)
  assert.equal(config.preview_urls, false)
}
assert.notEqual(dev.name, demo.name)
for (const key of ['database_id', 'database_name'])
  assert.notEqual(dev.d1_databases[0][key], demo.d1_databases[0][key])

const env = {
  ACCESS_ISSUER: 'https://example.cloudflareaccess.com',
  ACCESS_AUD: 'dev',
  OWNER_EMAIL: 'owner@example.invalid',
}
const { privateKey, publicKey } = await generateKeyPair('RS256')
const token = await new SignJWT({ email: env.OWNER_EMAIL })
  .setProtectedHeader({ alg: 'RS256' })
  .setIssuer(env.ACCESS_ISSUER)
  .setAudience('dev')
  .setExpirationTime('1m')
  .sign(privateKey)
const url = 'https://example.invalid/health'
const request = new Request(url, { headers: { 'Cf-Access-Jwt-Assertion': token } })
assert.equal((await worker.fetch(new Request(url), env)).status, 403)
assert.equal((await worker.fetch(request, {})).status, 403)
assert.equal(await owner(request, env, () => publicKey), true)
assert.equal(
  await owner(request, { ...env, OWNER_EMAIL: 'Owner@example.invalid' }, () => publicKey),
  true,
)
for (const change of [
  { ACCESS_AUD: 'demo' },
  { OWNER_EMAIL: 'other@example.invalid' },
  { ACCESS_ISSUER: 'https://other.cloudflareaccess.com' },
])
  assert.equal(await owner(request, { ...env, ...change }, () => publicKey), false)
