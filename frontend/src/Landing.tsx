import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { rest } from './api'
import { Link } from './router'
import type { Link as Wire, Machine, NodeState } from './types'

const Scene = lazy(() => import('./Scene'))
const CUT = new Set(['ws-reception>app-ehr', 'ws-billing>app-ehr', 'file-server>backup-server', 'file-server>patient-db'])
const STATES: Record<string, NodeState> = { 'ws-reception': 'infected', 'ws-billing': 'suspected', 'file-server': 'suspected', 'decoy-db': 'decoy', 'decoy-admin': 'decoy' }
const NONE = new Set<string>()

class Quiet extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() { return this.state.broken ? null : this.props.children }
}

export default function Landing({ signedIn }: { signedIn: boolean }) {
  const [net, setNet] = useState<{ nodes: Machine[]; links: Wire[] } | null>(null)
  useEffect(() => { rest<{ nodes: Machine[]; links: Wire[] }>('/network').then(setNet, () => {}) }, [])
  const nodes = useMemo(() => net?.nodes.map(n => ({ ...n, state: STATES[n.id] ?? 'healthy' as NodeState })) ?? [], [net])
  const links = useMemo(() => net?.links.map(l => ({ ...l, active: !CUT.has(l.id) })) ?? [], [net])
  return <main className="landing">
    <section className="hero">
      <div className="hero-scene stage" aria-hidden="true">{net && <Quiet><Suspense fallback={null}><Scene nodes={nodes} links={links} states={STATES} planned={NONE} step={null} picked={null} onPick={() => {}} paused={false} /></Suspense></Quiet>}</div>
      <div className="hero-words"><h1>Stop the attack. Keep the hospital open.</h1>
        <p>LeastCut finds the few network links to cut so an attacker cannot reach patient data, and doctors can keep working.</p>
        <div className="pair"><Link to={signedIn ? '/app' : '/signup'} className="button light">{signedIn ? 'Open your workspace' : 'Create account'}</Link><Link to="/demo" className="button ghost">Try the guest demo</Link></div></div>
    </section>
    <section className="band"><div><h2>Unplugging one computer is not enough</h2>
      <p>Detectors miss quiet infections. In our demo network, isolating the one machine you know about still leaves a 41% chance that critical data is reached if a second machine is infected.</p>
      <p>LeastCut assumes its close contacts may be infected too. It cuts four links instead, for slightly less disruption.</p></div>
      <table className="versus"><thead><tr><th scope="col">If one infection was missed</th><th scope="col">Disruption</th><th scope="col">Critical data reached</th></tr></thead>
        <tbody><tr><th scope="row">Isolate the known machine</th><td>21</td><td className="bad">41%</td></tr><tr className="ours"><th scope="row">LeastCut</th><td>20</td><td>0%</td></tr></tbody></table></section>
    <section className="band"><div><h2>It has already happened here</h2>
      <p>In 2022, attackers hit five servers at AIIMS Delhi. CERT-In’s early analysis blamed poor network segmentation: too many open routes between machines.</p>
      <p><a href="https://eparlib.sansad.in/bitstream/123456789/1468125/1/AU2310.pdf" rel="noreferrer">Read the answer given in Parliament</a></p></div>
      <div><h2>Practise before it matters</h2><p>Run an attack on a simulated hospital, choose a response as a team, and see whether it holds. Every decision is saved, with firewall rules and a draft report ready to review.</p>
        <p><Link to="/how-it-works">See how it works</Link></p></div></section>
    <footer><span>LeastCut by Team Expresso Depresso. Built for Dunesday, Track 1.</span><span>All networks, attacks and costs are simulated.</span></footer>
  </main>
}
