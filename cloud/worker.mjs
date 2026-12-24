import { createRemoteJWKSet, jwtVerify } from 'jose'
import { api } from './api.mjs'
import { trial } from './trial.mjs'

export async function owner(request, env, keys = createRemoteJWKSet) {
  const { ACCESS_ISSUER: issuer, ACCESS_AUD: audience, OWNER_EMAIL: email } = env
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (
    !token ||
    !email ||
    !audience ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)
  )
    return false
  try {
    const key = keys(new URL('/cdn-cgi/access/certs', issuer))
    const { payload } = await jwtVerify(token, key, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'email'],
    })
    return typeof payload.email === 'string' && payload.email.toLowerCase() === email.toLowerCase()
  } catch {
    return false
  }
}

export function createWorker(generator) {
  return {
    async fetch(request, env) {
      if (!(await owner(request, env))) return new Response(null, { status: 403 })
      const path = new URL(request.url).pathname
      if (path === '/api/trial' || path === '/trial') {
        if (env.STAGE !== 'dev' || !generator) return new Response(null, { status: 404 })
        if (path === '/trial' && request.method === 'GET') return env.ASSETS.fetch(request)
        if (path === '/api/trial') return trial(request, env, generator)
      }
      if (path.startsWith('/api/')) return api(request, env.DB, env, generator)
      if (path === '/' && request.method === 'GET' && env.STAGE === 'dev' && generator) {
        const page = await env.ASSETS.fetch(request)
        if (!page.ok) return page
        const params = new URL(request.url).searchParams
        const live = params.has('live') && !params.has('mock')
        const html = (await page.text()).replace(
          '<html ',
          '<html data-dev="owner" ' + (live ? 'data-ai="on" ' : ''),
        )
        return new Response(html, {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      }
      if (
        request.method === 'GET' &&
        env.ASSETS &&
        ['/', '/style.css', '/ui.js', '/login.js'].includes(path)
      )
        return env.ASSETS.fetch(request)
      if (request.method !== 'GET' || path !== '/health') return new Response(null, { status: 404 })
      await env.DB.prepare('SELECT stage FROM proposals LIMIT 0').all()
      return Response.json(
        { stage: env.STAGE, ok: true },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    },
  }
}
export default createWorker()
