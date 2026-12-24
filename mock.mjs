import './runtime.mjs'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
const port = ['5175', '5176'].includes(process.env.MOCK_PORT) ? process.env.MOCK_PORT : 5174
const url = 'http://127.0.0.1:' + port + '/?mock'
const digest = (data) => createHash('sha256').update(data).digest('hex')
await import('./scripts/header.mjs')
async function check() {
  const get = async (path) => {
    const response = await fetch(new URL(path, url), {
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    })
    if (!response.ok) throw Error(url + ' ' + path + ' HTTP ' + response.status)
    return response.text()
  }
  const html = await get('?mock')
  if (!html.includes('<title>企画ノート</title>') || html.includes('data-ai="on"')) {
    throw Error('Port ' + port + ' is not serving this mock build')
  }
  for (const file of ['ui.js', 'login.js', 'style.css', 'app.js']) {
    const local = file === 'ui.js' ? 'dist/ui.js' : file
    if (digest(await get('/' + file)) !== digest(readFileSync(new URL(local, import.meta.url)))) {
      throw Error('Port ' + port + ' is serving a different ' + file)
    }
  }
}
try {
  await check()
} catch (error) {
  if (error.cause?.code !== 'ECONNREFUSED') throw error
  if (process.argv.length > 2) throw Error('Mock only')
  const { server } = await import('./dev.mjs')
  try {
    if (!server.listening) await (await import('node:events')).once(server, 'listening')
    await check()
  } catch (failure) {
    server.close()
    throw failure
  }
}
console.log('READY', url)
if (process.env.OPEN_MOCK_BROWSER === '1')
  execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url])
