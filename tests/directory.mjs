import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { directory } from '../directory.mjs'
import { migrate } from '../company-db.mjs'
const db = new DatabaseSync(':memory:')
migrate(db)
const org = directory(db)
db.exec(
  "INSERT INTO users(uid,company,id,name,salt,hash) VALUES('a','publisher001','abe','A','',zeroblob(64))",
)
org.bootstrap()
const company = 'publisher001'
const call = (action, body = {}, uid = 'a') => org.request({ uid }, { company, action, ...body })
assert.equal(call('list', {}, 'test02').status, 403)
assert.equal(call('company', { company: 'other', name: '別会社' }).status, 200)
const csv =
  '\uFEFFdepartment_code,department_name,login_id,display_name,role,email\r\nnew,新部,x,"A,B",department_head,a@example.org\r\nsales,営業部,x,"A,B",editor,'
const preview = () => call('preview', { csv }).data
const p = preview()
assert.equal(p.plan.memberships, 2)
assert.equal(p.plan.users.length, 1)
for (const invalid of [
  csv + 'b@example.org',
  csv.replace('editor', 'platform_admin'),
  csv.replaceAll(',x,', ',abe,'),
  csv + '\n' + csv.split('\n')[2],
  csv.replace('email', 'password'),
]) {
  assert.equal(call('preview', { csv: invalid }).status, 400)
}
const commit = (job, body = {}) => call('commit', { csv, importId: job.importId, ...body })
assert.equal(commit(p, { company: 'other' }).status, 409)
assert.equal(commit(p, { csv: csv + ' ' }).status, 409)
assert.equal(
  call('department', { rev: call('list').data.rev, code: 'z', name: '追加' }).status,
  200,
)
assert.equal(commit(p).status, 409)
const next = preview()
db.exec("CREATE TRIGGER fail BEFORE INSERT ON grants BEGIN SELECT RAISE(ABORT,'rollback'); END")
assert.throws(() => commit(next), /rollback/)
assert.equal(call('list').data.users.length, 1)
assert.equal(call('list').data.departments.length, 4)
db.exec('DROP TRIGGER fail')
const result = commit(next)
assert.equal(result.status, 200)
assert.deepEqual(commit(next), result)
const user = call('list').data.users.find((u) => u.id === 'x')
assert.equal(user.enabled, 0)
assert.deepEqual(user.roles, ['department_head@new', 'editor'])
assert.equal(call('list', { company: 'other' }).data.users.length, 0)
db.close()
