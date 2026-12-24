import { Dialog, type LocalDialog, type RouteDialog } from './Dialog'
import {
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  HashRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
} from 'react-router'
import { Header, type Session } from './Header'
import { Login } from './Login'
import { MissingProposalNotice, NotFound, StartupError } from './Feedback'
import { NewProposal } from './NewProposal'
import { ProposalList } from './ProposalList'
import { ProposalDetail, type DetailSource } from './ProposalDetail'
import { Users } from './UserList'
import { SharedReader } from './Sharing'
import {
  Navigation,
  paths,
  userPath,
  destination,
  proposalId,
  type Go,
  type Overlay,
} from './Navigation'

export type Services = DetailSource & {
  live: boolean
  session: () => Session | undefined
  connect: (
    go: Go,
    users: (id?: string) => void,
    updateHeader: () => void,
    openDialog: (model: LocalDialog) => void,
  ) => void
  busy: () => boolean
  exists: (id: string) => boolean
  home: () => Omit<ComponentProps<typeof NewProposal>, 'busy' | 'initialText'>
  list: () => ComponentProps<typeof ProposalList>
  users: (id?: string) => ComponentProps<typeof Users>
  shared: (id: string) => ComponentProps<typeof SharedReader>
  overlayProps: (id: string, kind: Overlay, close: () => void) => RouteDialog | undefined
}

function Home({
  api,
  text,
  busy,
  focus,
}: {
  api: Services
  text: string
  busy: boolean
  focus: boolean
}) {
  const [props] = useState(api.home)
  return <NewProposal {...props} busy={busy} initialText={text} focus={focus} />
}

function List({ api }: { api: Services }) {
  const [props] = useState(api.list)
  return <ProposalList {...props} />
}

function UserPage({ api, id }: { api: Services; id?: string }) {
  const [props] = useState(() => api.users(id))
  return <Users {...props} />
}

function SharedPage({ api, id }: { api: Services; id: string }) {
  const [props] = useState(() => api.shared(id))
  return <SharedReader {...props} />
}

function AccountPage({ api, shared = false }: { api: Services; shared?: boolean }) {
  const { id } = useParams()
  if (shared)
    return id && /^[\w-]+$/.test(id) ? <SharedPage key={id} id={id} api={api} /> : <NotFound />
  if (id && !/^[A-Za-z0-9_.-]+$/.test(id)) return <NotFound />
  return <UserPage key={id} id={id} api={api} />
}

// A route unmount closes the native dialog without triggering another navigation.
function OverlayRoute({ api, kind }: { api: Services; kind: Overlay }) {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const busy = useSyncExternalStore(api.subscribe, api.busy)
  const overlay = useMemo(() => {
    if (!id) return
    const detail = destination(id)
    function dismiss() {
      if (location.state?.from === detail) navigate(-1)
      else navigate(detail, { replace: true })
    }
    const model = api.overlayProps(id, kind, dismiss)
    return model && { model, dismiss }
  }, [api, id, kind, location, navigate, busy])
  return overlay ? <Dialog key={kind} model={overlay.model} onDismiss={overlay.dismiss} /> : null
}

function DetailPage({
  api,
  busy,
  container,
}: {
  api: Services
  busy: boolean
  container: HTMLElement
}) {
  const { id } = useParams()
  const valid = !!id && proposalId.test(id)
  const exists = valid && api.exists(id)
  useLayoutEffect(() => {
    if (!exists) return
    container.classList.add('workspace')
    container.classList.toggle('sample', id.startsWith('sample-v1-'))
    window.scrollTo(0, 0)
    return () => container.classList.remove('workspace', 'sample')
  }, [container, id, exists])
  if (!valid) return <NotFound />
  if (!exists) return <Navigate to="/" replace state={{ missing: true }} />
  return <ProposalDetail key={id} id={id} source={api} busy={busy} />
}

function AppShell({ api, container }: { api: Services; container: HTMLElement }) {
  const location = useLocation()
  const navigate = useNavigate()
  const action = useNavigationType()
  const [modal, setModal] = useState<LocalDialog>()
  const [session, setSession] = useState(api.session)
  const busy = useSyncExternalStore(api.subscribe, api.busy)
  const draft = useRef('')
  const go: Go = (id, overlay, text) => {
    const path = destination(id, overlay)
    draft.current = text ?? ''
    const state = overlay ? { from: location.pathname } : id === 'new' ? { focus: true } : null
    navigate(path, { state, replace: path === location.pathname + location.search })
  }
  useLayoutEffect(() => {
    api.connect(
      go,
      (id) => navigate(userPath(id)),
      () => setSession(api.session()),
      setModal,
    )
  })
  useLayoutEffect(() => {
    draft.current = ''
    if (!location.pathname.startsWith('/proposals/')) window.scrollTo(0, 0)
    setModal(undefined)
  }, [location.key])
  const users = !!session && /^\/users(?:\/|$)/.test(location.pathname)
  const intent = action === 'POP' ? null : location.state
  return (
    <Navigation.Provider value={go}>
      <nav aria-label="メイン">
        <Header live={api.live} session={session} />
      </nav>
      <main className={users ? 'people' : undefined}>
        <Routes>
          <Route
            caseSensitive
            path={paths.home}
            element={
              session && !session.edit ? (
                <List api={api} />
              ) : (
                <Home
                  key={location.key}
                  api={api}
                  busy={busy}
                  text={draft.current}
                  focus={!!intent?.focus}
                />
              )
            }
          />
          <Route caseSensitive path={paths.list} element={<List api={api} />} />
          <Route
            caseSensitive
            path={paths.proposal}
            element={<DetailPage api={api} busy={busy} container={container} />}
          >
            <Route
              caseSensitive
              path="history"
              element={<OverlayRoute api={api} kind="history" />}
            />
            <Route
              caseSensitive
              path="preview"
              element={<OverlayRoute api={api} kind="preview" />}
            />
          </Route>
          {session && (
            <>
              <Route caseSensitive path={paths.shared} element={<AccountPage api={api} shared />} />
              <Route caseSensitive path={paths.users} element={<AccountPage api={api} />} />
              <Route caseSensitive path={paths.user} element={<AccountPage api={api} />} />
            </>
          )}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      {modal && <Dialog key={modal.kind} model={modal} onDismiss={() => setModal(undefined)} />}
      {intent?.missing && <MissingProposalNotice key={location.key} />}
    </Navigation.Provider>
  )
}

type Start =
  | { kind: 'login'; props: ComponentProps<typeof Login> }
  | { kind: 'error'; message: string }
  | { kind: 'app'; api: Services }

function start(container: HTMLElement, state: Start) {
  createRoot(container).render(
    <HashRouter useTransitions={false}>
      {state.kind === 'login' ? (
        <Login {...state.props} />
      ) : state.kind === 'error' ? (
        <StartupError message={state.message} />
      ) : (
        <AppShell api={state.api} container={container} />
      )}
    </HashRouter>,
  )
}

export const startApp = (root: HTMLElement, api: Services) => start(root, { kind: 'app', api })
export const mountLogin = (root: HTMLElement, props: ComponentProps<typeof Login>) =>
  start(root, { kind: 'login', props })
export const showStartupError = (root: HTMLElement, message: string) =>
  start(root, { kind: 'error', message })
