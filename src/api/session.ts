import { ApiError, createClient, isObject, type Session } from './client.ts'
import { isLoadedProposal, stages, type SavedProposal } from './proposals.ts'
import { createDirectoryApi } from './directory.ts'
import { parseUsage } from './usage.ts'

export type Company = { code: string; name: string; setup: boolean }
export type Credentials = { id: string; password: string; name?: string }
export type Member = {
  uid: string
  id: string
  name: string
  created: string
  departments: string[]
}
export type Account = {
  uid: string
  id: string
  name: string
  company: string
  companyName: string
  edit: boolean
  manage: boolean
  switched: boolean
  operator: boolean
  budget: boolean
  roles: string[]
  data: SavedProposal[]
}

function invalid(): never {
  throw new ApiError('invalid-response')
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((x) => typeof x === 'string')
}
function isAccount(value: unknown): value is Account {
  return (
    isObject(value) &&
    typeof value.uid === 'string' &&
    value.uid.length > 0 &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    typeof value.company === 'string' &&
    typeof value.companyName === 'string' &&
    ['edit', 'manage', 'switched', 'operator', 'budget'].every(
      (key) => typeof value[key] === 'boolean',
    ) &&
    strings(value.roles) &&
    Array.isArray(value.data) &&
    value.data.every(isLoadedProposal)
  )
}
function isMember(value: unknown): value is Member {
  return (
    isObject(value) &&
    typeof value.uid === 'string' &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.created === 'string' &&
    strings(value.departments)
  )
}
function requireAck(value: unknown) {
  if (!isObject(value) || Object.keys(value).length) invalid()
}

export function createLoginApi(mode: Session['mode'], send?: typeof fetch) {
  const post = createClient({ mode }, send)
  return {
    async lookup(company: string): Promise<Company> {
      const result = await post('company', { company })
      if (
        !isObject(result) ||
        result.code !== company ||
        typeof result.name !== 'string' ||
        typeof result.setup !== 'boolean'
      )
        return invalid()
      return { code: company, name: result.name, setup: result.setup }
    },
    async authenticate(company: Company, credentials: Credentials) {
      requireAck(
        await post(company.setup ? 'setup' : 'login', { ...credentials, company: company.code }),
      )
    },
    async preview() {
      if (mode !== 'mock') throw new Error('Preview unavailable')
      requireAck(await post('preview', {}))
    },
    async load() {
      const account = await post('load', {})
      if (!isAccount(account)) return invalid()
      return account
    },
  }
}

export function createAccountApi(session: Session & { id: string }, send?: typeof fetch) {
  const post = createClient(session, send)
  const { id } = session
  return {
    directory: createDirectoryApi(post, id),
    async users(signal?: AbortSignal): Promise<Member[]> {
      const result = await post('users', { id }, signal)
      if (!isObject(result) || !Array.isArray(result.users) || !result.users.every(isMember))
        return invalid()
      return result.users
    },
    async profile(name: string) {
      const result = await post('profile', { id, name })
      if (!isObject(result) || typeof result.name !== 'string') return invalid()
      return result.name
    },
    async stages(user: string) {
      const result = await post('stages', { id, user })
      if (
        !isObject(result) ||
        !isObject(result.counts) ||
        (result.samples !== undefined && !strings(result.samples))
      )
        return invalid()
      const counts: Record<string, number> = {}
      for (const stage of stages) {
        const n = result.counts[stage]
        if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return invalid()
        counts[stage] = n
      }
      return { counts, samples: result.samples }
    },
    async usage() {
      return parseUsage(await post('usage', { id }))
    },
    async switchTo(target: string | null) {
      requireAck(await post('switch', { id, target }))
    },
    async logout() {
      requireAck(await post('logout', { id }))
    },
  }
}
