import { DatabaseSync } from 'node:sqlite'
import { migrate } from '../company-db.mjs'
import { migrateProposals, loadProposals, saveProposal } from '../proposal-db.mjs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const db = new DatabaseSync(':memory:')
migrate(db)
const company = 'publisher001'
const a = { company, uid: '1', id: 'a' },
  b = { company, uid: '2', id: 'b' }
for (const u of [a, b])
  db.prepare("INSERT INTO users(uid,company,id,name,salt,hash) VALUES(?,?,?,?, 'test',X'00')").run(
    u.uid,
    company,
    u.id,
    u.id,
  )
const make = () => ({
  id: randomUUID(),
  updated: 1,
  title: '原案',
  stage: '企画OK',
  chat: ['個別の相談', '非公開の回答'],
  versions: [{ values: { title: '原案' }, pos: 2 }],
})
const first = make(),
  second = make()
db.prepare("INSERT INTO workspaces(uid,mode,rev,content) VALUES('1','mock',20,?)").run(
  JSON.stringify([first, second]),
)
migrateProposals(db)
migrateProposals(db)
const read = (u) => loadProposals(db, u, 'mock')
const [one, two] = read(a)
assert.deepEqual(one.chat, first.chat)
assert.deepEqual(one.versions, first.versions)
assert(!JSON.stringify(read(b)).includes('非公開'))
assert.deepEqual(read(b), [])
assert.equal(loadProposals(db, a, 'live').length, 0)
const save = (u, p) => saveProposal(db, u, 'mock', p).status
assert.equal(save(b, { ...one, creatorUid: '2' }), 403)
assert.equal(save(a, { ...one, deletedAt: 1 }), 200)
assert.deepEqual(read(b), [])
assert.equal(save(a, two), 200)
assert.equal(save(a, one), 409)
assert.equal(save(a, { ...one, rev: 2, deletedAt: null }), 200)
assert.deepEqual(read(b), [])
console.log('PASS migration, private messages, ownership, independent revisions, trash')
