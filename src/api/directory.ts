import { ApiError, isObject, type createClient } from './client.ts'

export type Department = { id: string; name: string }
export type Person = {
  id: string
  name: string
  email?: string | null
  roles: string[]
  departments: string[]
  operator?: boolean
}
export type User = Person & { uid: string; enabled: number; imported: boolean; demo: boolean }
export type Directory = {
  rev: string
  companies: { code: string; name: string }[]
  departments: Department[]
  users: User[]
}
export type Preview = {
  importId: string
  plan: { departments: Department[]; users: Person[]; memberships: number }
}
export type Settings = {
  target: string
  name: string
  email: string
  enabled: boolean
  demo: boolean
  departments: string[]
  roles: string[]
}
function named(x: unknown): x is Department & Record<string, unknown> {
  return isObject(x) && typeof x.id === 'string' && typeof x.name === 'string'
}
function person(x: unknown): x is Person & Record<string, unknown> {
  return (
    named(x) &&
    (x.email == null || typeof x.email === 'string') &&
    Array.isArray(x.roles) &&
    x.roles.every((r) => typeof r === 'string') &&
    Array.isArray(x.departments) &&
    x.departments.every((d) => typeof d === 'string')
  )
}
function user(x: unknown): x is User {
  return (
    person(x) &&
    typeof x.uid === 'string' &&
    (x.enabled === 0 || x.enabled === 1) &&
    typeof x.operator === 'boolean' &&
    typeof x.imported === 'boolean' &&
    typeof x.demo === 'boolean'
  )
}
function invalid(): never {
  throw new ApiError('invalid-response')
}

export function createDirectoryApi(post: ReturnType<typeof createClient>, id: string) {
  async function call(action: string, company: string, body: object = {}) {
    try {
      const result = await post('directory', { id, company, action, ...body })
      if (!isObject(result)) return invalid()
      return result
    } catch (error) {
      if (error instanceof ApiError)
        error.message = error.detail || '操作できません。再読み込みしてください。'
      throw error
    }
  }
  return {
    async load(company: string): Promise<Directory> {
      const { rev, companies, departments, users } = await call('list', company)
      if (
        typeof rev !== 'string' ||
        !Array.isArray(companies) ||
        !companies.every(
          (c) => isObject(c) && typeof c.code === 'string' && typeof c.name === 'string',
        ) ||
        !Array.isArray(departments) ||
        !departments.every(named) ||
        !Array.isArray(users) ||
        !users.every(user)
      )
        return invalid()
      return { rev, companies, departments, users }
    },
    async create(company: string, name: string) {
      await call('company', company, { name })
    },
    async department(company: string, rev: string, code: string, name: string, rename: boolean) {
      await call(rename ? 'rename' : 'department', company, { rev, code, name })
    },
    async update(company: string, rev: string, settings: Settings) {
      await call('update', company, { rev, ...settings })
    },
    async preview(company: string, csv: string): Promise<Preview> {
      const { plan, importId } = await call('preview', company, { csv })
      if (
        !isObject(plan) ||
        typeof importId !== 'string' ||
        typeof plan.memberships !== 'number' ||
        !Array.isArray(plan.departments) ||
        !plan.departments.every(named) ||
        !Array.isArray(plan.users) ||
        !plan.users.every(person)
      )
        return invalid()
      return {
        importId,
        plan: { departments: plan.departments, users: plan.users, memberships: plan.memberships },
      }
    },
    async commit(company: string, csv: string, importId: string) {
      const { users } = await call('commit', company, { csv, importId })
      if (typeof users !== 'number' || !Number.isSafeInteger(users) || users < 0) return invalid()
      return { users }
    },
  }
}
