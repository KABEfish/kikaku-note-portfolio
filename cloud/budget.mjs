import {
  localModel,
  cloudModel,
  budgetDefaults,
  reservationBuffer,
  maxReservationYen,
  withinReservationLimit,
} from '../src/ai/settings.mjs'
import { dayOf, bytes, rateFor, cost, optimize } from '../src/ai/pricing.mjs'
import { parseDraft } from '../src/domain/drafts.ts'

const { yen, daily, personal } = budgetDefaults
export const limits = { model: localModel, yen, daily, personal }
const ok = (data) => Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
const reject = (status, code) => Response.json({ code }, { status })
// モックの見積もりに使う固定部分のバイト数。指示文とスキーマを含む実際のリクエストとテストで照合する。
export const requestBytes = (input) => 4886 + bytes(JSON.stringify(input))
const usedAmountSql = '(COALESCE(amount,0)+hold)*yen'

export function cloudBudget(db, clock = Date.now, liveApi = null) {
  const mode = liveApi ? 'live' : 'mock'
  const model = liveApi ? cloudModel.id : limits.model
  const query = (sql, ...params) => db.prepare(sql).bind(...params)
  async function summary(day) {
    const { results } = await query(
      `SELECT day,count(*) AS n,sum(amount*yen) AS spent,sum(hold*yen) AS held
      FROM ai_usage WHERE mode='${mode}' AND day BETWEEN ? AND ? GROUP BY day`,
      day.slice(0, 7) + '-01',
      day,
    ).all()
    const totals = (rows) => {
      const sum = (key) => rows.reduce((n, row) => n + (row[key] ?? 0), 0)
      return { count: sum('n'), spent: sum('spent') / 1e9, held: sum('held') / 1e9 }
    }
    const today = totals(results.filter((row) => row.day === day)),
      month = totals(results)
    const remaining = Math.max(0, personal - month.spent - month.held)
    return {
      today,
      month,
      remaining,
      personal,
      daily,
      model,
      yen,
      warning: today.count >= daily * 0.8 || remaining <= personal * 0.2,
    }
  }
  async function history() {
    const time = clock()
    const { results } = await query(
      `SELECT id,proposal,turn,time,kind,model,yen,status,input,cached,output,
      amount,hold,ms,before_bytes,after_bytes FROM ai_usage WHERE mode=? ORDER BY time DESC`,
      mode,
    ).all()
    for (const row of results) {
      if (row.status === '処理中' && time - row.time > 90000) row.status = '未確定'
      if (row.amount != null) row.usd = row.amount / 1e9
    }
    return ok({ ...(await summary(dayOf(time))), entries: results })
  }
  async function draft(body) {
    const { input, proposal, turn, fixture } = body
    if (
      !input ||
      typeof input.message !== 'string' ||
      !input.message.trim() ||
      input.message.length > 8000 ||
      !Array.isArray(input.history) ||
      input.history.length > 12 ||
      input.history.some((h) => typeof h?.content !== 'string') ||
      !input.current ||
      typeof input.current !== 'object' ||
      Object.values(input.current).some((v) => !v || typeof v !== 'object')
    )
      return reject(400, '入力を確認してください')
    const time = clock(),
      day = dayOf(time),
      rate = rateFor(model, day)
    const plan = optimize(input),
      size = liveApi
        ? new TextEncoder().encode(liveApi.generator.requestBody(plan.input, model, plan.limit))
            .length
        : requestBytes(plan.input)
    const reservedNanoUsd = cost(rate, size + reservationBuffer, 0, plan.limit)
    if (reservedNanoUsd == null) return reject(400, '料金を計算できません')
    const estimate = (reservedNanoUsd * yen) / 1e9
    const reason = (budget) => {
      if (liveApi && !liveApi.key) return '実AIの送信は停止中です'
      if (liveApi && !withinReservationLimit(reservedNanoUsd, yen))
        return '予約上限' + maxReservationYen + '円を超えます。入力を短くしてください'
      if (budget.today.count >= daily) return '本日の回数上限'
      return reservedNanoUsd * yen > Math.round(budget.remaining * 1e9) ? '今月の予算不足' : ''
    }
    if (body.preview) {
      const budget = await summary(day)
      return ok({ budget, estimate, reason: reason(budget) })
    }
    if (
      liveApi &&
      (!liveApi.key ||
        !withinReservationLimit(reservedNanoUsd, yen) ||
        body.confirm !== 'live' ||
        fixture != null)
    )
      return reject(403, '実AIの送信許可・予約上限を確認してください')
    if (
      typeof proposal !== 'string' ||
      !Number.isSafeInteger(turn) ||
      turn < 1 ||
      turn % 2 !== 1 ||
      (!liveApi && !parseDraft(fixture, true))
    )
      return reject(400, '企画または応答を確認してください')
    const id = proposal + ':' + turn
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(input)),
    )
    const fingerprint = Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    const record = await query(
      "SELECT body_json,rev FROM proposals WHERE id=? AND creator_id='owner' AND mode=?",
      proposal,
      mode,
    ).first()
    const saved = JSON.parse(record?.body_json ?? 'null')
    if (!saved || saved.deletedAt || saved.chat[turn - 1] !== input.message)
      return reject(403, '発言を確認してください')
    const output = liveApi ? 0 : Math.ceil(bytes(fixture) / 3)
    if (output > plan.limit) return reject(400, 'モック応答が出力上限を超えています')
    // 同時送信で残額を二重に使わないよう、上限の判定と予約をD1の1つのSQL文で行う。
    const month = day.slice(0, 7) + '-01'
    const { meta } = await query(
      `INSERT INTO ai_usage
      (mode,id,proposal,turn,fingerprint,time,day,kind,model,rate,yen,hold,status,before_bytes,after_bytes)
      SELECT '${mode}',?,?,?,?,?,?,?,?,?,?,?,'処理中',?,?
      WHERE EXISTS(SELECT 1 FROM proposals WHERE id=? AND rev=?)
      AND (SELECT count(*) FROM ai_usage WHERE mode='${mode}' AND day=?) < ?
      AND (SELECT COALESCE(sum(${usedAmountSql}),0) FROM ai_usage WHERE mode='${mode}' AND day BETWEEN ? AND ?) + ? <= ?
      ON CONFLICT(mode,id) DO NOTHING`,
      id,
      proposal,
      turn,
      fingerprint,
      time,
      day,
      plan.kind,
      model,
      JSON.stringify(rate),
      yen,
      reservedNanoUsd,
      plan.before,
      plan.after,
      proposal,
      record.rev,
      day,
      daily,
      month,
      day,
      reservedNanoUsd * yen,
      personal * 1e9,
    ).run()
    if (!meta.changes) {
      const old = await query(
        `SELECT fingerprint,reply FROM ai_usage LEFT JOIN ai_replies USING(mode,id)
        WHERE mode='${mode}' AND id=?`,
        id,
      ).first()
      if (old) {
        if (old.fingerprint !== fingerprint) return reject(409, '送信内容が変わっています')
        return old.reply ? ok({ reply: JSON.parse(old.reply) }) : reject(409, '精算待ち・再送停止')
      }
      const stop = reason(await summary(day))
      return stop ? reject(429, stop) : reject(409, '企画を再読み込みしてください')
    }
    if (liveApi) {
      const { reply, status } = await liveApi.settle({
        db,
        q: query,
        generator: liveApi.generator,
        input: plan.input,
        key: liveApi.key,
        send: liveApi.send,
        model,
        limit: plan.limit,
        clock,
        day,
        rate,
        hold: reservedNanoUsd,
        now: time,
        id,
      })
      return reply
        ? ok({ reply })
        : reject(502, status + '・利用履歴を確認してください。再送は停止しました')
    }
    const tokens = Math.ceil(size / 3),
      amount = cost(rate, tokens, 0, output)
    // 回答の保存と精算は一括で行う。失敗時は両方を取り消し、先に確保した予約額を残す。
    await db.batch([
      query(
        `INSERT INTO ai_replies(mode,id,reply) VALUES('mock',?,?)`,
        id,
        JSON.stringify(fixture),
      ),
      query(
        `UPDATE ai_usage SET status='成功',amount=?,hold=0,input=?,cached=0,output=?,ms=?
         WHERE mode='${mode}' AND id=?`,
        amount,
        tokens,
        output,
        clock() - time,
        id,
      ),
    ])
    return ok({ reply: fixture })
  }
  return { history, draft }
}
