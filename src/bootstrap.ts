import { mountLogin, showStartupError, startApp } from './App'
import { createServices } from './application/services'
import { createSession, createSessionActions } from './application/session'
import { ApiError } from './api/client'

export async function bootstrap(root: HTMLElement, useServer: boolean) {
  const mode =
    document.documentElement.dataset.ai === 'on' &&
    !new URLSearchParams(location.search).has('mock')
      ? 'live'
      : 'mock'
  const isLiveMode = mode === 'live'
  const session = createSession(mode)
  try {
    if (!useServer) return startApp(root, createServices(root, isLiveMode))
    const identity = await session.login.load()
    const account = {
      ...identity,
      updateHeader: () => {},
      openUsers: () => {},
      openDialog: () => {},
      openEvaluation: () => {},
    }
    const { api, users, proposals, queue, operations } = await session.start(identity, () =>
      account.updateHeader(),
    )
    const cloud = document.documentElement.dataset.cloud === 'owner'
    const actions = createSessionActions(
      queue,
      cloud ? { ...api, logout: async () => {} } : api,
      () => services.busy(),
      () => {
        if (cloud) {
          location.assign('/cdn-cgi/access/logout')
          return
        }
        history.replaceState(null, '', location.pathname + location.search)
        location.reload()
      },
      (locked) => {
        root.inert = locked
      },
    )
    const services = createServices(
      root,
      isLiveMode,
      Object.assign(account, {
        personal: cloud,
        users,
        operations,
        pageSession: { api, queue, actions, proposals },
      }),
    )
    window.addEventListener('beforeunload', (e) => {
      if (actions.unsaved()) {
        e.preventDefault()
        e.returnValue = true
      }
    })
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) location.reload()
    })
    startApp(root, services)
  } catch (error) {
    if (useServer && error instanceof ApiError && error.status === 401) return showLogin()
    showStartupError(root, '企画ノートを開けません。サーバーを確認して再読み込みしてください。')
  }

  function showLogin() {
    const previewEnabled =
      document.documentElement.dataset.ai !== 'on' &&
      location.hostname === '127.0.0.1' &&
      new URLSearchParams(location.search).has('mock')
    mountLogin(root, {
      mock: mode === 'mock',
      lookup: session.login.lookup,
      async authenticate(company, credentials) {
        await session.login.authenticate(company, credentials)
        location.reload()
      },
      preview: previewEnabled
        ? async () => {
            await session.login.preview()
            location.reload()
          }
        : undefined,
    })
  }
}
