import { DatabaseSync } from 'node:sqlite'
import { migrate } from '../company-db.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'companies-test-'))
const db = new DatabaseSync(join(dir, 'old.sqlite'))
db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,salt TEXT,hash BLOB,enabled INTEGER,created TEXT);
 CREATE TABLE sessions(token TEXT PRIMARY KEY,uid TEXT REFERENCES users(id),expires INTEGER);
 CREATE TABLE workspaces(uid TEXT REFERENCES users(id),mode TEXT,rev INTEGER,content TEXT,updated TEXT,PRIMARY KEY(uid,mode));
 INSERT INTO users VALUES('abe','A','s',X'AB',1,'2026-12-19'),('test02','B','t',X'CD',1,'2026-12-19');
 INSERT INTO sessions VALUES('test','abe',12345);
 INSERT INTO workspaces VALUES('abe','mock',7,'[{"id":"old"}]','2026-12-19');`)
migrate(db)
migrate(db)
assert.equal(readdirSync(dir).filter((n) => n.endsWith('.bak')).length, 1)
assert.equal(db.prepare('SELECT count(*) n FROM users').get().n, 2)
const row = db
  .prepare(
    'SELECT u.*,w.rev,w.content FROM users u JOIN sessions USING(uid) JOIN workspaces w USING(uid)',
  )
  .get()
assert.equal(row.company, 'publisher001')
assert.equal(row.id, 'abe')
assert.equal(row.rev, 7)
assert.equal(row.hash[0], 171)
assert.equal(JSON.parse(row.content)[0].id, 'old')
assert.equal(row.uid.length, 36)
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
db.close()
console.log('PASS migration and backup')
