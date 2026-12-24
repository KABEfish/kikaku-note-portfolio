import { stages } from './src/domain/stages.ts'
import { directory } from './directory.mjs'
import { createBudget } from './src/ai/budget.mjs'
import {
  migrateProposals,
  saveProposal,
  loadProposals,
  setShare,
  sharedProposals,
} from './proposal-db.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { migrate } from './company-db.mjs'
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
const dir = join(process.env.LOCALAPPDATA || homedir(), 'KikakuNote')
mkdirSync(dir, { recursive: true, mode: 0o700 })
const db = new DatabaseSync(process.env.KIKAKU_DB || join(dir, 'studio.sqlite'))
db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON;')
migrate(db)
migrateProposals(db)
const org = directory(db)
const budget = createBudget(db)
const random = () => randomBytes(32).toString('hex')
const hash = (t) => createHash('sha256').update(t).digest('hex')
const derive = (p, s) =>
  promisify(scrypt)(p, s, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 })
const empty = () =>
  !db
    .prepare('SELECT 1 FROM users WHERE uid NOT IN (SELECT uid FROM preview_account) LIMIT 1')
    .get()
function previewUser() {
  const saved = db.prepare('SELECT uid FROM preview_account').get()
  if (saved) return saved.uid
  const uid = randomUUID(),
    company = 'preview_' + random().slice(0, 12)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('INSERT INTO companies(code,name) VALUES(?,?)').run(company, '画面確認用出版')
    db.prepare(
      "INSERT INTO users(uid,company,id,name,salt,hash) VALUES(?,?,'preview','確認用編集者',?,zeroblob(64))",
    ).run(uid, company, random())
    db.prepare('INSERT INTO preview_account VALUES(1,?)').run(uid)
    db.exec('COMMIT')
    return uid
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
let attempts = [],
  authenticationInProgress = false
export async function handle(req, res, path, apiKey) {
  const reply = (status, obj = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(obj))
    return true
  }
  const cookie = 'kn' + req.socket.localPort
  const digest = hash(
    (req.headers.cookie || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookie + '='))
      ?.slice(cookie.length + 1) || '',
  )
  const set = (value, seconds) =>
    res.setHeader(
      'Set-Cookie',
      cookie + '=' + value + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + seconds,
    )
  try {
    let rawBody = ''
    req.setEncoding('utf8')
    for await (const part of req) {
      rawBody += part
      if (
        rawBody.length >
        (path === '/api/save'
          ? 8000000
          : ['/api/draft', '/api/directory'].includes(path)
            ? 256000
            : 4096)
      )
        return reply(413)
    }
    const requestBody = JSON.parse(rawBody)
    const owner = db
      .prepare(
        'SELECT u.uid,u.id,u.name,u.company,c.name companyName FROM sessions s JOIN users u ON u.uid=s.uid JOIN companies c ON c.code=u.company WHERE s.token=? AND s.expires>? AND u.enabled=1 AND c.enabled=1',
      )
      .get(digest, Date.now())
    const target = db.prepare('SELECT target FROM demo_sessions WHERE token=?').get(digest)
    const demoUser = (uid) =>
      db
        .prepare(
          'SELECT u.uid,u.id,u.name,u.company,c.name companyName FROM demo_users d JOIN users u ON u.uid=d.uid JOIN companies c ON c.code=u.company WHERE u.uid=? AND u.enabled=1 AND c.enabled=1 AND NOT EXISTS(SELECT 1 FROM operators WHERE uid=u.uid)',
        )
        .get(uid)
    // デモ中も認証した本人と、操作対象として切り替えたユーザーを区別する。
    const currentUser = target
      ? !apiKey && owner && org.operator(owner.uid) && demoUser(target.target)
      : owner
    const signIn = (uid) => {
      const token = random()
      db.prepare('DELETE FROM sessions WHERE token=? OR expires<=?').run(digest, Date.now())
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), uid, Date.now() + 28800000)
      set(token, 28800)
      return reply(200)
    }
    if (path === '/api/preview') {
      if (apiKey || requestBody.mode !== 'mock' || owner) return reply(403)

      const uid = previewUser(),
        access = org.permissions(uid)
      if (
        access.operator ||
        access.roles.length !== 1 ||
        !access.edit ||
        !db
          .prepare(
            'SELECT 1 FROM users u JOIN companies c ON c.code=u.company WHERE u.uid=? AND u.enabled=1 AND c.enabled=1',
          )
          .get(uid)
      )
        return reply(403)
      return signIn(uid)
    }
    if (['/api/company', '/api/login', '/api/setup'].includes(path)) {
      const company =
        typeof requestBody.company === 'string' &&
        db
          .prepare('SELECT code,name FROM companies WHERE code=? AND enabled=1')
          .get(requestBody.company)
      if (
        !company ||
        db
          .prepare('SELECT 1 FROM preview_account JOIN users USING(uid) WHERE company=?')
          .get(requestBody.company)
      )
        return reply(404)
      if (path === '/api/company') return reply(200, { ...company, setup: empty() })
    }
    if (path === '/api/login' || path === '/api/setup') {
      const { id, password, name } = requestBody,
        setup = path === '/api/setup'
      if (setup && !empty()) return reply(409)
      if (
        typeof id !== 'string' ||
        !/^[A-Za-z0-9_.-]{1,48}$/.test(id) ||
        typeof password !== 'string' ||
        password.length > 128 ||
        (setup &&
          (password.length < 12 || typeof name !== 'string' || !name.trim() || name.length > 40))
      )
        return reply(400)
      attempts = attempts.filter((t) => t > Date.now() - 60000)
      if (authenticationInProgress || attempts.length >= 8) return reply(429)
      attempts.push(Date.now())
      authenticationInProgress = true
      try {
        const row = db
          .prepare('SELECT * FROM users WHERE company=? AND id=?')
          .get(requestBody.company, id)
        const uid = row?.uid || randomUUID()
        const salt = row?.salt || random(),
          derived = await derive(password, salt)
        if (setup) {
          if (
            !db
              .prepare(
                'INSERT INTO users(uid,company,id,name,salt,hash) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM users WHERE uid NOT IN (SELECT uid FROM preview_account))',
              )
              .run(uid, requestBody.company, id, name.trim(), salt, derived).changes
          )
            return reply(409)
          org.bootstrap()
        } else if (!row?.enabled || !timingSafeEqual(row.hash, derived)) return reply(401)
        return signIn(uid)
      } finally {
        authenticationInProgress = false
      }
    }
    if (!currentUser) return reply(401, { setup: empty() })
    if (db.prepare('SELECT 1 FROM preview_account WHERE uid=?').get(owner.uid)) {
      const access = org.permissions(owner.uid)
      if (apiKey || access.operator || access.roles.length !== 1 || !access.edit) {
        set('', 0)
        return reply(401)
      }
    }
    const mode = apiKey && requestBody.mode === 'live' ? 'live' : 'mock'
    const access = org.permissions(currentUser.uid)
    const redact = (summary) => {
      if (summary && !access.budget) {
        delete summary.company
        delete summary.companyLimit
      }
      return summary
    }
    if (path === '/api/load') {
      return reply(200, {
        ...currentUser,
        ...access,
        manage: !apiKey && access.manage,
        switched: !!target,
        data: loadProposals(db, currentUser, mode),
      })
    }
    if (requestBody.id !== currentUser.id || requestBody.uid !== currentUser.uid) return reply(401)
    if (path === '/api/switch' && !apiKey) {
      if (!org.operator(owner.uid)) return reply(403)
      if (target && requestBody.target === null)
        db.prepare('DELETE FROM demo_sessions WHERE token=?').run(digest)
      else if (!target && typeof requestBody.target === 'string' && demoUser(requestBody.target))
        db.prepare('INSERT INTO demo_sessions VALUES(?,?)').run(digest, requestBody.target)
      else return reply(403)
      return reply(200)
    }
    if (!access.edit && ['/api/save', '/api/draft', '/api/share'].includes(path)) return reply(403)
    if (path === '/api/share') {
      if (requestBody.mode !== mode) return reply(403)
      const result = setShare(db, currentUser, mode, requestBody)
      return reply(result.status, { share: result.share })
    }
    if (path === '/api/shared') {
      if (requestBody.proposal === undefined)
        return reply(200, { data: sharedProposals(db, currentUser, mode) })
      if (typeof requestBody.proposal !== 'string') return reply(400)
      const [item] = sharedProposals(db, currentUser, mode, requestBody.proposal)
      return item ? reply(200, { item }) : reply(404)
    }
    if (path === '/api/directory' && !apiKey) {
      const { status, data } = org.request(currentUser, requestBody)
      return reply(status, data)
    }
    if (path === '/api/usage') return reply(200, redact(budget.history(currentUser, mode)))
    if (path === '/api/draft') {
      if (requestBody.mode !== mode) return reply(403)
      const result = await budget.run(currentUser, mode, requestBody, apiKey)
      redact(result.budget)
      return reply(result.status, result)
    }
    if (path === '/api/stages') {
      const target =
        typeof requestBody.user === 'string' &&
        db
          .prepare('SELECT uid FROM users WHERE enabled=1 AND company=? AND id=?')
          .get(currentUser.company, requestBody.user)
      if (!target) return reply(404)
      const counts = Object.fromEntries(stages.map((s) => [s, 0]))
      if (target.uid !== currentUser.uid) {
        const shared = db
          .prepare(
            `SELECT p.id,s.stage FROM proposal_shares s JOIN proposals p ON s.proposal_pk=p.pk
     WHERE s.active=1 AND p.deleted_at IS NULL AND p.company=? AND p.mode=? AND p.creator_uid=?`,
          )
          .all(currentUser.company, mode, target.uid)
        const samples = []
        for (const sharedProposal of shared) {
          if (sharedProposal.id.startsWith('sample-')) {
            if (mode === 'live') continue
            samples.push(sharedProposal.id)
          }
          counts[sharedProposal.stage]++
        }
        return reply(200, { counts, samples })
      }
      const rows = db
        .prepare(
          "SELECT stage,count(*) n FROM proposals WHERE company=? AND mode=? AND creator_uid=? AND deleted_at IS NULL AND id NOT LIKE 'sample-%' GROUP BY stage",
        )
        .all(currentUser.company, mode, target.uid)
      for (const row of rows) counts[row.stage] = row.n
      return reply(200, { counts })
    }
    if (path === '/api/users') {
      const users = db
        .prepare(
          'SELECT uid,id,name,created FROM users WHERE enabled=1 AND company=? ORDER BY created,id',
        )
        .all(currentUser.company)
      const assignments = db.prepare(
        'SELECT d.name FROM user_departments a JOIN departments d ON d.company=a.company AND d.id=a.department WHERE a.company=? AND a.uid=? ORDER BY d.id',
      )
      for (const user of users)
        user.departments = assignments.all(currentUser.company, user.uid).map((d) => d.name)
      return reply(200, { users })
    }
    if (path === '/api/profile') {
      const name = typeof requestBody.name === 'string' ? requestBody.name.trim() : ''
      if (!name || name.length > 40 || /[\x00-\x1f\x7f]/.test(name)) return reply(400)
      db.prepare('UPDATE users SET name=? WHERE uid=?').run(name, currentUser.uid)
      org.bump(currentUser.company)
      return reply(200, { name })
    }
    if (path === '/api/logout') {
      db.prepare('DELETE FROM sessions WHERE token=?').run(digest)
      set('', 0)
      return reply(200)
    }
    if (path !== '/api/save') return reply(404)
    const result = saveProposal(db, currentUser, mode, requestBody.proposal)
    return reply(result.status, { rev: result.rev, share: result.share })
  } catch (e) {
    return reply(e instanceof SyntaxError ? 400 : 500)
  }
}
