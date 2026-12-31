export interface Outcome { option: string; title: string; cost: number; links: number; reached: string[]; blocked: number }

export function Compare({ rows, onClose }: { rows: Outcome[]; onClose: () => void }) {
  return <section className="compare" aria-label="All four responses compared">
    <div className="row"><h2>The same attack, four responses</h2><button className="plain" onClick={onClose}>Close</button></div>
    <ul>{rows.map(r => <li key={r.option} className={r.option === 'leastcut' ? 'ours' : ''}>
      <b>{r.title}</b>
      <span className={r.reached.length ? 'lost-it' : 'held'}>{r.reached.length ? `${r.reached.join(' and ')} reached` : 'Critical data safe'}</span>
      <small>{r.cost} disruption, {r.links} links cut</small>
    </li>)}</ul>
    <p>One scripted attack, played four times. Open Evidence for the results over 1,000 random networks.</p>
  </section>
}
