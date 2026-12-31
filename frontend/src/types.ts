export type NodeState = 'healthy' | 'suspected' | 'infected' | 'decoy'
export type OptionId = 'nothing' | 'isolate_known' | 'leastcut' | 'isolate_all'
export interface Machine { id: string; name: string; ip: string; zone: string; kind: 'pc' | 'server' | 'database' | 'router' | 'decoy'; critical: boolean; decoy: boolean; state: NodeState; suspicion: number; reach: number }
export interface Link { id: string; source: string; target: string; port: number; cost: number; chance: number; service: string; active: boolean }
export interface Option { option: OptionId; title: string; cuts: string[]; cost: number; risk: number; risk_if: Record<string, number>; expected_infected: number; lost: string[]; exact: boolean }
export interface Rule { link: string; run_on: string; apply: string; undo: string }
export interface Step { link: string; source: string; target: string; result: 'contact' | 'decoy' | 'reached' | 'blocked' }
export interface Alert { at: string; node: string; source: 'detector' | 'decoy'; kind: string; reasons: string[]; score: number | null; alert_at: number }
export interface State {
  version: number; phase: 'idle' | 'detected' | 'contained'; scenario: { id: string; title: string } | null
  scenarios: { id: string; title: string }[]; continued: boolean; breached: string[]; detected_at: string | null
  nodes: Machine[]; links: Link[]; alerts: Alert[]; options: Option[]
  applied: { id: string; option: OptionId; title: string; cuts: string[]; cost: number; by: string; at: string; rules: Rule[] } | null
  incident?: { id: string; number: number; revision: number; started_by: string; created_at: string }
  steps: Step[]; log: { at: string; by: string; text: string }[]
}
export interface Result { option: string; cost: number; breached: number; infected: number }
export interface Evaluation { runs: number; machines: number; detector_recall: number; false_flag_rate: number; containment: Result[]; containment_wrong_chances: Result[]; detection: { false_alarms_per_1000: number; normal_minutes: number; caught: { attack: string; level: string; rate: number; tested: number }[] } }
