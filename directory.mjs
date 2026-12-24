import { createHash, randomUUID } from 'node:crypto'

function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}
const code = (s) => typeof s === 'string' && /^[A-Za-z0-9_.-]{1,48}$/.test(s)
const validName = (s) => typeof s === 'string' && s.trim() && s.length <= 40
const roles = ['editor', 'viewer', 'budget_admin', 'company_admin', 'department_head']
function parse(csv, state) {
  const lines = csv
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/)
  const header = lines.shift(),
    base = 'department_code,department_name,login_id,display_name,role'
  check(header === base || header === base + ',email', '1行目の列名が不正です')
  check(lines.length && lines.length <= 100, 'データは1〜100行です')
  const departments = new Map(state.departments.map((d) => [d.id, d.name]))
  const users = new Map(),
    seen = new Set(),
    added = []
  let memberships = 0
  lines.forEach((line, i) => {
    const requireRow = (ok, msg) => check(ok, i + 2 + '行目 ' + msg)
    const fields = [],
      pattern = /(?:"((?:[^"]|"")*)"|([^",]*)),/y
    while (pattern.lastIndex <= line.length) {
      const match = pattern.exec(line + ',')
      requireRow(match, '引用符を確認してください')
      fields.push((match[1]?.replaceAll('""', '"') ?? match[2]).trim())
    }
    requireRow(fields.length === header.split(',').length, '列数が違います')
    const [dep, label, id, name, role, email = ''] = fields
    requireRow(
      code(dep) && code(id) && validName(label) && validName(name),
      'IDまたは名称が不正です',
    )
    requireRow(roles.includes(role), '指定できない役割です')
    requireRow(
      !email || (email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)),
      'メール形式が不正です',
    )
    requireRow(!state.users.some((u) => u.id === id), '登録済みのIDです')
    if (!departments.has(dep)) {
      requireRow(![...departments.values()].includes(label), '部署名が重複しています')
      departments.set(dep, label)
      added.push({ id: dep, name: label })
    }
    requireRow(departments.get(dep) === label, '部署名が一致しません')
    const key = JSON.stringify([dep, id, role])
    requireRow(!seen.has(key), '所属と役割が重複しています')
    seen.add(key)
    const importedUser = users.get(id) || { id, name, email, departments: [], roles: [] }
    requireRow(
      name === importedUser.name && (!email || !importedUser.email || importedUser.email === email),
      '表示名またはメールが一致しません',
    )
    importedUser.email ||= email
    if (!importedUser.departments.includes(dep)) {
      importedUser.departments.push(dep)
      memberships++
    }
    const grant = role === 'department_head' ? role + '@' + dep : role
    if (!importedUser.roles.includes(grant)) importedUser.roles.push(grant)
    users.set(id, importedUser)
  })
  return { departments: added, users: [...users.values()], memberships }
}

export function directory(db) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS preview_account(slot INTEGER PRIMARY KEY CHECK(slot=1),uid TEXT UNIQUE REFERENCES users(uid));
 CREATE TABLE IF NOT EXISTS operators(uid TEXT PRIMARY KEY REFERENCES users(uid));
 CREATE TABLE IF NOT EXISTS demo_users(uid TEXT PRIMARY KEY REFERENCES users(uid));
 CREATE TABLE IF NOT EXISTS demo_sessions(token TEXT PRIMARY KEY REFERENCES sessions(token) ON DELETE CASCADE, target TEXT REFERENCES demo_users(uid) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS directory_versions(company TEXT PRIMARY KEY REFERENCES companies(code),rev INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS grants(uid TEXT REFERENCES users(uid),role TEXT,PRIMARY KEY(uid,role));
 CREATE TABLE IF NOT EXISTS imports(id TEXT PRIMARY KEY,company TEXT,actor TEXT,digest TEXT,rev TEXT,expires INTEGER,result TEXT);
 `)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const hash = (value) => createHash('sha256').update(value).digest('hex')
  const bootstrap = () =>
    run(
      'INSERT OR IGNORE INTO operators SELECT uid FROM users WHERE enabled=1 AND uid NOT IN (SELECT uid FROM preview_account) AND (SELECT count(*) FROM users WHERE uid NOT IN (SELECT uid FROM preview_account))=1 AND NOT EXISTS(SELECT 1 FROM operators)',
    )
  if (process.env.KIKAKU_DEMO_OWNER) {
    run(
      "INSERT OR IGNORE INTO operators SELECT uid FROM users WHERE enabled=1 AND company='publisher001' AND id=? AND NOT EXISTS(SELECT 1 FROM operators)",
      process.env.KIKAKU_DEMO_OWNER,
    )
  }
  const operator = (uid) => !!get('SELECT 1 FROM operators WHERE uid=?', uid)
  function permissions(uid) {
    const admin = operator(uid)
    const assigned = all('SELECT role FROM grants WHERE uid=?', uid).map((r) => r.role)
    if (!assigned.length) assigned.push('editor')
    return {
      operator: admin,
      roles: assigned,
      manage: admin || assigned.includes('company_admin'),
      edit: admin || assigned.includes('editor'),
      budget: admin || assigned.includes('budget_admin'),
    }
  }
  function bump(company) {
    run(
      'INSERT INTO directory_versions VALUES(?,1) ON CONFLICT(company) DO UPDATE SET rev=rev+1',
      company,
    )
  }
  function processRequest(currentUser, requestBody) {
    const { company, action, csv } = requestBody
    const access = permissions(currentUser.uid)
    check(
      access.operator ||
        (access.manage &&
          company === currentUser.company &&
          ['list', 'department', 'rename', 'update'].includes(action)),
      '権限がありません',
      403,
    )
    check(code(company), '会社IDを確認してください')
    if (action === 'company') {
      check(validName(requestBody.name), '会社名を確認してください')
      check(!get('SELECT 1 FROM companies WHERE code=?', company), '登録済みの会社です', 409)
      run('INSERT INTO companies(code,name) VALUES(?,?)', company, requestBody.name.trim())
    }
    const companies = all('SELECT code,name FROM companies WHERE enabled=1 ORDER BY code').filter(
      (c) => access.operator || c.code === currentUser.company,
    )
    check(
      companies.some((c) => c.code === company),
      '会社が見つかりません',
      404,
    )
    const state = {
      departments: all('SELECT id,name FROM departments WHERE company=? ORDER BY id', company),
      users: all(
        'SELECT uid,id,name,email,enabled FROM users WHERE company=? ORDER BY id',
        company,
      ),
    }
    for (const u of state.users) {
      u.operator = operator(u.uid)
      u.demo = !!get('SELECT 1 FROM demo_users WHERE uid=?', u.uid)
      u.imported = !!get('SELECT 1 FROM users WHERE uid=? AND hash=zeroblob(64)', u.uid)
      u.departments = all(
        'SELECT department FROM user_departments WHERE uid=? ORDER BY department',
        u.uid,
      ).map((d) => d.department)
      u.roles = permissions(u.uid).roles
    }
    const rev = hash(
      JSON.stringify([state, get('SELECT rev FROM directory_versions WHERE company=?', company)]),
    )
    if (action === 'list' || action === 'company') return { companies, ...state, rev }
    if (action === 'rename' || action === 'update') {
      check(requestBody.rev === rev, '組織情報が変わりました。開き直してください', 409)
      check(validName(requestBody.name), '名称を確認してください')
      if (action === 'rename') {
        check(
          state.departments.some((d) => d.id === requestBody.code),
          '対象部署がありません',
        )
        check(
          !state.departments.some(
            (d) => d.id !== requestBody.code && d.name === requestBody.name.trim(),
          ),
          '登録済みの名称です',
          409,
        )
        run(
          'UPDATE departments SET name=? WHERE company=? AND id=?',
          requestBody.name.trim(),
          company,
          requestBody.code,
        )
      } else {
        const targetUser = state.users.find((x) => x.uid === requestBody.target)
        check(
          targetUser && (!targetUser.operator || access.operator),
          '変更できない利用者です',
          403,
        )
        const { email, enabled, demo, departments, roles: requested } = requestBody
        check(typeof enabled === 'boolean' && typeof demo === 'boolean', '状態を確認してください')
        check(
          !demo || (targetUser.imported && !targetUser.operator),
          'CSVの架空ユーザーのみ切替可能です',
        )
        check(access.operator || demo === targetUser.demo, '切替設定は運営者専用です', 403)
        check(
          !enabled || !targetUser.imported || demo,
          '初回登録者は架空ユーザーに指定してから有効化してください',
        )
        check(
          typeof email === 'string' &&
            (!email || (email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))),
          'メールを確認してください',
        )
        check(
          Array.isArray(departments) &&
            departments.every((id) => state.departments.some((d) => d.id === id)),
          '所属部署を確認してください',
        )
        const allowed = [...roles.slice(0, -1), ...departments.map((id) => 'department_head@' + id)]
        check(
          Array.isArray(requested) &&
            requested.length &&
            requested.every((r) => allowed.includes(r)),
          '役割と部門長の所属を確認してください',
        )
        const changed =
          JSON.stringify([...new Set(requested)].sort()) !== JSON.stringify(targetUser.roles)
        check(
          !(targetUser.operator || targetUser.uid === currentUser.uid) || (enabled && !changed),
          '本人・運営者の停止や権限変更はできません',
          403,
        )
        run(
          'UPDATE users SET name=?,email=?,enabled=? WHERE uid=?',
          requestBody.name.trim(),
          email || null,
          +enabled,
          targetUser.uid,
        )
        run('DELETE FROM user_departments WHERE uid=?', targetUser.uid)
        for (const dep of new Set(departments))
          run('INSERT INTO user_departments VALUES(?,?,?)', company, targetUser.uid, dep)
        run('DELETE FROM grants WHERE uid=?', targetUser.uid)
        for (const role of new Set(requested))
          run('INSERT INTO grants VALUES(?,?)', targetUser.uid, role)
        if (!enabled || changed) {
          run(
            'DELETE FROM sessions WHERE uid=? OR token IN (SELECT token FROM demo_sessions WHERE target=?)',
            targetUser.uid,
            targetUser.uid,
          )
        }
        if (demo) run('INSERT OR IGNORE INTO demo_users VALUES(?)', targetUser.uid)
        else run('DELETE FROM demo_users WHERE uid=?', targetUser.uid)
      }
      bump(company)
      return {}
    }
    if (action === 'department') {
      check(requestBody.rev === rev, '再読み込みしてください', 409)
      check(code(requestBody.code) && validName(requestBody.name), '部署IDと名称を確認してください')
      check(
        !state.departments.some(
          (d) => d.id === requestBody.code || d.name === requestBody.name.trim(),
        ),
        '登録済みの部署です',
        409,
      )
      run(
        'INSERT INTO departments VALUES(?,?,?)',
        company,
        requestBody.code,
        requestBody.name.trim(),
      )
      bump(company)
      return {}
    }
    check(typeof csv === 'string' && csv.length <= 100000, 'CSVを確認してください')
    const digest = hash(csv)
    if (action === 'preview') {
      const plan = parse(csv, state),
        id = randomUUID()
      run('DELETE FROM imports WHERE expires<? AND result IS NULL', Date.now())
      run(
        'INSERT INTO imports VALUES(?,?,?,?,?,?,NULL)',
        id,
        company,
        currentUser.uid,
        digest,
        rev,
        Date.now() + 600000,
      )
      return { plan, importId: id }
    }
    check(action === 'commit' && typeof requestBody.importId === 'string', '操作が不正です')
    const job = get(
      'SELECT * FROM imports WHERE id=? AND actor=? AND company=? AND digest=?',
      requestBody.importId,
      currentUser.uid,
      company,
      digest,
    )
    check(job, '内容が変わりました。再確認してください', 409)
    if (job.result) return JSON.parse(job.result)
    check(
      job.expires > Date.now() && rev === job.rev,
      '期限切れまたは組織変更のため再確認してください',
      409,
    )
    const plan = parse(csv, state)
    for (const department of plan.departments)
      run('INSERT INTO departments VALUES(?,?,?)', company, department.id, department.name)
    for (const importedUser of plan.users) {
      const uid = randomUUID()
      run(
        'INSERT INTO users(uid,company,id,name,email,enabled,salt,hash) VALUES(?,?,?,?,?,0,?,zeroblob(64))',
        uid,
        company,
        importedUser.id,
        importedUser.name,
        importedUser.email || null,
        randomUUID(),
      )
      for (const dep of importedUser.departments)
        run('INSERT INTO user_departments VALUES(?,?,?)', company, uid, dep)
      for (const role of importedUser.roles) run('INSERT INTO grants VALUES(?,?)', uid, role)
    }
    const result = {
      users: plan.users.length,
      departments: plan.departments.length,
      memberships: plan.memberships,
    }
    run('UPDATE imports SET result=? WHERE id=?', JSON.stringify(result), job.id)
    bump(company)
    return result
  }
  return {
    bootstrap,
    operator,
    permissions,
    bump,
    request(currentUser, requestBody) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const data = processRequest(currentUser, requestBody)
        db.exec('COMMIT')
        return { status: 200, data }
      } catch (e) {
        db.exec('ROLLBACK')
        if (!e.status) throw e
        return { status: e.status, data: { message: e.message } }
      }
    },
  }
}
