import { SHORT, STATE_WORD } from './labels'
import type { Machine } from './types'

const ZONES = [['critical', 'Critical data'], ['servers', 'Servers'], ['users', 'Staff computers'], ['edge', 'Edge']]

/** The network as a list, for small screens, keyboards, screen readers and devices without 3D. */
export function MachineList({ nodes, onPick }: { nodes: Machine[]; onPick: (id: string) => void }) {
  return <section><h2>Machines</h2>{ZONES.map(([zone, title]) => <div key={zone} className="zone"><h3>{title}</h3>
    <ul>{nodes.filter(n => n.zone === zone).map(n => <li key={n.id}><button className={`chip chip-${n.state}`} onClick={() => onPick(n.id)}>
      <i aria-hidden="true" />{SHORT[n.id] === 'Decoy' ? n.name : SHORT[n.id]}{n.state !== 'healthy' && n.state !== 'decoy' && <small>{STATE_WORD[n.state]}</small>}</button></li>)}</ul></div>)}</section>
}
