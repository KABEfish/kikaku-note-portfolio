import './runtime.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
const key = process.argv.includes('--live') && process.env.OPENAI_API_KEY
const port =
  process.env.KIKAKU_DB && process.env.MOCK_PORT === '5177'
    ? 5177
    : !key && ['5175', '5176'].includes(process.env.MOCK_PORT)
      ? Number(process.env.MOCK_PORT)
      : 5174
const { handle } = await import('./accounts.mjs')
const host = '127.0.0.1:' + port
const url = 'http://' + host + '/'
await import('./scripts/header.mjs')
const files = {
  '/ui.js': 'dist/ui.js',
  '/': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
  '/login.js': 'login.js',
}
export const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (path.startsWith('/api/')) {
    if (
      req.headers.host !== host ||
      req.headers.origin !== url.slice(0, -1) ||
      req.method !== 'POST' ||
      req.headers['content-type'] !== 'application/json'
    ) {
      res.writeHead(403)
      res.end()
      return
    }
    if (await handle(req, res, path, key)) return
  }
  if (req.headers.host !== host || !Object.hasOwn(files, path)) {
    res.writeHead(404)
    return res.end()
  }
  const data = readFileSync(new URL(files[path], import.meta.url), 'utf8')
  res.writeHead(200, {
    'Content-Type':
      (path === '/' ? 'text/html' : path.endsWith('css') ? 'text/css' : 'text/javascript') +
      '; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(path === '/' && key ? data.replace('<html ', '<html data-ai="on" ') : data)
})
server.listen(port, '127.0.0.1', () => {
  console.log(url)
  if (process.argv.includes('--open'))
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url])
})
