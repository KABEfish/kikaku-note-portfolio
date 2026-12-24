import { createContext, useContext, type ComponentProps } from 'react'
import { generatePath } from 'react-router'

export const paths = {
  home: '/',
  list: '/proposals',
  proposal: '/proposals/:id',
  history: '/proposals/:id/history',
  preview: '/proposals/:id/preview',
  shared: '/shared/:id',
  users: '/users',
  user: '/users/:id',
} as const

export type Overlay = 'history' | 'preview'
export type Go = (id: string, overlay?: Overlay, text?: string) => void
export const Navigation = createContext<Go | null>(null)

export const proposalId =
  /^(?:[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}|sample-(?:v1-\d+|history-\d+|full-excel-v1|dialogue-20))$/i

export function userPath(id?: string) {
  return id ? generatePath(paths.user, { id }) : paths.users
}

export function destination(id: string, overlay?: Overlay) {
  if (id === 'home' || id === 'new') return paths.home
  if (id === 'list') return paths.list
  if (id.startsWith('shared-')) return generatePath(paths.shared, { id: id.slice(7) })
  return generatePath(paths[overlay || 'proposal'], { id })
}

export function GoButton(props: ComponentProps<'button'> & { 'data-go': string }) {
  const go = useContext(Navigation)
  return <button {...props} onClick={() => go?.(props['data-go'])} />
}
