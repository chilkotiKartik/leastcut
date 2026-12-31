import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { rest, type User } from './api'
import { go, Link } from './router'

interface Props { user: User | null; onUser: (u: User) => void }
interface Entered { user: User; recovery?: string }

const next = () => {
  const to = new URLSearchParams(location.search).get('next') ?? ''
  return /^\/app(\/[\w-]*)*$/.test(to) ? to : '/app'       // only ever our own pages
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false)
  const secret = input.type === 'password'
  return <div className="field"><label>{label}<input {...input} type={secret && show ? 'text' : input.type} aria-describedby={hint ? `${input.name}-hint` : undefined} /></label>
    {secret && <button type="button" className="plain" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>}
    {hint && <small id={`${input.name}-hint`}>{hint}</small>}</div>
}

export function RecoveryCode({ code, onDone, done = 'I have saved it' }: { code: string; onDone: () => void; done?: string }) {
  const [copied, setCopied] = useState(false)
  return <div className="recovery"><h2>Save your recovery code</h2>
    <p>This is the only way back in if you forget your password. We cannot show it again or email it to you.</p>
    <code>{code}</code>
    <div className="pair"><button type="button" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy code'}</button>
      <button type="button" className="primary" onClick={onDone}>{done}</button></div></div>
}

function Frame({ title, lead, submit, path, body, children, footer, onUser }: { title: string; lead?: string; submit: string; path: string; body: (f: FormData) => unknown; children: ReactNode; footer: ReactNode; onUser: Props['onUser'] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [entered, setEntered] = useState<Entered | null>(null)
  const problem = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (error) problem.current?.focus() }, [error])
  const finish = (e: Entered) => { const to = next(); onUser(e.user); go(to, true) }
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = body(new FormData(e.currentTarget))
    setBusy(true); setError('')
    try {
      const r = await rest<Entered>(path, 'POST', data)
      if (r.recovery) setEntered(r); else finish(r)
    } catch (x) { setError((x as Error).message) } finally { setBusy(false) }
  }
  if (entered) return <main className="gate"><div className="card"><RecoveryCode code={entered.recovery!} onDone={() => finish(entered)} /></div></main>
  return <main className="gate"><div className="card"><h1>{title}</h1>{lead && <p>{lead}</p>}
    <form onSubmit={send}>{error && <p className="error" role="alert" tabIndex={-1} ref={problem}>{error}</p>}{children}
      <button className="primary" disabled={busy}>{busy ? 'One moment' : submit}</button></form>
    <div className="foot">{footer}</div></div></main>
}

const text = (f: FormData, k: string) => String(f.get(k) ?? '')
/** Already signed in: nothing to do here. */
const useSkip = (user: User | null) => useEffect(() => { if (user) go(next(), true) }, [])

export function Login({ user, onUser }: Props) {
  useSkip(user)
  return <Frame title="Sign in" submit="Sign in" path="/auth/login" onUser={onUser} body={f => ({ email: text(f, 'email'), password: text(f, 'password') })}
    footer={<><p><Link to="/recover">Forgot your password?</Link></p><p>New here? <Link to="/signup">Create an account</Link> or <Link to="/demo">try it as a guest</Link></p></>}>
    <Field label="Email" name="email" type="email" autoComplete="email" required />
    <Field label="Password" name="password" type="password" autoComplete="current-password" required />
  </Frame>
}

export function Signup({ user, onUser }: Props) {
  useSkip(user)
  const invited = new URLSearchParams(location.search).get('invite') ?? ''
  const [join, setJoin] = useState(!!invited)
  return <Frame title="Create an account" lead={join ? 'You will join as a viewer. An admin can give you more access.' : 'You will be the admin of a new workspace.'} submit="Create account" path="/auth/signup" onUser={onUser}
    body={f => ({ email: text(f, 'email'), password: text(f, 'password'), name: text(f, 'name'), workspace: join ? '' : text(f, 'workspace'), invite: join ? text(f, 'invite') : '' })}
    footer={<p>Already have an account? <Link to="/login">Sign in</Link></p>}>
    <fieldset className="switch"><legend>What would you like to do?</legend>
      <label><input type="radio" name="kind" checked={!join} onChange={() => setJoin(false)} />Start a workspace</label>
      <label><input type="radio" name="kind" checked={join} onChange={() => setJoin(true)} />Join my team</label></fieldset>
    {join ? <Field key="invite" label="Invite code" name="invite" defaultValue={invited} autoComplete="off" autoCapitalize="characters" maxLength={20} required hint="Your admin can find it on the Team page." />
      : <Field key="workspace" label="Workspace name" name="workspace" autoComplete="organization" maxLength={60} required hint="For example, your hospital or your team." />}
    <Field label="Your name" name="name" autoComplete="name" maxLength={60} required hint="Shown beside every plan you approve." />
    <Field label="Email" name="email" type="email" autoComplete="email" required />
    <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={200} required hint="At least 10 characters. Use one you do not use anywhere else." />
  </Frame>
}

export function Recover({ user, onUser }: Props) {
  useSkip(user)
  return <Frame title="Reset your password" lead="Use the recovery code you saved when you created your account." submit="Set new password" path="/auth/recover" onUser={onUser}
    body={f => ({ email: text(f, 'email'), code: text(f, 'code'), password: text(f, 'password') })}
    footer={<><p>No code? Ask a workspace admin to remove you, then join again with an invite.</p><p><Link to="/login">Back to sign in</Link></p></>}>
    <Field label="Email" name="email" type="email" autoComplete="email" required />
    <Field label="Recovery code" name="code" autoComplete="off" autoCapitalize="characters" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" required />
    <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={200} required hint="At least 10 characters." />
  </Frame>
}
