import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { guestClient, rest, SIGNED_OUT, teamClient, type User } from './api'
import { Login, Recover, Signup } from './Auth'
import Console from './Console'
import Evidence from './Evidence'
import How from './How'
import Landing from './Landing'
import { go, Link, usePath } from './router'
import { Account, Activity, Dashboard, Incidents, Network, Team } from './Workspace'

const PUBLIC: [string, string][] = [['/how-it-works', 'How it works'], ['/evidence', 'Evidence'], ['/demo', 'Guest demo']]
const PRIVATE: [string, string][] = [['/app', 'Dashboard'], ['/app/respond', 'Respond'], ['/app/incidents', 'Incidents'], ['/app/network', 'Costs'], ['/app/team', 'Team'], ['/app/activity', 'Activity'], ['/how-it-works', 'How it works']]

function Shell({ user, path, wide, children }: { user: User | null; path: string; wide?: boolean; children: ReactNode }) {
  const [menu, setMenu] = useState(false)
  useEffect(() => setMenu(false), [path])
  const links = user ? PRIVATE : PUBLIC
  return <div className={`app ${wide ? 'view-respond' : 'view-page'}`}>
    <a className="skip" href="#main">Skip to content</a>
    <header className="top">
      <Link to={user ? '/app' : '/'} className="mark">LeastCut</Link>
      <button className="menu" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu(!menu)}>{menu ? 'Close' : 'Menu'}</button>
      <nav id="nav" aria-label="Pages" className={menu ? 'open' : ''}>
        {links.map(([to, name]) => <Link key={to} to={to} aria-current={path === to ? 'page' : undefined}>{name}</Link>)}
        <span className="gap" />
        {user ? <Link to="/app/account" aria-current={path === '/app/account' ? 'page' : undefined}>{user.name}</Link>
          : <><Link to="/login" aria-current={path === '/login' ? 'page' : undefined}>Sign in</Link><Link to="/signup" className="cta">Create account</Link></>}
      </nav>
    </header>
    <div id="main" className="body" tabIndex={-1}>{children}</div>
  </div>
}

const TITLES: Record<string, string> = { '/': 'LeastCut', '/how-it-works': 'How it works', '/evidence': 'Evidence', '/demo': 'Guest demo', '/login': 'Sign in', '/signup': 'Create account', '/recover': 'Reset password', '/app': 'Dashboard', '/app/respond': 'Respond', '/app/incidents': 'Incidents', '/app/network': 'Costs', '/app/team': 'Team', '/app/activity': 'Activity', '/app/account': 'Account' }

export default function App() {
  const path = usePath().replace(/(.)\/$/, '$1')
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [down, setDown] = useState('')
  const guest = useMemo(guestClient, [])
  const team = useMemo(teamClient, [user?.id])

  const refresh = useCallback(() => { setDown(''); return rest<{ user: User | null }>('/auth/me').then(r => setUser(r.user), e => { setUser(null); setDown(e.message) }) }, [])
  useEffect(() => {
    refresh()
    const out = () => setUser(null)
    addEventListener(SIGNED_OUT, out)
    return () => removeEventListener(SIGNED_OUT, out)
  }, [refresh])
  useEffect(() => { document.title = path === '/' || !TITLES[path] ? 'LeastCut' : `${TITLES[path]} | LeastCut` }, [path])

  const incident = /^\/app\/incidents\/([0-9a-f-]{36})$/.exec(path)?.[1] ?? null
  const isPrivate = path === '/app' || path.startsWith('/app/')
  const authPage = path === '/login' || path === '/signup' || path === '/recover'
  const moved = useCallback((id: string | null) => go(id ? `/app/incidents/${id}` : '/app/respond', true), [])
  useEffect(() => {
    if (user === null && isPrivate && !down) go(`/login?next=${encodeURIComponent(path)}`, true)
  }, [user, isPrivate, path, down])

  if (path === '/demo') return <Shell user={user ?? null} path={path} wide><Console client={guest} open={null} /></Shell>
  if (path === '/evidence') return <Shell user={user ?? null} path={path}><Evidence /></Shell>
  if (path === '/how-it-works') return <Shell user={user ?? null} path={path}><How /></Shell>
  if (path === '/') return <Shell user={user ?? null} path={path}><Landing signedIn={!!user} /></Shell>
  if (user === undefined || (isPrivate && !user)) return <div className="boot">{down
    ? <><p role="alert">{down}</p><button className="primary" onClick={refresh}>Try again</button><Link to="/demo">Open the guest demo</Link></>
    : <p role="status">Opening your workspace</p>}</div>
  if (authPage) {
    const Page = path === '/login' ? Login : path === '/signup' ? Signup : Recover
    return <Shell user={null} path={path}><Page user={user} onUser={setUser} /></Shell>
  }
  if (user && (path === '/app/respond' || incident)) return <Shell user={user} path={path} wide>
    <Console key={user.id} client={team} open={incident} approver={user.name} readOnly={user.role === 'viewer'} onMoved={moved} /></Shell>
  const page = user && ({
    '/app': <Dashboard user={user} />, '/app/incidents': <Incidents user={user} />, '/app/network': <Network user={user} onUser={setUser} />,
    '/app/team': <Team user={user} onChange={refresh} />, '/app/activity': <Activity />, '/app/account': <Account user={user} onUser={setUser} />,
  } as Record<string, ReactNode>)[path]
  return <Shell user={user} path={path}>{page ?? <main className="page"><h1>This page does not exist</h1><p>The address may be mistyped, or the incident may have been deleted.</p><Link to={user ? '/app' : '/'} className="button">Go to the start</Link></main>}</Shell>
}
