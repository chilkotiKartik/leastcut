import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { SHORT, STATE_WORD } from './labels'
import type { Link, Machine, NodeState, Step } from './types'

const POS: Record<string, [number, number, number]> = {
  'ws-reception': [-5.6, 0, 5], 'ws-billing': [-2.8, 0, 5], 'ws-doctor': [0, 0, 5], 'ws-it': [2.8, 0, 5], 'decoy-db': [5.6, 0, 5],
  'gateway-01': [-5.6, 1.2, 0], 'app-ehr': [-2.4, 1.2, 0], 'file-server': [0.6, 1.2, 0], 'auth-server': [3.2, 1.2, 0], 'decoy-admin': [5.7, 1.2, 0],
  'patient-db': [-1.9, 2.4, -4.6], 'backup-server': [2.1, 2.4, -4.6],
}
const PAINT: Record<NodeState, string> = { healthy: '#f4f7f2', suspected: '#f0b323', infected: '#dc3a1c', decoy: '#7650c8' }
const INK = '#0d2f30'
const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

function Paint({ color }: { color: string }) {
  const ref = useRef<THREE.MeshStandardMaterial>(null)
  const want = useMemo(() => new THREE.Color(color), [color])
  useFrame((_, dt) => ref.current?.color.lerp(want, still ? 1 : Math.min(1, dt * 7)))
  return <meshStandardMaterial ref={ref} roughness={0.62} metalness={0.02} />
}
const Dark = () => <meshStandardMaterial color={INK} roughness={0.5} />

function Body({ kind, color }: { kind: Machine['kind']; color: string }) {
  if (kind === 'pc') return <group>
    <mesh castShadow receiveShadow position={[0, 0.06, 0.28]}><boxGeometry args={[1.05, 0.1, 0.42]} /><Paint color={color} /></mesh>
    <mesh castShadow position={[0, 0.22, -0.12]}><boxGeometry args={[0.16, 0.4, 0.1]} /><Dark /></mesh>
    <group position={[0, 0.78, -0.12]} rotation={[-0.12, 0, 0]}>
      <mesh castShadow><boxGeometry args={[1.35, 0.88, 0.12]} /><Paint color={color} /></mesh>
      <mesh position={[0, 0.02, 0.066]}><planeGeometry args={[1.15, 0.66]} /><meshStandardMaterial color={INK} roughness={0.25} /></mesh>
    </group>
  </group>
  if (kind === 'server') return <group>
    <mesh castShadow receiveShadow position={[0, 0.85, 0]}><boxGeometry args={[0.95, 1.7, 0.95]} /><Paint color={color} /></mesh>
    {[0.35, 0.68, 1.01, 1.34].map(y => <mesh key={y} position={[0, y, 0.481]}><planeGeometry args={[0.72, 0.17]} /><Dark /></mesh>)}
  </group>
  if (kind === 'database') return <group>
    {[0.26, 0.82, 1.38].map(y => <mesh key={y} castShadow receiveShadow position={[0, y, 0]}><cylinderGeometry args={[0.74, 0.74, 0.46, 48]} /><Paint color={color} /></mesh>)}
    {[0.54, 1.1].map(y => <mesh key={y} position={[0, y, 0]}><cylinderGeometry args={[0.64, 0.64, 0.12, 48]} /><Dark /></mesh>)}
  </group>
  if (kind === 'router') return <group>
    <mesh castShadow receiveShadow position={[0, 0.2, 0]}><boxGeometry args={[1.3, 0.34, 0.8]} /><Paint color={color} /></mesh>
    {[-0.45, 0.45].map(x => <mesh key={x} castShadow position={[x, 0.7, -0.3]}><cylinderGeometry args={[0.04, 0.04, 0.7]} /><Dark /></mesh>)}
  </group>
  // A decoy is hollow: it looks like a machine from far away and like a cage up close.
  return <group>
    {[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => <mesh key={`${x}${z}`} castShadow position={[x * 0.42, 0.7, z * 0.42]}><boxGeometry args={[0.1, 1.4, 0.1]} /><Paint color={color} /></mesh>)}
    {[0.05, 0.7, 1.35].flatMap(y => [[0, 0.42, 0], [0, -0.42, 0], [0.42, 0, 1], [-0.42, 0, 1]].map(([x, z, r]) =>
      <mesh key={`${y}${x}${z}`} castShadow position={[x, y, z]} rotation={[0, r ? Math.PI / 2 : 0, 0]}><boxGeometry args={[0.84, 0.1, 0.1]} /><Paint color={color} /></mesh>))}
  </group>
}

const TALL: Record<Machine['kind'], number> = { pc: 1.25, server: 1.75, database: 1.65, router: 1.1, decoy: 1.45 }

function MachineModel({ m, state, picked, onPick }: { m: Machine; state: NodeState; picked: boolean; onPick: (id: string) => void }) {
  const ring = useRef<THREE.Mesh>(null)
  const [x, y, z] = POS[m.id]
  useFrame(({ clock }) => {
    if (ring.current && !still) ring.current.scale.setScalar(state === 'infected' ? 1 + (clock.elapsedTime % 1.6) * 0.35 : 1)
    if (ring.current && !still) (ring.current.material as THREE.MeshBasicMaterial).opacity = state === 'infected' ? 0.9 - (clock.elapsedTime % 1.6) * 0.55 : 0.9
  })
  return <group position={[x, y, z]}>
    <group onClick={e => { e.stopPropagation(); onPick(m.id) }} onPointerOver={() => { document.body.style.cursor = 'pointer' }} onPointerOut={() => { document.body.style.cursor = '' }}>
      <Body kind={m.kind} color={PAINT[state]} />
    </group>
    {(state === 'infected' || state === 'suspected' || picked) &&
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}><ringGeometry args={[0.95, 1.07, 56]} /><meshBasicMaterial color={state === 'healthy' || state === 'decoy' ? INK : PAINT[state]} transparent opacity={0.9} /></mesh>}
  </group>
}

type Look = 'idle' | 'attack' | 'planned' | 'cut' | 'blocked'

function Cable({ link, kinds, look }: { link: Link; kinds: Record<string, Machine['kind']>; look: Look }) {
  const { curve, whole, stubs, ends } = useMemo(() => {
    const lift = (id: string) => (kinds[id] === 'pc' ? 0.8 : kinds[id] === 'router' ? 0.35 : 1.0)
    const a = new THREE.Vector3(...POS[link.source]); a.y += lift(link.source)
    const b = new THREE.Vector3(...POS[link.target]); b.y += lift(link.target)
    const mid = a.clone().lerp(b, 0.5); mid.y += 0.7 + a.distanceTo(b) * 0.16
    const c = new THREE.QuadraticBezierCurve3(a, mid, b)
    const part = (from: number, to: number) => {
      const pts = Array.from({ length: 13 }, (_, i) => c.getPoint(from + (to - from) * (i / 12)))
      // Loose ends sag once the cable is cut.
      pts.forEach((p, i) => { const k = from === 0 ? i / 12 : 1 - i / 12; p.y -= 0.55 * k * k })
      return new THREE.CatmullRomCurve3(pts)
    }
    const s1 = part(0, 0.42), s2 = part(0.58, 1)
    return { curve: c, whole: new THREE.TubeGeometry(c, 36, look === 'planned' || look === 'attack' ? 0.085 : 0.045, 8), stubs: [s1, s2].map(s => new THREE.TubeGeometry(s, 20, 0.06, 8)), ends: [s1.getPoint(1), s2.getPoint(0)] }
  }, [link.source, link.target, kinds, look])
  useEffect(() => () => { whole.dispose(); stubs.forEach(s => s.dispose()) }, [whole, stubs])

  const dot = useRef<THREE.Mesh>(null)
  const line = useRef<THREE.MeshStandardMaterial>(null)
  const offset = useMemo(() => (link.id.length * 37 % 100) / 100, [link.id])
  const went = useRef(0)
  useEffect(() => { went.current = 0 }, [look])
  useFrame(({ clock }, dt) => {
    went.current += dt
    if (dot.current) {
      const t = look === 'attack' ? Math.min(1, went.current / 0.75) : look === 'blocked' ? Math.min(0.42, went.current / 0.9) : still ? 0.5 : (clock.elapsedTime * 0.16 + offset) % 1
      dot.current.position.copy(curve.getPoint(t))
    }
    if (line.current && look === 'planned') line.current.opacity = still ? 0.9 : 0.82 + 0.18 * Math.sin(clock.elapsedTime * 5)
  })
  const decoy = kinds[link.target] === 'decoy'
  if (look === 'cut' || look === 'blocked') return <group>
    {stubs.map((g, i) => <mesh key={i} geometry={g} castShadow><meshStandardMaterial color={INK} roughness={0.7} /></mesh>)}
    {ends.map((p, i) => <group key={i} position={p}>
      <mesh castShadow><boxGeometry args={[0.2, 0.34, 0.2]} /><meshStandardMaterial color="#ffffff" roughness={0.35} metalness={0.3} /></mesh>
    </group>)}
    {look === 'blocked' && <mesh ref={dot}><sphereGeometry args={[0.2, 20, 20]} /><meshBasicMaterial color={PAINT.infected} /></mesh>}
  </group>
  const color = look === 'attack' ? PAINT.infected : look === 'planned' ? PAINT.infected : decoy ? '#a894dc' : '#9ec4bc'
  return <group>
    <mesh geometry={whole} scale={1}><meshStandardMaterial key={look} ref={line} color={color} transparent opacity={look === 'idle' ? 0.62 : 1} roughness={0.7} /></mesh>
    {!decoy || look === 'attack' ? <mesh ref={dot}><sphereGeometry args={[look === 'attack' ? 0.21 : 0.085, 18, 18]} /><meshBasicMaterial color={look === 'attack' ? PAINT.infected : '#f4f7f2'} /></mesh> : null}
  </group>
}

function Floor({ z, y, w, d }: { z: number; y: number; w: number; d: number }) {
  return <group position={[0, y, z]}>
    <mesh receiveShadow castShadow position={[0, -(y + 0.5) / 2, 0]}><boxGeometry args={[w, y + 0.5, d]} /><meshStandardMaterial color="#2c7670" roughness={0.9} /></mesh>
    <mesh receiveShadow position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[w - 0.24, d - 0.24]} /><meshStandardMaterial color="#3b8a83" roughness={0.95} /></mesh>
  </group>
}

const FLOORS: [string, THREE.Vector3][] = [['Staff computers', new THREE.Vector3(-6.9, 0.05, 6.75)], ['Servers', new THREE.Vector3(-6.9, 1.25, 1.75)], ['Critical data', new THREE.Vector3(-3.7, 2.45, -3.05)]]

/** Keeps the HTML labels sitting on top of the 3D machines. */
function Track({ layer, kinds }: { layer: RefObject<HTMLDivElement | null>; kinds: Record<string, Machine['kind']> }) {
  const at = useMemo(() => {
    const spots = new Map<string, THREE.Vector3>(FLOORS)
    for (const [id, [x, y, z]] of Object.entries(POS)) if (kinds[id]) spots.set(id, new THREE.Vector3(x, y + TALL[kinds[id]] + 0.42, z))
    return spots
  }, [kinds])
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    for (const el of layer.current?.children ?? []) {
      const spot = at.get((el as HTMLElement).dataset.at ?? '')
      if (!spot) continue
      v.copy(spot).project(camera)
      const middle = el.classList.contains('tag') ? 'translate(-50%, -50%) ' : '';
      (el as HTMLElement).style.transform = `translate(${((v.x + 1) / 2 * size.width).toFixed(1)}px, ${((1 - v.y) / 2 * size.height).toFixed(1)}px) ${middle}`;
      (el as HTMLElement).style.zIndex = String(Math.round((1 - v.z) * 10000))
    }
  })
  return null
}

function Fit() {
  const { camera, size } = useThree()
  useEffect(() => {
    if (!size.width || !size.height) return
    const cam = camera as THREE.PerspectiveCamera
    const aspect = size.width / size.height
    const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))
    const dist = Math.max((aspect < 1.2 ? 9.3 : 8.2) / (half * aspect), 6.6 / half) + 3.2
    cam.position.set(-0.36, 0.62, 0.86).normalize().multiplyScalar(dist)
    cam.lookAt(0, 0.6, 0.3)
    cam.updateProjectionMatrix()
  }, [camera, size.width, size.height])
  return null
}

export interface SceneProps { nodes: Machine[]; links: Link[]; states: Record<string, NodeState>; planned: Set<string>; step: Step | null; picked: string | null; onPick: (id: string | null) => void; paused: boolean }

export default function Scene({ nodes, links, states, planned, step, picked, onPick, paused }: SceneProps) {
  const kinds = useMemo(() => Object.fromEntries(nodes.map(n => [n.id, n.kind])), [nodes])
  const layer = useRef<HTMLDivElement>(null)
  return <><Canvas frameloop={paused ? 'never' : 'always'} shadows dpr={[1, 2]} camera={{ fov: 30, near: 1, far: 120 }} onPointerMissed={() => onPick(null)} gl={{ antialias: true }} aria-hidden="true">
    <color attach="background" args={['#1c5a57']} />
    <hemisphereLight args={['#ffffff', '#1c5a57', 1.5]} />
    <directionalLight castShadow position={[-9, 16, 9]} intensity={2.4} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.04}>
      <orthographicCamera attach="shadow-camera" args={[-13, 13, 12, -12, 1, 45]} />
    </directionalLight>
    <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.5, 0]}><planeGeometry args={[200, 200]} /><shadowMaterial opacity={0.22} /></mesh>
    <Floor z={5} y={0} w={14.4} d={3.4} />
    <Floor z={0} y={1.2} w={14.4} d={3.4} />
    <Floor z={-4.6} y={2.4} w={8} d={3} />
    {links.map(l => <Cable key={l.id} link={l} kinds={kinds}
      look={step?.link === l.id ? (step.result === 'blocked' ? 'blocked' : 'attack') : !l.active ? 'cut' : planned.has(l.id) ? 'planned' : 'idle'} />)}
    {nodes.map(m => <MachineModel key={m.id} m={m} state={states[m.id] ?? m.state} picked={picked === m.id} onPick={onPick} />)}
    <Fit />
    <Track layer={layer} kinds={kinds} />
    <OrbitControls makeDefault enablePan={false} enableZoom={false} target={[0, 0.6, 0.3]} minPolarAngle={0.45} maxPolarAngle={1.25} minAzimuthAngle={-1.1} maxAzimuthAngle={1.1} enableDamping={!still} />
  </Canvas>
  <div className="tags" ref={layer} aria-hidden="true">
    {FLOORS.map(([name]) => <div key={name} data-at={name} className="floor-name">{name}</div>)}
    {nodes.map(m => { const state = states[m.id] ?? m.state; return <div key={m.id} data-at={m.id} className={`tag tag-${state}`}>{SHORT[m.id]}{(state === 'infected' || state === 'suspected') && <span>{STATE_WORD[state]}</span>}</div> })}
  </div></>
}
