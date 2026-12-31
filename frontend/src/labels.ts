import type { NodeState } from './types'
export const SHORT: Record<string, string> = {
  'gateway-01': 'Gateway', 'ws-reception': 'Reception', 'ws-billing': 'Billing', 'ws-doctor': 'Doctors', 'ws-it': 'IT admin',
  'decoy-db': 'Decoy', 'app-ehr': 'Records app', 'file-server': 'Files', 'auth-server': 'Login', 'decoy-admin': 'Decoy',
  'patient-db': 'Patient database', 'backup-server': 'Backups',
}
export const STATE_WORD: Record<NodeState, string> = { healthy: 'Healthy', suspected: 'Suspected', infected: 'Infected', decoy: 'Decoy' }
export const pct = (x: number) => (x > 0 && x < 0.01 ? 'under 1%' : `${Math.round(x * 100)}%`)
