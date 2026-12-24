import { stages, defaultStage } from './src/domain/stages.ts'
function sampleOwner(db, company, id) {
  const users = db
    .prepare('SELECT uid FROM users WHERE company=? AND enabled=1 ORDER BY created,id')
    .all(company)
  const index = Number(
    id.match(/^sample-(?:v1|history)-(\d+)$/)?.[1] ?? (id === 'sample-dialogue-20' ? 1 : 0),
  )
  return users[index % users.length]?.uid
}
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function migrateProposals(db) {
  migrateOriginals(db)
  db.exec(`CREATE TABLE IF NOT EXISTS proposal_shares(
  proposal_pk INTEGER PRIMARY KEY REFERENCES proposals(pk),number INTEGER NOT NULL,
  stage TEXT NOT NULL,editor TEXT NOT NULL,updated INTEGER NOT NULL,
  active INTEGER NOT NULL,rev INTEGER NOT NULL,
  FOREIGN KEY(proposal_pk,number) REFERENCES proposal_versions(proposal_pk,number))`)
}
function migrateOriginals(db) {
  const version = db.prepare('PRAGMA user_version').get().user_version
  if (version === 2) return
  if (version !== 1) throw Error('Unsupported database version')
  const file = db.prepare('PRAGMA database_list').get().file
  if (file && db.prepare('SELECT 1 FROM workspaces LIMIT 1').get())
    db.prepare('VACUUM INTO ?').run(file + '.before-proposals-' + Date.now() + '.bak')
  transaction(db, () => {
    db.exec(`
   CREATE TABLE proposals(
    pk INTEGER PRIMARY KEY,company TEXT NOT NULL,mode TEXT NOT NULL CHECK(mode IN ('mock','live')),
    id TEXT NOT NULL,creator_uid TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN ('ドラフト','会議提出','企画OK','企画NG','書籍化','書籍化中止')),
    content TEXT NOT NULL CHECK(json_valid(content)),rev INTEGER NOT NULL DEFAULT 1,
    updated INTEGER NOT NULL,deleted_at INTEGER,UNIQUE(company,mode,id),
    FOREIGN KEY(company,creator_uid) REFERENCES users(company,uid));
   CREATE INDEX proposal_list ON proposals(company,mode,deleted_at,updated DESC);
   CREATE INDEX proposal_counts ON proposals(company,mode,creator_uid,stage);
   CREATE TABLE proposal_versions(
    proposal_pk INTEGER NOT NULL REFERENCES proposals(pk),number INTEGER NOT NULL,
    snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),PRIMARY KEY(proposal_pk,number));
   CREATE TABLE messages(
    proposal_pk INTEGER NOT NULL REFERENCES proposals(pk),author_uid TEXT NOT NULL REFERENCES users(uid),
    seq INTEGER NOT NULL,role TEXT NOT NULL CHECK(role IN ('user','assistant')),content TEXT NOT NULL,
    PRIMARY KEY(proposal_pk,author_uid,seq));
  `)
    const old = db
      .prepare('SELECT w.*,u.company FROM workspaces w JOIN users u ON u.uid=w.uid')
      .all()
    for (const workspace of old)
      for (const proposal of JSON.parse(workspace.content)) {
        let owner = workspace.uid
        if (proposal.id.startsWith('sample-')) {
          owner =
            db
              .prepare('SELECT uid FROM users WHERE company=? AND id=?')
              .get(workspace.company, proposal.editorId ?? '')?.uid ||
            sampleOwner(db, workspace.company, proposal.id) ||
            workspace.uid
        }
        const result = write(
          db,
          workspace.company,
          workspace.mode,
          owner,
          proposal,
          null,
          workspace.uid,
        )
        if (result.status !== 200) throw Error('Migration failed: ' + proposal.id)
        const key = [workspace.company, workspace.mode, proposal.id]
        const saved = db
          .prepare('SELECT * FROM proposals WHERE company=? AND mode=? AND id=?')
          .get(...key)
        const chat = db
          .prepare('SELECT content FROM messages WHERE proposal_pk=? ORDER BY seq')
          .all(saved.pk)
          .map((m) => m.content)
        const versions = db
          .prepare('SELECT snapshot FROM proposal_versions WHERE proposal_pk=? ORDER BY number')
          .all(saved.pk)
          .map((v) => JSON.parse(v.snapshot))
        if (
          JSON.stringify(chat) !== JSON.stringify(proposal.chat) ||
          JSON.stringify(versions) !== JSON.stringify(proposal.versions || [])
        )
          throw Error('History mismatch')
        const body = JSON.parse(saved.content)
        for (const [key, value] of Object.entries(proposal)) {
          if (
            [
              'id',
              'chat',
              'versions',
              'stage',
              'updated',
              'deletedAt',
              'creatorId',
              'updatedBy',
              'editorId',
              'rev',
              'creatorUid',
            ].includes(key)
          )
            continue
          if (JSON.stringify(body[key]) !== JSON.stringify(value))
            throw Error('Proposal content mismatch')
        }
      }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('Invalid references')
    db.exec('DROP TABLE workspaces; PRAGMA user_version=2')
  })
}
function write(db, company, mode, owner, proposal, existing, author) {
  const {
    id,
    chat,
    versions = [],
    stage = defaultStage,
    updated,
    deletedAt = null,
    creatorId,
    updatedBy,
    editorId,
    rev,
    creatorUid,
    share,
    ...body
  } = proposal
  const content = JSON.stringify(body)
  let pk = existing?.pk
  if (existing) {
    db.prepare(
      'UPDATE proposals SET content=?,stage=?,updated=?,deleted_at=?,rev=rev+1 WHERE pk=?',
    ).run(content, stage, updated, deletedAt, pk)
  } else {
    pk = db
      .prepare(
        'INSERT INTO proposals(company,mode,id,creator_uid,content,stage,updated,deleted_at) VALUES(?,?,?,?,?,?,?,?)',
      )
      .run(company, mode, id, owner, content, stage, updated, deletedAt).lastInsertRowid
  }
  const message = db.prepare('INSERT INTO messages VALUES(?,?,?,?,?)')
  const version = db.prepare('INSERT INTO proposal_versions VALUES(?,?,?)')
  // 企画内の対話はユーザー別、版は企画全体で既存件数を数え、未保存の末尾だけを追加する。
  const storedMessageCount = db
    .prepare('SELECT count(*) n FROM messages WHERE proposal_pk=? AND author_uid=?')
    .get(pk, author).n
  const storedVersionCount = db
    .prepare('SELECT count(*) n FROM proposal_versions WHERE proposal_pk=?')
    .get(pk).n
  if (chat.length < storedMessageCount || versions.length < storedVersionCount)
    throw Error('History truncated')
  for (let i = storedMessageCount; i < chat.length; i++)
    message.run(pk, author, i, i % 2 ? 'assistant' : 'user', chat[i])
  for (let i = storedVersionCount; i < versions.length; i++)
    version.run(pk, i + 1, JSON.stringify(versions[i]))
  return { status: 200, rev: (existing?.rev || 0) + 1 }
}
export function saveProposal(db, currentUser, mode, proposal) {
  if (
    !proposal ||
    typeof proposal.id !== 'string' ||
    !/^(?:[a-f0-9-]{36}|sample-(?:v1-[0-4]|history-[0-2]|full-excel-v1|dialogue-20))$/.test(
      proposal.id,
    ) ||
    !Array.isArray(proposal.chat) ||
    !proposal.chat.every((s) => typeof s === 'string') ||
    !Array.isArray(proposal.versions ?? []) ||
    !Number.isSafeInteger(proposal.updated) ||
    !stages.includes(proposal.stage)
  )
    return { status: 400 }
  return transaction(db, () => {
    const row = db
      .prepare('SELECT pk,creator_uid,rev FROM proposals WHERE company=? AND mode=? AND id=?')
      .get(currentUser.company, mode, proposal.id)
    const owner =
      row?.creator_uid ??
      (proposal.id.startsWith('sample-')
        ? sampleOwner(db, currentUser.company, proposal.id)
        : currentUser.uid)
    if (owner !== currentUser.uid) return { status: 403 }
    if ((row?.rev ?? 0) !== (proposal.rev ?? 0)) return { status: 409 }
    const versions = (proposal.versions || []).map((v) => ({ ...v, createdBy: currentUser.id }))
    const result = write(
      db,
      currentUser.company,
      mode,
      currentUser.uid,
      { ...proposal, versions },
      row,
      currentUser.uid,
    )
    if (proposal.deletedAt != null && row) {
      db.prepare(
        'UPDATE proposal_shares SET active=0,rev=rev+1 WHERE proposal_pk=? AND active=1',
      ).run(row.pk)
      result.share = shareState(db, row.pk)
    }
    return result
  })
}
export function loadProposals(db, currentUser, mode) {
  const rows = db
    .prepare(
      `SELECT p.*,u.id login FROM proposals p JOIN users u ON p.creator_uid=u.uid
  WHERE p.company=? AND p.mode=? AND p.creator_uid=?
  ORDER BY p.updated DESC`,
    )
    .all(currentUser.company, mode, currentUser.uid)
  const messages = db.prepare(
    'SELECT content FROM messages WHERE proposal_pk=? AND author_uid=? ORDER BY seq',
  )
  const snapshots = db.prepare(
    'SELECT snapshot FROM proposal_versions WHERE proposal_pk=? ORDER BY number',
  )
  return rows.map((row) => {
    const proposal = {
      ...JSON.parse(row.content),
      id: row.id,
      creatorUid: row.creator_uid,
      creatorId: row.login,
      editorId: row.login,
      stage: row.stage,
      updated: row.updated,
      deletedAt: row.deleted_at,
      rev: row.rev,
      share: shareState(db, row.pk),
      chat: messages.all(row.pk, currentUser.uid).map((m) => m.content),
    }
    const versions = snapshots.all(row.pk).map((v) => JSON.parse(v.snapshot))
    if (versions.length || proposal.base) proposal.versions = versions
    return proposal
  })
}
function shareState(db, pk) {
  return (
    db
      .prepare(
        'SELECT rev,CASE WHEN active THEN number END number,updated,stage FROM proposal_shares WHERE proposal_pk=?',
      )
      .get(pk) ?? { rev: 0, number: null }
  )
}
export function setShare(db, currentUser, mode, { proposal, number, rev, shareRev }) {
  if (
    typeof proposal !== 'string' ||
    (number !== null && (!Number.isSafeInteger(number) || number < 1))
  )
    return { status: 400 }
  return transaction(db, () => {
    const proposalRow = db
      .prepare(
        'SELECT pk,stage,rev FROM proposals WHERE company=? AND mode=? AND id=? AND creator_uid=? AND deleted_at IS NULL',
      )
      .get(currentUser.company, mode, proposal, currentUser.uid)
    if (!proposalRow) return { status: 404 }
    const current = shareState(db, proposalRow.pk)
    if (current.rev !== shareRev || proposalRow.rev !== rev) return { status: 409 }
    if (number === null) {
      if (!current.number) return { status: 409 }
      db.prepare('UPDATE proposal_shares SET active=0,rev=rev+1 WHERE proposal_pk=?').run(
        proposalRow.pk,
      )
    } else {
      const versionRow = db
        .prepare('SELECT snapshot FROM proposal_versions WHERE proposal_pk=? AND number=?')
        .get(proposalRow.pk, number)
      if (!versionRow || !JSON.parse(versionRow.snapshot)?.values) return { status: 400 }
      db.prepare(
        `INSERT INTO proposal_shares VALUES(?,?,?,?,?,1,1)
    ON CONFLICT(proposal_pk) DO UPDATE SET number=excluded.number,stage=excluded.stage,editor=excluded.editor,
    updated=excluded.updated,active=1,rev=rev+1`,
      ).run(proposalRow.pk, number, proposalRow.stage, currentUser.name, Date.now())
    }
    return { status: 200, share: shareState(db, proposalRow.pk) }
  })
}
const publishedFields =
  'title subtitle copy submittedOn genre releaseOn format pages colors binding ebook firstPrint taxRate priceBase priceTaxIncluded overview target purpose outcome authors comparables differentiation structure chapters extras bookstore ecommerce corporate otherPromotion financialPlan'.split(
    ' ',
  )
export function sharedProposals(db, currentUser, mode, id = null) {
  const rows = db
    .prepare(
      `SELECT p.id,u.id creatorId,s.editor,s.stage,s.updated,s.number,v.snapshot
  FROM proposal_shares s JOIN proposals p ON p.pk=s.proposal_pk JOIN users u ON u.uid=p.creator_uid
  JOIN proposal_versions v ON v.proposal_pk=p.pk AND v.number=s.number
  WHERE p.company=? AND p.mode=? AND p.creator_uid<>? AND p.deleted_at IS NULL AND s.active=1
  AND (? IS NULL OR p.id=?) ORDER BY s.updated DESC`,
    )
    .all(currentUser.company, mode, currentUser.uid, id, id)
  return rows.map(({ snapshot, ...row }) => {
    const { values } = JSON.parse(snapshot)
    for (const k of publishedFields)
      if (['string', 'number'].includes(typeof values[k])) row[k] = values[k]
    return row
  })
}
