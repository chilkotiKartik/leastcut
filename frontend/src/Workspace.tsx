import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { rest, type Row, type User } from './api'
import { Field, RecoveryCode } from './Auth'
import { SHORT } from './labels'
import { go, Link } from './router'
import type { Link as Wire, Machine } from './types'

const OUTCOME = { open: 'Waiting for a decision', contained: 'Plan in place', held: 'Critical data safe', breached: 'Critical data reached' }
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function useLoad<T>(path: string): [T | null, string, () => void, (v: T) => void] {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const load = () => { setError(''); rest<T>(path).then(setData, e => setError(e.message)) }
  useEffect(load, [path])
  return [data, error, load, setData]
}
function Wait({ error, retry }: { error: string; retry: () => void }) {
  return error ? <div className="error" role="alert"><p>{error}</p><button onClick={retry}>Try again</button></div> : <p role="status">Loading</p>
}
/** Runs one change at a time and shows how it went. */
function useSave() {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null)
  const save = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true); setNote(null)
    try { await work(); if (done) setNote({ bad: false, text: done }); return true } catch (e) { setNote({ bad: true, text: (e as Error).message }); return false } finally { setBusy(false) }
  }
  return { busy, save, note: note && <p className={note.bad ? 'error' : 'done'} role={note.bad ? 'alert' : 'status'}>{note.text}</p> }
}
function Ask({ title, children, yes, onYes, onClose }: { title: string; children: ReactNode; yes: string; onYes: () => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { box.current?.showModal() }, [])
  return <dialog ref={box} onClose={onClose} aria-label={title}><h2>{title}</h2>{children}<div className="pair"><button autoFocus onClick={onClose}>Cancel</button><button className="danger" onClick={onYes}>{yes}</button></div></dialog>
}

function Rows({ rows, onDelete }: { rows: Row[]; onDelete?: (r: Row) => void }) {
  return <ul className="rows">{rows.map(r => <li key={r.id}>
    <Link to={`/app/incidents/${r.id}`}><b>{r.summary.title}</b><span className={`outcome ${r.summary.outcome}`}>{OUTCOME[r.summary.outcome]}</span>
      <small>Incident {r.number}, started by {r.started_by}, {when(r.created_at)}{r.summary.response && `. ${r.summary.response}, ${r.summary.cost} disruption`}</small></Link>
    {onDelete && <button className="plain" onClick={() => onDelete(r)} aria-label={`Delete incident ${r.number}`}>Delete</button>}</li>)}</ul>
}

export function Dashboard({ user }: { user: User }) {
  const [rows, error, retry] = useLoad<Row[]>('/incidents')
  const count = (o: string) => rows?.filter(r => r.summary.outcome === o).length ?? 0
  const can = user.role !== 'viewer'
  return <main className="page"><div className="head"><div><h1>{user.workspace.name}</h1><p>Signed in as {user.name}, {user.role}</p></div>
    {can && <Link to="/app/respond" className="button primary">Start a rehearsal</Link>}</div>
    {!rows ? <Wait error={error} retry={retry} /> : <>
      {rows.length > 0 && <dl className="tally"><div><dt>Rehearsals</dt><dd>{rows.length}</dd></div><div><dt>Critical data safe</dt><dd>{count('held')}</dd></div><div className={count('breached') ? 'bad' : ''}><dt>Critical data reached</dt><dd>{count('breached')}</dd></div><div><dt>Waiting for a decision</dt><dd>{count('open')}</dd></div></dl>}
      {rows.length === 0 && <section><h2>Get your workspace ready</h2><ol className="steps">
        <li><b>Run your first rehearsal.</b> Pick an attack, choose a response and see whether it holds. {can ? <Link to="/app/respond">Start now</Link> : 'Ask an admin to make you a responder.'}</li>
        <li><b>Set what each link is worth.</b> The recommendation depends on these costs. <Link to="/app/network">Review the costs</Link></li>
        <li><b>Bring your team.</b> Share the invite code and choose who can approve plans. <Link to="/app/team">Open the team page</Link></li></ol></section>}
      {rows.length > 0 && <section><div className="head"><h2>Latest incidents</h2><Link to="/app/incidents">See all</Link></div><Rows rows={rows.slice(0, 5)} /></section>}</>}
  </main>
}

export function Incidents({ user }: { user: User }) {
  const [rows, error, retry, setRows] = useLoad<Row[]>('/incidents')
  const [show, setShow] = useState('all')
  const [find, setFind] = useState('')
  const [going, setGoing] = useState<Row | null>(null)
  const { save, note } = useSave()
  const seen = rows?.filter(r => (show === 'all' || r.summary.outcome === show) && `${r.number} ${r.summary.title} ${r.started_by} ${r.summary.response ?? ''}`.toLowerCase().includes(find.trim().toLowerCase()))
  return <main className="page"><div className="head"><h1>Incidents</h1>{user.role !== 'viewer' && <Link to="/app/respond" className="button primary">Start a rehearsal</Link>}</div>{note}
    {!rows ? <Wait error={error} retry={retry} /> : rows.length === 0 ? <p>No rehearsals yet. Each one you run is saved here with its decisions and result.</p> : <>
      <div className="filters"><label>Search<input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Attack, person or number" /></label>
        <label>Result<select value={show} onChange={e => setShow(e.target.value)}><option value="all">All</option>{Object.entries(OUTCOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
      {seen!.length ? <Rows rows={seen!} onDelete={user.role === 'admin' ? setGoing : undefined} /> : <p>No incidents match. <button className="plain" onClick={() => { setFind(''); setShow('all') }}>Clear the filters</button></p>}</>}
    {going && <Ask title={`Delete incident ${going.number}?`} yes="Delete incident" onClose={() => setGoing(null)} onYes={() => { const r = going; setGoing(null); save(async () => { await rest(`/incidents/${r.id}`, 'DELETE'); setRows(rows!.filter(x => x.id !== r.id)) }, `Incident ${r.number} deleted.`) }}><p>Its decisions, report and result will be gone for everyone. This cannot be undone.</p></Ask>}
  </main>
}

export function Network({ user, onUser }: { user: User; onUser: (u: User) => void }) {
  const [net, error, retry] = useLoad<{ nodes: Machine[]; links: Wire[] }>('/network')
  const [costs, setCosts] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(user.workspace.costs).map(([k, v]) => [k, String(v)])))
  const { busy, save, note } = useSave()
  const admin = user.role === 'admin'
  const links = useMemo(() => net?.links.filter(l => l.service !== 'Decoy') ?? [], [net])
  const value = (l: Wire) => costs[l.id] ?? String(l.cost)
  const wrong = links.some(l => value(l).trim() === '' || !(Number(value(l)) >= 0 && Number(value(l)) <= 100))
  async function send(e: FormEvent) {
    e.preventDefault()
    const changed = Object.fromEntries(links.filter(l => Number(value(l)) !== l.cost).map(l => [l.id, Number(value(l))]))
    await save(async () => { await rest('/team', 'PATCH', { costs: changed }); onUser({ ...user, workspace: { ...user.workspace, costs: changed } }) }, 'Costs saved. New rehearsals will use them.')
  }
  return <main className="page"><h1>What is each link worth?</h1>
    <p className="lead">Score how much it would hurt to cut each link, from 0 (nobody would notice) to 100 (the hospital stops). LeastCut always looks for the lowest total that keeps attackers away from critical data.</p>
    {!net ? <Wait error={error} retry={retry} /> : <form onSubmit={send}>
      {!admin && <p className="note">Only admins can change costs.</p>}
      {net.nodes.filter(n => links.some(l => l.source === n.id)).map(n => <fieldset key={n.id} className="costs" disabled={!admin}><legend>{n.name}</legend>
        {links.filter(l => l.source === n.id).map(l => <label key={l.id}><span>{l.service}<small>to {SHORT[l.target]}, port {l.port}{Number(value(l)) !== l.cost && `, standard ${l.cost}`}</small></span>
          <input type="number" min={0} max={100} step="any" required value={value(l)} onChange={e => setCosts({ ...costs, [l.id]: e.target.value })} aria-label={`Cost to cut ${l.service}`} /></label>)}</fieldset>)}
      {admin && <div className="savebar">{note}<button type="button" disabled={busy} onClick={() => setCosts(Object.fromEntries(links.map(l => [l.id, String(l.cost)])))}>Use standard costs</button><button className="primary" disabled={busy || wrong}>{busy ? 'Saving' : 'Save costs'}</button></div>}
    </form>}
  </main>
}

interface TeamData { name: string; invite: string | null; members: { id: string; name: string; email: string; role: User['role']; since: string }[] }
const ROLE = { admin: 'Runs everything, including costs, people and deletions', responder: 'Starts rehearsals and approves plans', viewer: 'Watches incidents and reads reports' }

export function Team({ user, onChange }: { user: User; onChange: () => void }) {
  const [team, error, retry, setTeam] = useLoad<TeamData>('/team')
  const [leaving, setLeaving] = useState<TeamData['members'][0] | null>(null)
  const { busy, save, note } = useSave()
  const admin = user.role === 'admin'
  if (!team) return <main className="page"><h1>Team</h1><Wait error={error} retry={retry} /></main>
  const change = (work: () => Promise<unknown>, done: string) => save(async () => { await work(); setTeam(await rest<TeamData>('/team')); onChange() }, done).then(ok => { if (!ok) retry() })
  return <main className="page"><h1>Team</h1>{note}
    {admin && <section className="invite"><h2>Invite people</h2><p>Anyone with this code can join as a viewer. Then choose their role below.</p><code>{team.invite}</code>
      <div className="pair"><button onClick={() => save(() => navigator.clipboard.writeText(`${location.origin}/signup?invite=${team.invite}`), 'Invite link copied.')}>Copy invite link</button>
        <button disabled={busy} onClick={() => change(() => rest('/team', 'PATCH', { new_invite: true }), 'New code made. The old one no longer works.')}>Replace code</button></div></section>}
    <section><h2>{team.members.length === 1 ? 'One person' : `${team.members.length} people`}</h2><ul className="people">{team.members.map(m => <li key={m.id}><div><b>{m.name}{m.id === user.id && ' (you)'}</b><small>{m.email}</small></div>
      {admin ? <label><span className="sr">Role for {m.name}</span><select value={m.role} disabled={busy} onChange={e => change(() => rest(`/team/members/${m.id}`, 'PATCH', { role: e.target.value }), `${m.name} is now ${e.target.value === 'admin' ? 'an' : 'a'} ${e.target.value}.`)}>{Object.keys(ROLE).map(r => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select></label> : <span>{m.role}</span>}
      {admin && m.id !== user.id && <button className="plain" onClick={() => setLeaving(m)} aria-label={`Remove ${m.name}`}>Remove</button>}</li>)}</ul></section>
    <section><h2>What each role can do</h2><dl className="roles">{Object.entries(ROLE).map(([r, what]) => <div key={r}><dt>{r[0].toUpperCase() + r.slice(1)}</dt><dd>{what}</dd></div>)}</dl></section>
    {admin && <section><h2>Workspace name</h2><form className="line" onSubmit={e => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name')); change(() => rest('/team', 'PATCH', { name }), 'Name saved.') }}><Field label="Name" name="name" defaultValue={team.name} maxLength={60} required /><button disabled={busy}>Save name</button></form></section>}
    {leaving && <Ask title={`Remove ${leaving.name}?`} yes="Remove person" onClose={() => setLeaving(null)} onYes={() => { const m = leaving; setLeaving(null); change(() => rest(`/team/members/${m.id}`, 'DELETE'), `${m.name} removed.`) }}><p>They will be signed out and their account deleted. Incidents they worked on stay.</p></Ask>}
  </main>
}

export function Activity() {
  const [rows, error, retry] = useLoad<{ at: string; who: string; what: string }[]>('/audit')
  return <main className="page"><h1>Activity</h1><p className="lead">Who did what in this workspace. The latest 200 entries are shown, and nobody can edit them here.</p>
    {!rows ? <Wait error={error} retry={retry} /> : <ol className="activity">{rows.map((r, i) => <li key={i}><time dateTime={r.at}>{when(r.at)}</time><span><b>{r.who}</b> {r.what}</span></li>)}</ol>}</main>
}

export function Account({ user, onUser }: { user: User; onUser: (u: User | null) => void }) {
  const [code, setCode] = useState('')
  const [closing, setClosing] = useState('')
  const name = useSave(), pass = useSave(), rec = useSave(), end = useSave()
  const form = (work: (f: FormData, el: HTMLFormElement) => void) => (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); work(new FormData(e.currentTarget), e.currentTarget) }
  const leave = (everywhere: boolean) => end.save(async () => { await rest('/auth/logout', 'POST', { everywhere }); go('/', true); onUser(null) })
  return <main className="page narrow"><h1>Your account</h1><p>{user.email}, {user.role} in {user.workspace.name}</p>
    <section><h2>Name</h2>{name.note}<form className="line" onSubmit={form(f => name.save(async () => onUser(await rest<User>('/account', 'PATCH', { name: f.get('name') })), 'Name saved.'))}><Field label="Name" name="name" defaultValue={user.name} maxLength={60} autoComplete="name" required /><button disabled={name.busy}>Save name</button></form></section>
    <section><h2>Password</h2>{pass.note}<form onSubmit={form((f, el) => pass.save(async () => { await rest('/account', 'PATCH', { old: f.get('old'), new: f.get('new') }); el.reset() }, 'Password changed. Your other devices were signed out.'))}>
      <Field label="Current password" name="old" type="password" autoComplete="current-password" required /><Field label="New password" name="new" type="password" autoComplete="new-password" minLength={10} maxLength={200} required hint="At least 10 characters." /><button disabled={pass.busy}>Change password</button></form></section>
    <section>{code ? <RecoveryCode code={code} onDone={() => setCode('')} /> : <><h2>Recovery code</h2><p>Lost yours? A new code replaces the old one.</p>{rec.note}<form className="line" onSubmit={form(f => rec.save(async () => setCode((await rest<{ recovery: string }>('/account/recovery', 'POST', { password: f.get('confirm') })).recovery)))}><Field label="Your password" name="confirm" type="password" autoComplete="current-password" required /><button disabled={rec.busy}>Make new code</button></form></>}</section>
    <section><h2>Sign out</h2>{end.note}<div className="pair"><button disabled={end.busy} onClick={() => leave(false)}>Sign out</button><button disabled={end.busy} onClick={() => leave(true)}>Sign out on all devices</button></div></section>
    <section><h2>Delete account</h2><p>If you are the only person here, the whole workspace and its incidents go too.</p><form className="line" onSubmit={form(f => setClosing(String(f.get('final'))))}><Field label="Your password" name="final" type="password" autoComplete="current-password" required /><button className="danger">Delete account</button></form></section>
    {closing && <Ask title="Delete your account?" yes="Delete account" onClose={() => setClosing('')} onYes={() => { const password = closing; setClosing(''); end.save(async () => { await rest('/account/delete', 'POST', { password }); go('/', true); onUser(null) }) }}><p>This cannot be undone.</p></Ask>}
  </main>
}
