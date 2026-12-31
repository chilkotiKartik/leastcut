import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Client } from './api'
import { Compare, type Outcome } from './Compare'
import { pct, SHORT, STATE_WORD } from './labels'
import { MachineList } from './MachineList'
import type { NodeState, OptionId, State, Step } from './types'

const Scene = lazy(() => import('./Scene'))
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

class SceneGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() { return this.state.broken ? <p className="no3d">This browser cannot draw the 3D view. Everything still works from the lists.</p> : this.props.children }
}

function stepText(s: Step): string {
  const a = SHORT[s.source], b = SHORT[s.target].toLowerCase()
  if (s.result === 'blocked') return `${a} tries to reach ${b}. Blocked.`
  if (s.result === 'decoy') return `${a} opens a decoy. No real user would do that.`
  if (s.result === 'reached') return `${a} gets into ${b}.`
  return `${a} contacts ${b}.`
}

function Countdown({ from }: { from: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.floor((new Date(from).getTime() + 6 * 3600e3 - now) / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  return <b className="num">{Math.floor(s / 3600)}:{two(Math.floor(s / 60) % 60)}:{two(s % 60)}</b>
}

interface Props {
  client: Client
  open: string | null                 // the saved incident to show, if any
  approver?: string                   // signed-in teams approve under their own name
  readOnly?: boolean
  onMoved?: (id: string | null) => void
}

/** The response screen. Guests and teams use the same one with a different client. */
export default function Console({ client, open, approver, readOnly = false, onMoved }: Props) {
  const [state, setState] = useState<State | null>(null)
  const [choice, setChoice] = useState<OptionId>('leastcut')
  const [story, setStory] = useState('lateral')
  const [by, setBy] = useState('On-call IT')
  const [picked, setPicked] = useState<string | null>(null)
  const [step, setStep] = useState<Step | null>(null)
  const [overlay, setOverlay] = useState<Record<string, NodeState>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [caption, setCaption] = useState('')
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null)
  const lock = useRef(false)
  const tour = useRef(0)

  const latest = useRef<State | null>(null)
  latest.current = state

  const load = useCallback(() => {
    setError('')
    client.state().then(setState, e => setError(e.message))
  }, [client])
  useEffect(() => {
    if (latest.current && client.id === open) return      // we just started this one ourselves
    client.id = open
    setState(null); setPicked(null); setOutcomes(null); setChoice('leastcut')
    load()
  }, [client, open, load])
  // Teammates may be working on the same incident, so look for changes while the page is visible.
  useEffect(() => {
    if (!approver || !open) return
    const t = setInterval(async () => {
      if (document.hidden || lock.current) return
      const s = await client.state().catch(() => null)
      if (s && !lock.current && client.id === open && s.incident?.revision !== latest.current?.incident?.revision) { setState(s); setOutcomes(null) }
    }, 5000)
    return () => clearInterval(t)
  }, [client, open, approver])

  const act = useCallback(async (run: (a: Client) => Promise<State>, play = false): Promise<State | null> => {
    if (readOnly || lock.current) return null
    lock.current = true; setBusy(true); setError(''); setOutcomes(null)
    try {
      const next = await run(client)
      onMoved?.(client.id)
      if (play) {
        // On a phone the buttons sit below the picture, so bring the picture back into view.
        if (matchMedia('(max-width: 940px)').matches) window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' })
        const seen: Record<string, NodeState> = {}
        const first = next.steps[0]
        if (first?.result === 'contact') { seen[first.source] = 'infected'; setOverlay({ ...seen }) }
        for (const s of next.steps) {
          setStep(s)
          await wait(calm ? 700 : 1150)
          if (s.result === 'decoy') seen[s.source] = 'infected'
          if (s.result === 'reached') seen[s.target] = next.breached.includes(s.target) ? 'infected' : 'suspected'
          setOverlay({ ...seen })
        }
      }
      setState(next)
      return next
    } catch (e) {
      if (approver && (e as { status?: number }).status === 409) await client.state().then(setState, () => {})
      setError((e as Error).message)
      return null
    } finally { setStep(null); setOverlay({}); setBusy(false); lock.current = false }
  }, [client, readOnly, approver, onMoved])

  useEffect(() => () => { tour.current++ }, [])     // leaving the page stops the guided demo
  const stopTour = () => { tour.current++; setCaption('') }
  async function startTour() {
    const id = ++tour.current
    const live = () => tour.current === id
    const say = async (text: string, seconds: number) => { setCaption(text); await wait(seconds * 1000); return live() }
    setPicked(null); setChoice('leastcut')
    if (!await act(a => a.reset()) || !live()) return   // back to the standard costs
    if (!await say('A hospital network. The attacker wants the patient database at the back.', 5)) return
    setCaption('Reception clicks a bad link, and the attack begins to spread.')
    const hit = await act(a => a.simulate('lateral'), true)
    if (!hit || !live()) return
    if (!await say('The detector caught Reception. Billing and Files were in contact, so they are suspects.', 6)) return
    setChoice('isolate_known')
    if (!await say('Isolating only Reception looks safe. If Billing is infected too, there is still a 41% risk.', 8)) return
    setChoice('leastcut')
    if (!await say('LeastCut covers the suspects as well. Four cuts, slightly less disruption, and doctors keep patient records.', 8)) return
    setCaption('A person approves. Four links are cut.')
    if (!await act(a => a.approve('leastcut', hit.version, 'On-call IT')) || !live()) return
    if (!await say('Billing was infected all along. The detector missed it. Watch what happens next.', 5)) return
    setCaption('The attacker makes its next moves.')
    if (!await act(a => a.advance(), true) || !live()) return
    if (!await say('The decoy exposed Billing, and the patient database was never reached.', 7)) return
    stopTour()
  }

  const option = state?.options.find(o => o.option === choice)
  const planned = useMemo(() => new Set(state?.phase === 'detected' && !busy ? option?.cuts ?? [] : []), [state?.phase, option, busy])

  if (!state) return <div className="boot">{error ? <><p role="alert">{error}</p><button className="primary" onClick={load}>Try again</button></> : <p role="status">Loading the network</p>}</div>

  const suspects = state.nodes.filter(n => n.state === 'suspected')
  const machine = state.nodes.find(n => n.id === picked)
  const maxCost = Math.max(1, ...state.options.map(o => o.cost))
  const name = (id: string) => SHORT[id]
  const applied = state.applied
  const shown = applied ? state.options.find(o => o.option === applied.option) : option
  const losing = applied ? applied.cuts.map(c => state.links.find(l => l.id === c)!).sort((a, b) => b.cost - a.cost).map(l => l.service) : shown?.lost ?? []

  const headline = busy && step ? stepText(step)
    : state.breached.length ? `The attacker reached the ${name(state.breached[0]).toLowerCase()}.`
    : state.phase === 'idle' ? 'The hospital network is healthy.'
    : state.phase === 'contained' && state.continued ? 'Critical systems were not reached.'
    : state.phase === 'contained' ? `${applied!.cuts.length || 'No'} links cut. ${shown?.risk === 0 ? 'No known route to critical data.' : 'Critical data can still be reached.'}`
    : state.continued ? 'Links are restored. Choose what to cut now.'
    : `${state.alerts.map(a => name(a.node)).join(' and ')} is infected${suspects.length ? `. ${suspects.map(s => name(s.id)).join(' and ')} may be too` : ''}.`

  async function compareAll() {
    setBusy(true); setError('')
    try { setOutcomes(await client.compare()) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  async function report() {
    try {
      const text = await client.report()
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
      const a = document.createElement('a'); a.href = url; a.download = 'incident-draft.md'; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) { setError((e as Error).message) }
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(text); setTimeout(() => setCopied(''), 1600) } catch { setError('Copying is blocked here. Select the text instead.') }
  }

  const off = busy || !!caption || readOnly
  return <>
    <main className="respond">
      <div className="stage">
        <SceneGuard><Suspense fallback={<p className="no3d" role="status">Drawing the network</p>}>
          <Scene nodes={state.nodes} links={state.links} states={overlay} planned={planned} step={step} picked={picked} onPick={setPicked} paused={false} />
        </Suspense></SceneGuard>
        <h1 aria-live="polite" className={state.breached.length && !busy ? 'bad' : ''}>{headline}</h1>
        <span className="simulated">Simulated network{state.incident && `, incident ${state.incident.number}`}</span>
      </div>

      <section className="desk" aria-label="Response">
        {caption && <div className="caption"><p aria-live="polite">{caption}</p><button onClick={stopTour}>Stop demo</button></div>}
        {error && <p className="error" role="alert">{error}</p>}
        {readOnly && <p className="note">You are a viewer, so you can watch but not act. A workspace admin can change your role.</p>}
        {state.phase === 'idle' && <div className="start">
          <fieldset disabled={off}><legend>Choose an attack to rehearse</legend>
            {state.scenarios.map(s => <label key={s.id}><input type="radio" name="story" checked={story === s.id} onChange={() => setStory(s.id)} />{s.title}</label>)}
          </fieldset>
          <div className="pair">{!approver && <button disabled={off} onClick={startTour}>Play guided demo</button>}
          <button className="primary" disabled={off} onClick={() => { setPicked(null); setChoice('leastcut'); act(a => a.simulate(story), true) }}>{busy ? 'Attack running' : 'Run attack'}</button></div>
        </div>}

        {state.phase === 'detected' && <>
          <div className="scroll"><table className="options" role="radiogroup" aria-label="Containment options">
            <thead><tr><th scope="col">What to do</th><th scope="col">Disruption</th><th scope="col">Risk to critical data</th>{suspects.map(s => <th scope="col" key={s.id}>If {name(s.id)} is infected too</th>)}</tr></thead>
            <tbody>{state.options.map(o => <tr key={o.option} className={choice === o.option ? 'on' : ''} onClick={() => !busy && !caption && setChoice(o.option)}>
              <th scope="row"><label><input type="radio" name="option" disabled={busy || !!caption} checked={choice === o.option} onChange={() => setChoice(o.option)} />{o.title}</label></th>
              <td data-label="Disruption"><div className="cost"><i style={{ width: `${(o.cost / maxCost) * 100}%` }} /><span className="num">{o.cost}</span></div></td>
              <td data-label="Risk to critical data"><Risk v={o.risk} /></td>
              {suspects.map(s => <td key={s.id} data-label={`If ${name(s.id)} is infected too`}><Risk v={o.risk_if[s.id]} /></td>)}
            </tr>)}</tbody></table></div>
          {approver ? <p className="by">Approving as {approver}</p> : <label className="by">Approved by<input value={by} maxLength={60} autoComplete="name" onChange={e => setBy(e.target.value)} /></label>}
          <div className="go">
            {!state.continued && <button disabled={off} onClick={() => act(a => a.advance(), true)}>Do nothing and watch</button>}
            <button className="primary" disabled={off || !by.trim()} onClick={() => act(a => a.approve(choice, state.version, by.trim()))}>Approve {option?.title}</button>
          </div>
        </>}

        {outcomes && <Compare rows={outcomes} onClose={() => setOutcomes(null)} />}
        {state.phase === 'contained' && <p className="after">{state.continued
            ? state.breached.length ? 'The attack came through a machine that was not on the infected list. Reset and try LeastCut.' : state.alerts.some(a => a.source === 'decoy') ? 'The decoy exposed a machine the detector had missed. The cut had already allowed for it.' : 'Every route the attacker tried to critical data was blocked.'
            : 'See whether it holds. The attacker will now make its next moves.'}</p>}
        {state.phase === 'contained' && <div className="go">
          {state.continued && !outcomes && <button disabled={busy || !!caption} onClick={compareAll}>Compare all four</button>}
          <button disabled={off} onClick={() => { setChoice('leastcut'); act(a => a.undo(by.trim() || 'On-call IT')) }}>Undo {applied!.title}</button>
          {state.continued ? <button className="primary" disabled={off} onClick={() => act(a => a.reset())}>{approver ? 'New rehearsal' : 'Start over'}</button>
            : <button className="primary" disabled={off} onClick={() => act(a => a.advance(), true)}>{busy ? 'Attack continuing' : 'Let the attack continue'}</button>}
        </div>}
      </section>

      <aside aria-label="Details">
        {machine && <section className="machine" aria-label={machine.name}>
          <div className="row"><h2>{machine.name}</h2><button className="plain" onClick={() => setPicked(null)}>Close</button></div>
          <dl><dt>State</dt><dd>{STATE_WORD[machine.state]}</dd><dt>Address</dt><dd className="mono">{machine.ip}</dd>
            {!machine.decoy && state.phase !== 'idle' && <><dt>Chance infected</dt><dd>{machine.state === 'infected' ? 'Confirmed' : pct(machine.suspicion)}</dd><dt>Chance it is reached later</dt><dd>{pct(machine.reach)}</dd></>}</dl>
          <h3>Can connect to</h3>
          <ul className="links">{state.links.filter(l => l.source === machine.id).map(l => <li key={l.id}><span>{name(l.target)}{!l.active && ' (cut)'}</span>
            {state.nodes.find(n => n.id === l.target)!.decoy ? <small>decoy, no cost</small> :
              <label>Cost to cut<input type="number" min={0} max={100} key={l.cost} defaultValue={l.cost} disabled={off || !!applied} aria-label={`Cost to cut the link to ${name(l.target)}`}
                onBlur={e => { const v = Number(e.target.value); if (e.target.value !== '' && v !== l.cost) act(a => a.setCost(l.id, v)) }} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></label>}</li>)}
            {!state.links.some(l => l.source === machine.id) && <li>Nothing</li>}</ul>
        </section>}
        <div className="rest">
          {state.phase === 'idle' && <section><h2>How it works</h2><p>During an attack you must block the attacker without stopping the hospital. LeastCut compares four responses and finds the cheapest set of links to cut.</p><p>It assumes the closest contacts of an infected machine may be infected too, because detectors miss quiet attacks. Decoys help catch those.</p><p>Run an attack to begin, or choose a machine to inspect it and change what each link is worth.</p></section>}
          {state.phase !== 'idle' && <section><h2>What happened</h2><ul className="alerts">{state.alerts.map((a, i) => <li key={i} className={a.source}>
            <b>{name(a.node)}: {a.kind.toLowerCase()}</b>{a.reasons.map(r => <span key={r}>{r}</span>)}</li>)}
            {suspects.map(s => <li key={s.id} className="suspect"><b>{name(s.id)}: suspected</b><span>{pct(s.suspicion)} chance, from contact with an infected machine</span></li>)}</ul></section>}
          {state.phase !== 'idle' && losing.length > 0 && <section><h2>{applied ? 'Stopped for now' : 'What this option stops'}</h2><ul className="lost">{losing.map(l => <li key={l}>{l}</li>)}</ul></section>}
          {applied && applied.rules.length > 0 && <section><h2>Firewall rules</h2><p>Shown for your network team. LeastCut does not run them.</p>
            <ul className="rules">{applied.rules.map(r => <li key={r.link}><div className="row"><span>On {r.run_on}</span><button className="plain" onClick={() => copy(r.apply)}>{copied === r.apply ? 'Copied' : 'Copy'}</button></div><code>{r.apply}</code></li>)}</ul></section>}
          {state.detected_at && <section><h2>Report to CERT-In</h2><p>Due in <Countdown from={state.detected_at} />. The draft needs a person’s review before it is sent.</p><button onClick={report}>Download draft</button></section>}
          {state.log.length > 0 && <section><h2>Record</h2><ol className="log">{state.log.map((l, i) => <li key={i}><span>{l.text}</span><small>{l.by}</small></li>)}</ol></section>}
          <MachineList nodes={state.nodes} onPick={setPicked} />
        </div>
      </aside>
    </main>
  </>
}

function Risk({ v }: { v: number }) {
  return <span className={`risk ${v === 0 ? 'none' : v >= 0.3 ? 'high' : ''}`}><span className="num">{pct(v)}</span></span>
}
