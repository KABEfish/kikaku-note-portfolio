import {
  cloudModel,
  outputTokens,
  reservationBuffer,
  withinReservationLimit,
} from '../src/ai/settings.mjs'
import { limits } from './budget.mjs'
import { cost, dayOf, rateFor } from '../src/ai/pricing.mjs'
import { DraftError } from '../src/ai/generator.mjs'

const { yen, daily, personal } = limits
const model = cloudModel.id
const firstId = 'first-live-trial'
const secondId = 'second-live-trial'
const id = 'third-live-trial'
const input = {
  mode: 'create',
  message: '初めて引き継ぎをする人のための業務整理の本',
  current: {},
  history: [],
}
const limit = outputTokens.create
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const reject = (status, error) => json({ error }, status)

// 送信内容、キー、単価、検証ID、使用量にはクライアントから渡された値を使わない。
export async function trial(request, env, generator, send = fetch, clock = Date.now) {
  if (env.STAGE !== 'dev') return reject(404, '対象外')
  const db = env.DB
  const query = (sql, ...args) => db.prepare(sql).bind(...args)
  const now = clock(),
    day = dayOf(now),
    rate = rateFor(model, day)
  const size = new TextEncoder().encode(generator.requestBody(input, model, limit)).length
  const reservedNanoUsd = cost(rate, size + reservationBuffer, 0, limit)
  const key = env.OPENAI_API_KEY?.trim()
  const enabled = env.AI_THIRD_TRIAL_ENABLED === '1' && !!key && /^[!-~]+$/.test(key)
  const safe = withinReservationLimit(reservedNanoUsd, yen)
  // 見積もりと予約で許可条件がずれないよう、同じ判定式を使う。
  const eligible = `(SELECT count(*) FROM ai_usage WHERE mode='live' AND id IN (?,?) AND status IN ('未確定','失敗','成功'))=2
    AND (SELECT count(*) FROM ai_usage WHERE mode='live' AND day=?) < ?
    AND (SELECT COALESCE(sum((COALESCE(amount,0)+hold)*yen),0) FROM ai_usage
      WHERE mode='live' AND day BETWEEN ? AND ?) + ? <= ?`
  const params = [
    firstId,
    secondId,
    day,
    daily,
    day.slice(0, 7) + '-01',
    day,
    reservedNanoUsd * yen,
    personal * 1e9,
  ]
  async function readEntry(keyId) {
    const entry = await query(
      `SELECT time,status,model,input,cached,output,amount,hold,ms,yen,reply,diagnostics
      FROM ai_usage LEFT JOIN ai_replies USING(mode,id) WHERE mode='live' AND id=?`,
      keyId,
    ).first()
    if (entry) {
      if (entry.status === '処理中' && clock() - entry.time > 90000) entry.status = '未確定'
      entry.costYen = entry.amount == null ? null : (entry.amount * entry.yen) / 1e9
      entry.heldYen = (entry.hold * entry.yen) / 1e9
      if (entry.reply) entry.reply = JSON.parse(entry.reply)
      if (entry.diagnostics) entry.diagnostics = JSON.parse(entry.diagnostics)
    }
    return entry ?? null
  }
  async function report() {
    const first = await readEntry(firstId)
    const second = await readEntry(secondId)
    const entry = await readEntry(id)
    const allowed =
      enabled && safe && !entry && !!(await query(`SELECT 1 WHERE ${eligible}`, ...params).first())
    return json({
      message: input.message,
      model,
      limit,
      estimate: reservedNanoUsd == null ? null : (reservedNanoUsd * yen) / 1e9,
      enabled: allowed,
      first,
      second,
      entry,
    })
  }
  if (request.method === 'GET') return report()
  if (
    request.method !== 'POST' ||
    request.headers.get('origin') !== new URL(request.url).origin ||
    request.headers.get('content-type') !== 'application/json'
  )
    return reject(403, '送信元を確認してください')
  const body = await request.json().catch(() => null)
  if (!enabled || !safe || body?.confirm !== id || Object.keys(body).length !== 1)
    return reject(403, '第3回検証は無効です')
  // 月が替わっても同じ検証を繰り返せないよう、検証IDを固定して主キーの重複を防ぐ。
  const { meta } = await query(
    `INSERT INTO ai_usage
    (mode,id,proposal,turn,fingerprint,time,day,kind,model,rate,yen,hold,status,before_bytes,after_bytes)
    SELECT 'live',?,'trial',3,'fixed-v1',?,?,'第3回検証',?,?,?,?,'処理中',?,?
    WHERE ${eligible}
    ON CONFLICT(mode,id) DO NOTHING`,
    id,
    now,
    day,
    model,
    JSON.stringify(rate),
    yen,
    reservedNanoUsd,
    size,
    size,
    ...params,
  ).run()
  if (meta.changes !== 1) return reject(409, '送信済みまたは予算不足です。結果を再読込してください')
  await settleLive({
    db,
    q: query,
    generator,
    input,
    key,
    send,
    model,
    limit,
    clock,
    day,
    rate,
    hold: reservedNanoUsd,
    now,
    id,
  })
  return report()
}

export async function settleLive({
  db,
  q,
  generator,
  input,
  key,
  send,
  model,
  limit,
  clock,
  day,
  rate,
  hold,
  now,
  id,
}) {
  let usage, responseModel, reply
  const started = clock()
  const diagnostic = { stage: 'transport', http: null, requestId: null, code: null }
  try {
    reply = await generator.generate(
      input,
      key,
      send,
      model,
      limit,
      (u, m) => {
        usage = u
        responseModel = m
        diagnostic.stage = 'output'
      },
      (status, rid) => {
        diagnostic.http = status
        diagnostic.stage = status >= 300 ? 'http' : 'response'
        if (typeof rid === 'string' && /^req_[a-zA-Z0-9]{8,64}$/.test(rid))
          diagnostic.requestId = rid
      },
    )
  } catch (error) {
    // 診断には内部コードだけを残し、外部APIのエラー本文やヘッダーは記録しない。
    diagnostic.code = error instanceof DraftError ? error.message : 'UNEXPECTED'
  }
  diagnostic.elapsedMs = clock() - started
  const cached = usage?.input_tokens_details?.cached_tokens ?? 0
  const applied = rateFor(responseModel, day)
  const amount = cost(applied, usage?.input_tokens, cached, usage?.output_tokens)
  // 回答の成否と料金の確定は別に判定する。金額を算出できない場合は予約額を維持する。
  const known = amount !== null
  if (!known && !diagnostic.code) {
    diagnostic.stage = 'usage'
    diagnostic.code = applied ? 'INVALID_USAGE' : 'UNKNOWN_RATE'
  }
  if (!diagnostic.code) diagnostic.stage = 'completed'
  const status = !known ? '未確定' : reply ? '成功' : '失敗'
  const writes = [
    q(
      `UPDATE ai_usage SET status=?,model=?,rate=?,amount=?,hold=?,input=?,cached=?,output=?,ms=?,diagnostics=?
    WHERE mode='live' AND id=? AND status='処理中'`,
      status,
      applied ? responseModel : model,
      JSON.stringify(applied ?? rate),
      amount,
      known ? 0 : hold,
      known ? usage.input_tokens : null,
      known ? cached : null,
      known ? usage.output_tokens : null,
      clock() - now,
      JSON.stringify(diagnostic),
      id,
    ),
  ]
  if (reply && known)
    writes.push(q("INSERT INTO ai_replies VALUES('live',?,?)", id, JSON.stringify(reply)))
  try {
    await db.batch(writes)
  } catch {
    console.error(JSON.stringify({ event: 'trial_settlement_failed', ...diagnostic }))
    throw new Error('Trial settlement failed')
  }
  return { status, reply: known ? reply : null }
}
