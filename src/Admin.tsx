import { Fragment, useEffect, useRef, useState } from 'react'

import type { Department, Person, User, Directory, Preview, Settings } from './api/directory'
type Props = {
  initialCompany: string
  uid: string
  operator: boolean
  labels: Record<string, string>
  roleText: (roles: string[]) => string
  load: (company: string) => Promise<Directory>
  create: (company: string, name: string) => Promise<void>
  department: (
    company: string,
    rev: string,
    code: string,
    name: string,
    rename: boolean,
  ) => Promise<void>
  update: (company: string, rev: string, settings: Settings) => Promise<void>
  switchTo: (uid: string) => Promise<void>
  preview: (company: string, csv: string) => Promise<Preview>
  commit: (company: string, csv: string, importId: string) => Promise<{ users: number }>
}
type Run = (task: () => Promise<void>) => Promise<void>

function describe(user: Person, api: Props) {
  const roles = user.operator ? 'システム管理者' : api.roleText(user.roles)
  return (
    user.name +
    ' (' +
    user.id +
    ')　' +
    user.departments.join('・') +
    '　' +
    roles +
    '　' +
    (user.email || '')
  )
}

function toggle(values: string[], key: string) {
  return values.includes(key) ? values.filter((v) => v !== key) : [...values, key]
}

function UserSettings({
  user,
  departments,
  api,
  save,
}: {
  user: User
  departments: Department[]
  api: Props
  save: (settings: Settings) => void
}) {
  const [form, setForm] = useState<Settings>({
    target: user.uid,
    name: user.name,
    email: user.email ?? '',
    enabled: !!user.enabled,
    demo: user.demo,
    departments: user.departments,
    roles: user.roles,
  })
  const locked = user.operator || user.uid === api.uid
  function roleBox(role: string, label: string, disabled = false) {
    return (
      <label key={role}>
        <input
          type="checkbox"
          checked={form.roles.includes(role)}
          disabled={locked || disabled}
          onChange={() => setForm({ ...form, roles: toggle(form.roles, role) })}
        />{' '}
        {label}
        {'　'}
      </label>
    )
  }
  return (
    <>
      <h3>{user.id} の設定</h3>
      <label>
        {'表示名 '}
        <input
          maxLength={40}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
      </label>{' '}
      <label>
        {'メール '}
        <input
          type="email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
      </label>
      <p>所属と部門長</p>
      {departments.map((d) => {
        const role = 'department_head@' + d.id
        const member = form.departments.includes(d.id)
        return (
          <Fragment key={d.id}>
            <label>
              <input
                type="checkbox"
                checked={member}
                disabled={locked && form.roles.includes(role)}
                onChange={() =>
                  setForm({
                    ...form,
                    departments: toggle(form.departments, d.id),
                    roles: member ? form.roles.filter((r) => r !== role) : form.roles,
                  })
                }
              />{' '}
              {d.name}
              {'　'}
            </label>
            {roleBox(role, d.name + 'の部門長', !member)}
            <br />
          </Fragment>
        )
      })}
      <hr />
      {Object.entries(api.labels).map(([role, label]) => roleBox(role, label))}
      <hr />
      {user.imported && (
        <label>
          <input
            type="checkbox"
            checked={form.demo}
            disabled={!api.operator}
            onChange={(e) => setForm({ ...form, demo: e.target.checked })}
          />
          {' 架空ユーザーとして切替を許可　'}
        </label>
      )}
      <label>
        <input
          type="checkbox"
          checked={form.enabled}
          disabled={locked}
          onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
        />
        {' 有効　'}
      </label>
      <button onClick={() => save({ ...form, email: form.email.trim() })}>設定を保存</button>
    </>
  )
}

const header = 'department_code,department_name,login_id,display_name,role,email\n'
function CsvImport({
  api,
  company,
  run,
  clearStatus,
  registered,
}: {
  api: Props
  company: string
  run: Run
  clearStatus: () => void
  registered: (count: number) => Promise<void>
}) {
  const file = useRef<HTMLInputElement>(null)
  const [csv, setCsv] = useState(header)
  const [preview, setPreview] = useState<Preview>()
  const plan = preview?.plan
  function replace(text: string) {
    clearStatus()
    setPreview(undefined)
    setCsv(text)
  }
  function sample() {
    if (csv.trim() !== header.trim() && !confirm('入力中のCSVをサンプルで置き換えますか？')) return
    if (file.current) file.current.value = ''
    replace(
      header +
        [...Object.keys(api.labels), 'department_head']
          .map((role) =>
            ['demo', 'デモ企画部', 'demo_' + role, api.labels[role] || '部門長', role, ''].join(
              ',',
            ),
          )
          .join('\n'),
    )
  }
  async function readFile() {
    replace(header)
    const selected = file.current?.files?.[0]
    if (!selected) return
    if (selected.size > 400000) throw Error('ファイルが大きすぎます')
    setCsv(new TextDecoder('utf-8', { fatal: true }).decode(await selected.arrayBuffer()))
  }
  return (
    <section>
      <h3>初回登録 CSV</h3>
      <p>新規ユーザーのみ、100行まで。登録後はログイン無効です。メール列は省略できます。</p>
      <input ref={file} type="file" accept=".csv" onChange={() => run(readFile)} />
      <button onClick={sample}>架空の5人を入力</button>
      <textarea
        aria-label="登録CSV"
        rows={5}
        spellCheck={false}
        value={csv}
        onChange={(e) => replace(e.target.value)}
      />
      <button
        onClick={() =>
          run(async () => {
            setPreview(undefined)
            setPreview(await api.preview(company, csv))
          })
        }
      >
        内容を確認
      </button>
      {plan && preview && (
        <>
          <div>
            {[
              '新規 ' +
                plan.departments.length +
                '部署、' +
                plan.users.length +
                '人、所属' +
                plan.memberships +
                '件',
              ...plan.departments.map((d) => d.id + '　' + d.name),
              ...plan.users.map((u) => describe(u, api)),
            ].join('\n')}
          </div>
          <button
            className="green"
            onClick={() =>
              run(async () => {
                const result = await api.commit(company, csv, preview.importId)
                setPreview(undefined)
                await registered(result.users)
              })
            }
          >
            一括登録を確定
          </button>
        </>
      )}
    </section>
  )
}

type Editing = { user: User } | { department: Department }

export function Admin({ api, close }: { api: Props; close: () => void }) {
  const [company, setCompany] = useState(api.initialCompany)
  const [data, setData] = useState<Directory>()
  const [busy, setBusy] = useState(true)
  const [status, setStatus] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<Editing>()
  const editor = useRef<HTMLElement>(null)
  const rename = useRef<HTMLInputElement>(null)

  const run: Run = async (task) => {
    setBusy(true)
    setStatus('')
    try {
      await task()
    } catch (error) {
      setStatus(
        error instanceof Error && error.message !== 'directory'
          ? error.message
          : '操作できません。再読み込みしてください。',
      )
    } finally {
      setBusy(false)
    }
  }
  async function refresh(target: string, message = '') {
    const result = await api.load(target)
    setData(result)
    setCompany(target)
    setEditing(undefined)
    setCode('')
    setName('')
    setStatus(message)
  }
  useEffect(() => {
    void run(() => refresh(api.initialCompany))
  }, [api])
  useEffect(() => {
    if (editing) editor.current?.scrollIntoView({ block: 'nearest' })
  }, [editing])

  return (
    <>
      <button style={{ float: 'right' }} onClick={close}>
        閉じる
      </button>
      <h2>組織管理</h2>
      <fieldset disabled={busy}>
        {data && (
          <>
            <label>
              {'対象会社 '}
              <select
                value={company}
                onChange={(e) => {
                  const target = e.target.value
                  void run(() => refresh(target))
                }}
              >
                {data.companies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </label>
            <details>
              <summary>{api.operator ? '会社・部署を追加' : '部署を追加'}</summary>
              <input
                placeholder="新しいID"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <input placeholder="名称" value={name} onChange={(e) => setName(e.target.value)} />
              {api.operator && (
                <button
                  onClick={() =>
                    run(async () => {
                      await api.create(code.trim(), name)
                      await refresh(code.trim())
                    })
                  }
                >
                  会社を追加
                </button>
              )}
              <button
                onClick={() =>
                  run(async () => {
                    await api.department(company, data.rev, code.trim(), name, false)
                    await refresh(company)
                  })
                }
              >
                部署を追加
              </button>
            </details>
            <h3>登録状況</h3>
            <div>
              {data.departments.map((d) => (
                <button key={d.id} onClick={() => setEditing({ department: d })}>
                  {d.name} ({d.id})
                </button>
              ))}
              {data.users.map((u) => (
                <p key={u.uid}>
                  {u.enabled ? '有効　' : '無効　'}
                  {describe(u, api)}{' '}
                  {(!u.operator || api.operator) && (
                    <button onClick={() => setEditing({ user: u })}>編集</button>
                  )}{' '}
                  {api.operator && u.demo && !!u.enabled && (
                    <button onClick={() => run(() => api.switchTo(u.uid))}>切替</button>
                  )}
                </p>
              ))}
            </div>
            <section ref={editor}>
              {editing &&
                ('user' in editing ? (
                  <UserSettings
                    key={editing.user.uid}
                    api={api}
                    user={editing.user}
                    departments={data.departments}
                    save={(settings) =>
                      run(async () => {
                        await api.update(company, data.rev, settings)
                        await refresh(company, '設定を保存しました')
                      })
                    }
                  />
                ) : (
                  <Fragment key={editing.department.id}>
                    <label>
                      {'部署名 '}
                      <input ref={rename} maxLength={40} defaultValue={editing.department.name} />
                    </label>
                    <button
                      onClick={() =>
                        run(async () => {
                          await api.department(
                            company,
                            data.rev,
                            editing.department.id,
                            rename.current!.value,
                            true,
                          )
                          await refresh(company)
                        })
                      }
                    >
                      部署名を保存
                    </button>
                  </Fragment>
                ))}
            </section>
            {api.operator && (
              <CsvImport
                key={company + ':' + data.rev}
                api={api}
                company={company}
                run={run}
                clearStatus={() => setStatus('')}
                registered={(count) => refresh(company, count + '人を登録しました')}
              />
            )}
          </>
        )}
      </fieldset>
      <p role="status">{status}</p>
    </>
  )
}
