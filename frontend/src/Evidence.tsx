import { useEffect, useState } from 'react'
import { rest } from './api'
import { pct } from './labels'
import type { Evaluation } from './types'

const ATTACK: Record<string, string> = { lateral: 'Spreading attack', brute_force: 'Password guessing', port_scan: 'Port scan' }

function Bar({ value, max, text }: { value: number; max: number; text: string }) {
  return <div className="bar"><i style={{ width: `${max ? (value / max) * 100 : 0}%` }} /><span>{text}</span></div>
}

export default function Evidence() {
  const [data, setData] = useState<Evaluation | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { rest<Evaluation>('/evaluation').then(setData, e => setError(e.message)) }, [])
  if (error) return <main className="evidence"><h1>No test results yet</h1><p>{error}</p></main>
  if (!data) return <main className="evidence"><p role="status">Loading results</p></main>
  const get = (name: string) => data.containment.find(r => r.option === name)!
  const least = get('LeastCut'), usual = get('Isolate the infected')
  const wrong = data.containment_wrong_chances.find(r => r.option === 'LeastCut')!
  const maxCost = Math.max(...data.containment.map(r => r.cost)), maxInf = Math.max(...data.containment.map(r => r.infected))
  const levels = ['loud', 'medium', 'quiet']
  return <main className="evidence">
    <h1>LeastCut kept attackers out of critical systems in {pct(1 - least.breached)} of simulated attacks</h1>
    <p className="lead">Isolating only the machines you know about managed {pct(1 - usual.breached)}, at {(usual.cost / least.cost).toFixed(1)} times the disruption. We ran every option against the same {data.runs.toLocaleString('en-IN')} random networks of {data.machines} machines.</p>
    <div className="scroll"><table className="results">
      <thead><tr><th scope="col">Option</th><th scope="col">Critical system reached</th><th scope="col">Disruption points</th><th scope="col">Machines infected</th></tr></thead>
      <tbody>{data.containment.map(r => <tr key={r.option} className={r.option === 'LeastCut' ? 'ours' : ''}>
        <th scope="row">{r.option}</th>
        <td><Bar value={r.breached} max={1} text={pct(r.breached)} /></td>
        <td><Bar value={r.cost} max={maxCost} text={r.cost.toFixed(0)} /></td>
        <td><Bar value={r.infected} max={maxInf} text={r.infected.toFixed(1)} /></td>
      </tr>)}</tbody></table></div>
    <section><h2>What it costs you</h2><p>LeastCut protects critical systems, not every computer. On average {least.infected} of {data.machines} machines were infected, against {usual.infected} when the known ones were isolated. Clean up infected computers straight after the cut.</p></section>
    <section><h2>Why it plans for missed machines</h2>
      <p>The detector catches loud attacks and misses quiet ones. It raised {data.detection.false_alarms_per_1000} false alarms in every 1,000 normal minutes.</p>
      <div className="scroll"><table className="caught"><thead><tr><th scope="col">Attack</th>{levels.map(l => <th scope="col" key={l}>{l[0].toUpperCase() + l.slice(1)}</th>)}</tr></thead>
        <tbody>{Object.entries(ATTACK).map(([k, name]) => <tr key={k}><th scope="row">{name}</th>{levels.map(l => {
          const c = data.detection.caught.find(x => x.attack === k && x.level === l)!
          return <td key={l} className={c.rate < 0.5 ? 'miss' : ''}>{pct(c.rate)} caught</td>
        })}</tr>)}</tbody></table></div></section>
    <section><h2>What these numbers do not show</h2><ul>
      <li>The networks, costs and spread chances are invented. This compares options; it does not predict results in a real hospital.</li>
      <li>The detector is assumed to find {pct(data.detector_recall)} of infected machines and to wrongly flag {pct(data.false_flag_rate)} of healthy ones.</li>
      <li>When the spread chances used to pick suspects were wrong by up to half, a critical system was reached in {(wrong.breached * 100).toFixed(1)}% of runs instead of {(least.breached * 100).toFixed(1)}%.</li>
    </ul></section>
  </main>
}
