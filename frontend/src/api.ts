import type { Outcome } from './Compare'
import type { OptionId, State } from './types'

export interface User { id: string; email: string; name: string; role: 'admin' | 'responder' | 'viewer'; workspace: { id: string; name: string; costs: Record<string, number> } }
export interface Row { id: string; number: number; scenario: string; revision: number; started_by: string; created_at: string; updated_at: string; summary: { title: string; outcome: 'open' | 'contained' | 'held' | 'breached'; response: string | null; cost: number; infected: string[] } }
export class Refused extends Error { constructor(message: string, public status: number) { super(message) } }
export const SIGNED_OUT = 'leastcut-signed-out'

/** One place for every request: retries reads, explains failures, notices when the session has ended. */
export async function rest<T>(path: string, method = 'GET', body?: unknown, safe = method === 'GET'): Promise<T> {
  let res: Response | null = null
  for (const pause of safe ? [0, 700, 1800] : [0]) {
    if (pause) await new Promise(r => setTimeout(r, pause))
    try { res = await fetch(`/api${path}`, { method, headers: { 'X-LeastCut': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }) } catch { res = null }
    if (res && res.status < 500) break
  }
  if (!res) throw new Refused('The server is not answering. Check your connection, then try again.', 0)
  if (!res.ok) {
    const detail = await res.json().then(j => j.detail, () => null)
    if (res.status === 401 && !path.startsWith('/auth/')) dispatchEvent(new Event(SIGNED_OUT))
    throw new Refused(typeof detail === 'string' ? detail : res.status === 422 ? 'Something in the form is not valid. Check it and try again.' : `The server could not do that (error ${res.status}).`, res.status)
  }
  return (res.headers.get('content-type')?.includes('json') ? res.json() : res.text()) as Promise<T>
}

/** What the response screen needs, whether the incident is a guest's or a team's. */
export interface Client {
  id: string | null
  state(): Promise<State>
  simulate(scenario: string): Promise<State>
  approve(option: OptionId, version: number, by: string): Promise<State>
  advance(): Promise<State>
  undo(by: string): Promise<State>
  setCost(link: string, cost: number): Promise<State>
  reset(): Promise<State>
  report(): Promise<string>
  compare(): Promise<Outcome[]>
}
type Action = Record<string, string | number>

/** Guests: the browser holds the list of actions and the server replays it. Nothing is stored. */
export function guestClient(): Client {
  const KEY = 'leastcut-history'
  let history: Action[] = []
  try { history = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') } catch { /* start fresh */ }
  const keep = (h: Action[]) => { history = h; try { sessionStorage.setItem(KEY, JSON.stringify(h)) } catch { /* private mode */ } }
  const act = async (action?: Action) => {
    const s = await rest<State & { history: Action[] }>('/act', 'POST', { history, action: action ?? null }, true)
    keep(s.history)
    return s
  }
  return {
    id: null,
    state: () => act().catch(e => { if (!history.length || e.status === 0) throw e; keep([]); return act() }),
    simulate: scenario => act({ do: 'simulate', scenario }),
    approve: (option, version, by) => act({ do: 'approve', option, version, by }),
    advance: () => act({ do: 'advance' }),
    undo: by => act({ do: 'undo', by }),
    setCost: (link, cost) => act({ do: 'set_cost', link, cost }),
    reset: () => { keep([]); return act() },
    report: () => rest('/draft', 'POST', { history }, true),
    compare: () => rest('/compare', 'POST', { history }, true),
  }
}

/** Teams: the incident lives in the database, and the revision number stops two people overwriting each other. */
export function teamClient(): Client {
  let revision = 0
  const keep = (s: State) => { revision = s.incident?.revision ?? 0; return s }
  const act = (action: Action) => rest<State>(`/incidents/${client.id}/act`, 'POST', { revision, action }).then(keep)
  const client: Client = {
    id: null,
    state: () => rest<State>(client.id ? `/incidents/${client.id}` : '/incidents/ready').then(keep),
    simulate: scenario => rest<State>('/incidents', 'POST', { scenario }).then(s => { client.id = s.incident!.id; return keep(s) }),
    approve: (option, version) => act({ do: 'approve', option, version }),
    advance: () => act({ do: 'advance' }),
    undo: () => act({ do: 'undo' }),
    setCost: (link, cost) => act({ do: 'set_cost', link, cost }),
    reset: () => { client.id = null; return client.state() },
    report: () => rest(`/incidents/${client.id}/report`),
    compare: () => rest(`/incidents/${client.id}/compare`),
  }
  return client
}
