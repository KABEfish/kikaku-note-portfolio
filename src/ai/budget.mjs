import { localModel, reservationBuffer, budgetDefaults } from './settings.mjs'
import { createHash } from 'node:crypto'
import { requestBody, generate } from './generate.mjs'

import { dayOf, bytes, rateFor, cost, optimize } from './pricing.mjs'
export { rateFor, cost, optimize }

export function createBudget(
  db,
  {
    clock = Date.now,
    model = localModel,
    yen = budgetDefaults.yen,
    daily = budgetDefaults.daily,
    personal = budgetDefaults.personal,
    companyLimit = budgetDefaults.companyLimit,
    send = fetch,
  } = {},
) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_usage(
  company TEXT,uid TEXT,mode TEXT,id TEXT,proposal TEXT,turn INTEGER,fingerprint TEXT,
  time INTEGER,day TEXT,kind TEXT,model TEXT,rate TEXT,yen INTEGER,hold INTEGER,
  status TEXT,input INTEGER,cached INTEGER,output INTEGER,amount INTEGER,ms INTEGER,
  before_bytes INTEGER,after_bytes INTEGER,PRIMARY KEY(company,uid,mode,id));
  CREATE INDEX IF NOT EXISTS usage_month ON ai_usage(company,mode,day);
  CREATE TABLE IF NOT EXISTS ai_replies(company TEXT,uid TEXT,mode TEXT,id TEXT,reply TEXT,
   PRIMARY KEY(company,uid,mode,id))`)
  const identity = 'company=? AND uid=? AND mode=? AND id=?'
  function summary(currentUser, mode, time) {
    const day = dayOf(time)
    const rows = db
      .prepare(
        `SELECT uid,day,status,amount,hold,yen,time FROM ai_usage
   WHERE company=? AND mode=? AND day>=? AND day<=?`,
      )
      .all(currentUser.company, mode, day.slice(0, 8) + '01', day)
    const mine = rows.filter((row) => row.uid === currentUser.uid)
    const today = mine.filter((row) => row.day === day)
    function totals(group) {
      const sum = (key) => group.reduce((n, r) => n + (r[key] || 0) * r.yen, 0)
      return {
        count: group.filter((r) => r.status !== '送信前失敗').length,
        spent: sum('amount') / 1e9,
        held: sum('hold') / 1e9,
      }
    }
    const month = totals(mine),
      company = totals(rows)
    const used = (group) => Math.round((group.spent + group.held) * 1e9)
    const remaining =
      Math.max(
        0,
        Math.min(
          Math.round(personal * 1e9) - used(month),
          Math.round(companyLimit * 1e9) - used(company),
        ),
      ) / 1e9
    const warning =
      used(month) >= Math.round(personal * 8e8) ||
      used(company) >= Math.round(companyLimit * 8e8) ||
      totals(today).count >= daily * 0.8
    return {
      today: totals(today),
      month,
      company,
      remaining,
      warning,
      personal,
      companyLimit,
      daily,
      model,
      yen,
      day,
    }
  }
  function history(currentUser, mode) {
    const time = clock()
    const entries = db
      .prepare(
        `SELECT id,time,proposal,turn,model,status,kind,input,cached,output,amount,hold,yen,ms,before_bytes,after_bytes
   FROM ai_usage WHERE company=? AND uid=? AND mode=? ORDER BY time DESC`,
      )
      .all(currentUser.company, currentUser.uid, mode)
    for (const entry of entries) {
      if (entry.status === '処理中' && time - entry.time > 90000) entry.status = '未確定'
      if (entry.amount != null) entry.usd = entry.amount / 1e9
    }
    return { ...summary(currentUser, mode, time), entries }
  }
  function quote(currentUser, mode, plan, time) {
    const budget = summary(currentUser, mode, time)
    const rate = rateFor(model, budget.day)
    if (!rate) return { budget, reason: '単価未設定' }
    const size = Buffer.byteLength(requestBody(plan.input, model, plan.limit))
    const reservedNanoUsd = cost(rate, size + reservationBuffer, 0, plan.limit)
    const estimate = (reservedNanoUsd * yen) / 1e9
    const reason =
      budget.today.count >= daily
        ? '本日の回数上限'
        : estimate > budget.remaining
          ? '今月の予算不足'
          : ''
    return { budget, rate, hold: reservedNanoUsd, estimate, reason, kind: plan.kind }
  }
  async function run(currentUser, mode, body, key) {
    const { input, proposal, turn } = body
    if (
      !input ||
      typeof input.message !== 'string' ||
      !input.message.trim() ||
      input.message.length > 8000 ||
      !Array.isArray(input.history) ||
      input.history.length > 12 ||
      !input.current ||
      typeof input.current !== 'object' ||
      input.history.some((h) => typeof h?.content !== 'string') ||
      Object.values(input.current).some((field) => !field || typeof field !== 'object')
    )
      return { status: 400 }
    const plan = optimize(input),
      time = clock()
    if (body.preview) return { status: 200, ...quote(currentUser, mode, plan, time) }
    if (typeof proposal !== 'string' || !Number.isSafeInteger(turn) || turn < 1 || turn % 2 === 0)
      return { status: 400 }
    if (
      mode === 'mock' &&
      (!body.fixture ||
        !Array.isArray(body.fixture.drafts) ||
        !Array.isArray(body.fixture.suggestions))
    )
      return { status: 400 }
    const id = proposal + ':' + turn
    const params = [currentUser.company, currentUser.uid, mode, id]
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    let reservation
    db.exec('BEGIN IMMEDIATE')
    try {
      const message = db
        .prepare(
          `SELECT m.content FROM proposals p JOIN messages m ON p.pk=m.proposal_pk
    WHERE p.company=? AND p.creator_uid=? AND p.mode=? AND p.id=? AND p.deleted_at IS NULL
    AND m.author_uid=p.creator_uid AND m.seq=? AND m.role='user'`,
        )
        .get(currentUser.company, currentUser.uid, mode, proposal, turn - 1)
      if (!message || message.content !== input.message)
        return { status: 403, code: '企画または発言を確認してください' }
      const previous = db.prepare('SELECT * FROM ai_usage WHERE ' + identity).get(...params)
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          return { status: 409, code: '送信内容が変わっています' }
        const saved = db.prepare('SELECT reply FROM ai_replies WHERE ' + identity).get(...params)
        if (saved) return { status: 200, reply: JSON.parse(saved.reply) }
        if (previous.status !== '送信前失敗')
          return { status: 409, code: previous.status + '・再送停止' }
      }
      reservation = quote(currentUser, mode, plan, time)
      if (reservation.reason) return { status: 429, code: reservation.reason }
      const { rate, hold, budget } = reservation
      db.prepare(
        `INSERT OR REPLACE INTO ai_usage(company,uid,mode,id,proposal,turn,fingerprint,time,day,kind,
    model,rate,yen,hold,status,before_bytes,after_bytes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'処理中',?,?)`,
      ).run(
        ...params,
        proposal,
        turn,
        fingerprint,
        time,
        budget.day,
        plan.kind,
        model,
        JSON.stringify(rate),
        yen,
        hold,
        plan.before,
        plan.after,
      )
      db.exec('COMMIT')
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
    }
    let usage,
      reply,
      responseModel = model,
      error
    try {
      if (mode === 'mock') {
        await new Promise((resolve) => setTimeout(resolve, 550))
        if (input.message === '/error' && !body.retry) throw Error('MOCK_ERROR')
        reply = body.fixture
        const size = Buffer.byteLength(requestBody(plan.input, model, plan.limit))
        usage = { input_tokens: Math.ceil(size / 3), output_tokens: Math.ceil(bytes(reply) / 3) }
        if (usage.output_tokens > plan.limit) throw Error('INCOMPLETE')
      } else {
        reply = await generate(plan.input, key, send, model, plan.limit, (u, m) => {
          usage = u
          responseModel = m
        })
      }
    } catch (e) {
      error = e.message
    }
    const cached = usage?.input_tokens_details?.cached_tokens ?? 0
    const rate = rateFor(responseModel, reservation.budget.day)
    const released = ['KEY_FORMAT', 'MOCK_ERROR'].includes(error)
    const amount = released ? 0 : cost(rate, usage?.input_tokens, cached, usage?.output_tokens)
    const status = released ? '送信前失敗' : amount == null ? '未確定' : error ? '失敗' : '成功'
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        `UPDATE ai_usage SET status=?,model=?,rate=?,amount=?,hold=?,input=?,cached=?,output=?,ms=? WHERE ` +
          identity,
      ).run(
        status,
        responseModel,
        JSON.stringify(rate ?? null),
        amount,
        amount == null ? reservation.hold : 0,
        usage?.input_tokens ?? null,
        cached,
        usage?.output_tokens ?? null,
        clock() - time,
        ...params,
      )
      if (!error)
        db.prepare('INSERT INTO ai_replies VALUES(?,?,?,?,?)').run(...params, JSON.stringify(reply))
      db.exec('COMMIT')
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
    }
    return error
      ? { status: 502, code: released ? error : '生成失敗・再送停止' }
      : { status: 200, reply }
  }
  return { run, history }
}
