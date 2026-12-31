import { useEffect, useRef, useState } from 'react'
import { rest } from './api'
import { pct, SHORT } from './labels'
import { Link } from './router'
import type { Option } from './types'

interface Lab { scores: Record<string, number>; suspected: string[]; options: Option[]; reach: Record<string, number> }
const CHOICES = ['ws-reception', 'ws-billing', 'ws-doctor', 'ws-it', 'file-server', 'app-ehr', 'auth-server']
const SECTIONS = [['steps', 'The six steps'], ['planner', 'Try the planner'], ['maths', 'The maths'], ['rules', 'Firewall rules'], ['parts', 'How it is built'], ['safety', 'Accounts and safety'], ['limits', 'Limits']]

function Planner() {
  const [picked, setPicked] = useState<string[]>(['ws-reception'])
  const [lab, setLab] = useState<Lab | null>(null)
  const [error, setError] = useState('')
  const turn = useRef(0)
  useEffect(() => {
    const mine = ++turn.current
    setError('')
    rest<Lab>('/lab', 'POST', { infected: picked }, true).then(r => { if (mine === turn.current) setLab(r) }, e => { if (mine === turn.current) setError(e.message) })
  }, [picked])
  const least = lab?.options.find(o => o.option === 'leastcut')
  const toggle = (id: string) => setPicked(p => p.includes(id) ? (p.length > 1 ? p.filter(x => x !== id) : p) : p.length < 4 ? [...p, id] : p)
  return <div className="planner"><fieldset><legend>Which machines are infected? Choose up to four.</legend>
    {CHOICES.map(id => <label key={id} className="tick"><input type="checkbox" checked={picked.includes(id)} disabled={(picked.length === 1 && picked[0] === id) || (picked.length === 4 && !picked.includes(id))} onChange={() => toggle(id)} />{SHORT[id]}</label>)}</fieldset>
    {error && <p className="error" role="alert">{error}</p>}
    {lab && least && <div aria-live="polite">
      <p><b>Suspected:</b> {lab.suspected.length ? lab.suspected.map(s => `${SHORT[s]} (${pct(lab.scores[s])})`).join(', ') : 'nobody. No contact reaches the 40% line.'}</p>
      <p><b>LeastCut would cut {least.cuts.length} {least.cuts.length === 1 ? 'link' : 'links'}:</b></p>
      <ul className="cuts">{least.cuts.map(c => <li key={c}>{c.split('>').map(x => SHORT[x]).join(' to ')}</li>)}</ul>
      <table className="versus"><thead><tr><th scope="col">Response</th><th scope="col">Disruption</th><th scope="col">Risk now</th><th scope="col">Worst case</th></tr></thead>
        <tbody>{lab.options.map(o => { const worst = Math.max(o.risk, ...Object.values(o.risk_if)); return <tr key={o.option} className={o.option === 'leastcut' ? 'ours' : ''}><th scope="row">{o.title}</th><td>{o.cost}</td><td className={o.risk >= .3 ? 'bad' : ''}>{pct(o.risk)}</td><td className={worst >= .3 ? 'bad' : ''}>{pct(worst)}</td></tr> })}</tbody></table>
      <small>Worst case: one of the suspected machines turns out to be infected.</small></div>}</div>
}

export default function How() {
  return <main className="how"><nav aria-label="On this page"><ul>{SECTIONS.map(([id, name]) => <li key={id}><a href={`#${id}`}>{name}</a></li>)}</ul></nav><article>
    <h1>How LeastCut works</h1>
    <p className="lead">When an attacker gets in, you have to block them without stopping the hospital. LeastCut treats that as a problem with a best answer, and shows its working.</p>

    <section id="steps"><h2>The six steps</h2><ol className="steps">
      <li><b>Detect.</b> Each computer is compared with its own normal minute: failed logins, machines contacted, ports tried and data sent. An alert always gives two reasons, such as “16 failed logins in a minute, normally 0.2”.</li>
      <li><b>Suspect.</b> Machines the infected one has contacted get a score. At 40% or more, LeastCut treats them as if they were infected.</li>
      <li><b>Forecast.</b> It works out how likely the attacker is to reach each machine if nobody acts.</li>
      <li><b>Compare.</b> Four responses appear side by side, each with its disruption and its risk, including the risk if a suspect really is infected.</li>
      <li><b>Approve.</b> A named person decides. Links are cut in the simulation, and every firewall rule comes with an exact undo.</li>
      <li><b>Confirm.</b> Decoys are fake machines nobody should touch. If one is opened, whoever opened it is infected, even if the detector missed them.</li></ol></section>

    <section id="planner"><h2>Try the planner</h2><p>This is the real engine, running on the demo hospital. Change who is infected and watch the plan change.</p><Planner /></section>

    <section id="maths"><h2>The maths</h2>
      <h3>Suspicion</h3><p>Every link has a chance that an attacker spreads across it. If several infected machines contacted the same one, the chances combine:</p>
      <pre>suspicion = 1 − (1 − chance₁) × (1 − chance₂) × …</pre><p>Files was contacted by Reception and Billing, at 50% each. Its score is 1 − 0.5 × 0.5 = 75%.</p>
      <h3>Risk</h3><p>Imagine each link either carries the attack or does not. On a small network LeastCut goes through every combination and adds up the ones where critical data is reached. On a larger one it plays out 4,000 random cases.</p>
      <h3>The cheapest cut</h3><p>Think of the network as pipes, where a pipe’s width is how much it hurts to cut it. The narrowest set of pipes that separates every infected or suspected machine from critical data is the <i>minimum cut</i>. It is a well-known problem with an exact answer, so the plan is provably the cheapest for the costs you set.</p></section>

    <section id="rules"><h2>Firewall rules</h2><p>Where a rule goes matters as much as what it says. We tested these on small virtual Linux networks.</p>
      <table className="versus plain-table"><thead><tr><th scope="col">Traffic</th><th scope="col">Where the rule must go</th></tr></thead><tbody><tr><th scope="row">Between zones</th><td>On the gateway, in the FORWARD list, at the top</td></tr><tr><th scope="row">Inside one zone</th><td>On the target machine, because the gateway never sees it</td></tr></tbody></table>
      <p>LeastCut writes the rules for your network team. It never runs them.</p></section>

    <section id="parts"><h2>How it is built</h2><ol className="parts">
      <li><b>Your browser</b><span>React and three.js draw the pages and the 3D network.</span></li>
      <li><b>The engine</b><span>Python, FastAPI and NetworkX detect, forecast and plan. It keeps nothing in memory, so a restart loses nothing.</span></li>
      <li><b>The database</b><span>Postgres stores accounts, teams, costs, incidents and the activity record.</span></li></ol>
      <p>An incident is saved as a list of actions: attack started, plan approved, plan undone. To show it, the engine replays the list. That is why any incident can be reopened exactly as it was, and why two people cannot overwrite each other.</p></section>

    <section id="safety"><h2>Accounts and safety</h2><ul className="bullets">
      <li>Passwords and recovery codes are stored only in scrambled form (bcrypt). Nobody can read them, including us.</li>
      <li>Your sign-in is kept in a cookie that page scripts cannot read. It lasts 14 days.</li>
      <li>After eight wrong passwords, an account is locked for 15 minutes.</li>
      <li>The database checks your role on every request. Each workspace sees only its own incidents.</li>
      <li>Guests need no account, and nothing they do is linked to a person.</li></ul></section>

    <section id="limits"><h2>Limits</h2><ul className="bullets">
      <li>The hospital, attacks, costs and spread chances are simulated. Real results would differ.</li>
      <li>The plan protects critical data only from machines on the infected and suspected list. One outside it could still get through.</li>
      <li>Ordinary computers can still infect each other after a cut, so clean them up straight away.</li>
      <li>The detector uses statistics, not a trained model, and usually misses very quiet attacks. <Link to="/evidence">See the measured rates</Link></li></ul></section>
    <div className="pair"><Link to="/demo" className="button primary">Try the guest demo</Link><Link to="/evidence" className="button">See the evidence</Link></div>
  </article></main>
}
