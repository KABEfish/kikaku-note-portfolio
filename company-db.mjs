import { randomUUID } from 'node:crypto'

export function migrate(db) {
  if (db.prepare('PRAGMA user_version').get().user_version >= 1) return
  const legacy = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get()
  if (legacy) {
    const file = db.prepare('PRAGMA database_list').get().file
    if (file) db.prepare('VACUUM INTO ?').run(file + '.before-companies-' + Date.now() + '.bak')
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    if (legacy)
      db.exec(
        'ALTER TABLE users RENAME TO old_users; ALTER TABLE sessions RENAME TO old_sessions; ALTER TABLE workspaces RENAME TO old_workspaces;',
      )
    db.exec(`
   CREATE TABLE companies(code TEXT PRIMARY KEY NOT NULL,name TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,
     created TEXT DEFAULT CURRENT_TIMESTAMP,updated TEXT DEFAULT CURRENT_TIMESTAMP);
   CREATE TABLE departments(company TEXT NOT NULL REFERENCES companies(code),id TEXT NOT NULL,name TEXT NOT NULL,
     PRIMARY KEY(company,id),UNIQUE(company,name));
   CREATE TABLE users(uid TEXT PRIMARY KEY NOT NULL,company TEXT NOT NULL REFERENCES companies(code),id TEXT NOT NULL,
     name TEXT NOT NULL,email TEXT,salt TEXT NOT NULL,hash BLOB NOT NULL,enabled INTEGER DEFAULT 1,
     created TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(company,id),UNIQUE(company,uid));
   CREATE TRIGGER immutable_identity BEFORE UPDATE OF uid,company ON users
     BEGIN SELECT RAISE(ABORT,'immutable identity'); END;
   CREATE TABLE user_departments(company TEXT NOT NULL,uid TEXT NOT NULL,department TEXT NOT NULL,
     PRIMARY KEY(company,uid,department),FOREIGN KEY(company,uid) REFERENCES users(company,uid),
     FOREIGN KEY(company,department) REFERENCES departments(company,id));
   CREATE TABLE sessions(token TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users(uid),expires INTEGER);
   CREATE TABLE workspaces(uid TEXT NOT NULL REFERENCES users(uid),mode TEXT,rev INTEGER,content TEXT,updated TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(uid,mode));
   INSERT INTO companies(code,name) VALUES('publisher001','株式会社サンプル出版');
   INSERT INTO departments VALUES('publisher001','edit1','第一編集部'),('publisher001','edit2','第二編集部'),('publisher001','sales','営業部');
  `)
    if (legacy) {
      for (const { id } of db.prepare('SELECT id FROM old_users').all()) {
        db.prepare(
          "INSERT INTO users(uid,company,id,name,salt,hash,enabled,created) SELECT ?,'publisher001',id,name,salt,hash,enabled,created FROM old_users WHERE id=?",
        ).run(randomUUID(), id)
      }
      db.exec(`
    INSERT INTO sessions SELECT s.token,u.uid,s.expires FROM old_sessions s JOIN users u ON u.id=s.uid;
    INSERT INTO workspaces SELECT u.uid,w.mode,w.rev,w.content,w.updated FROM old_workspaces w JOIN users u ON u.id=w.uid;
   `)
      for (const table of ['users', 'sessions', 'workspaces']) {
        if (
          !db
            .prepare(
              'SELECT (SELECT count(*) FROM ' +
                table +
                ')=(SELECT count(*) FROM old_' +
                table +
                ') AS ok',
            )
            .get().ok
        )
          throw Error('Migration mismatch')
      }
      db.exec('DROP TABLE old_sessions; DROP TABLE old_workspaces; DROP TABLE old_users;')
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('Foreign key mismatch')
    db.exec('PRAGMA user_version=1; COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
