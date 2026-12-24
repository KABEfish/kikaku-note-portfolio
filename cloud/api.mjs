import { defaultEditorName } from '../src/domain/fields.ts'
import {
  interviewCompany,
  interviewProfile,
  colleagueId,
  isInterviewProposal,
} from './interview.mjs'
import { settleLive } from './trial.mjs'
import { isLoadedProposal, stages } from '../src/api/proposals.ts'
import { cloudBudget } from './budget.mjs'

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const ownerId = 'owner'

export async function api(request, db, env = {}, generator, send = fetch) {
  const url = new URL(request.url)
  if (
    request.method !== 'POST' ||
    request.headers.get('origin') !== url.origin ||
    request.headers.get('content-type') !== 'application/json'
  )
    return json({}, 403)
  const body = await request.json().catch(() => null)
  const mode = body?.mode
  const liveGenerator = mode === 'live' && env.STAGE === 'dev' && generator
  const key = env.OPENAI_API_KEY?.trim()
  const budget = cloudBudget(
    db,
    Date.now,
    liveGenerator
      ? {
          generator,
          send,
          settle: settleLive,
          key: env.AI_LIVE_ENABLED === '1' && key && /^[!-~]+$/.test(key) ? key : null,
        }
      : null,
  )
  if (!liveGenerator && mode !== 'mock') return json({}, 400)
  const path = url.pathname.slice(5)
  if (path !== 'load' && (body.uid !== ownerId || body.id !== ownerId)) return json({}, 403)
  const query = (sql, ...args) => db.prepare(sql).bind(...args)
  const colleagueProfile = async () => {
    if (!liveGenerator) return null
    const row = await query('SELECT name FROM owner_profiles WHERE uid=?', colleagueId).first()
    return (
      row && {
        id: colleagueId,
        uid: colleagueId,
        name: row.name,
        ...interviewProfile,
      }
    )
  }
  const profile = async () => ({
    id: ownerId,
    uid: ownerId,
    name:
      (await query('SELECT name FROM owner_profiles WHERE uid=?', ownerId).first())?.name ??
      defaultEditorName,
    ...(liveGenerator ? interviewProfile : { departments: [], created: '' }),
  })
  async function list(creator = ownerId) {
    const { results } = await query(
      'SELECT body_json, rev FROM proposals WHERE creator_id=? AND mode=? AND body_json IS NOT NULL ORDER BY updated_at DESC',
      creator,
      mode,
    ).all()
    return results.map((row) => ({ ...JSON.parse(row.body_json), rev: row.rev }))
  }
  switch (path) {
    case 'load':
      return json({
        ...(await profile()),
        data: await list(),
        company: 'personal',
        companyName: liveGenerator ? interviewCompany : '個人用 ・ モック',
        edit: true,
        manage: false,
        operator: false,
        switched: false,
        budget: true,
        roles: [],
      })
    case 'users':
      return json({ users: [await profile(), await colleagueProfile()].filter(Boolean) })
    case 'profile': {
      const name = typeof body.name === 'string' && body.name.trim()
      if (!name || name.length > 80) return json({}, 400)
      await query(
        'INSERT INTO owner_profiles VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET name=excluded.name',
        ownerId,
        name,
      ).run()
      return json({ name })
    }
    case 'stages': {
      const target = body.user ?? ownerId
      if (target !== ownerId && (target !== colleagueId || !(await colleagueProfile())))
        return json({}, 404)
      const items = await list(target)
      return json({
        counts: Object.fromEntries(
          stages.map((s) => [
            s,
            items.filter((proposal) => !proposal.deletedAt && proposal.stage === s).length,
          ]),
        ),
      })
    }
    case 'shared': {
      // 面接用の6企画は第1版だけを共有し、他の版や対話履歴をレスポンスに含めない。
      const member = await colleagueProfile()
      const data = member
        ? (await list(colleagueId))
            .filter(
              (proposal) =>
                !proposal.deletedAt &&
                isInterviewProposal(proposal.id) &&
                proposal.versions?.[0]?.values,
            )
            .map((proposal) => ({
              ...proposal.versions[0].values,
              id: proposal.id,
              creatorId: member.id,
              editor: member.name,
              stage: proposal.stage,
              updated: proposal.updated,
              number: 1,
            }))
        : []
      if (!body.proposal) return json({ data })
      const item = data.find((proposal) => proposal.id === body.proposal)
      return item ? json({ item }) : json({}, 404)
    }
    case 'usage':
      return budget.history()
    case 'draft':
      return budget.draft(body)
    case 'save': {
      const proposal = body.proposal
      const rev = proposal?.rev ?? 0
      if (
        !Number.isSafeInteger(rev) ||
        rev < 0 ||
        !proposal?.id ||
        !isLoadedProposal({ ...proposal, rev: rev + 1 })
      )
        return json({}, 400)
      const item = { ...proposal, creatorUid: ownerId, creatorId: ownerId }
      delete item.share
      const data = JSON.stringify(item)
      if (new TextEncoder().encode(data).length > 1800000) return json({}, 413)
      const statement =
        rev === 0
          ? query(
              'INSERT INTO proposals(id,creator_id,stage,body_json,mode) VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
              proposal.id,
              ownerId,
              proposal.stage,
              data,
              mode,
            )
          : query(
              'UPDATE proposals SET stage=?,body_json=?,rev=rev+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND creator_id=? AND mode=? AND rev=?',
              proposal.stage,
              data,
              proposal.id,
              ownerId,
              mode,
              rev,
            )
      const { meta } = await statement.run()
      return meta.changes === 1 ? json({ rev: rev + 1 }) : json({}, 409)
    }
    default:
      return json({}, 404)
  }
}
