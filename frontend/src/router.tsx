import { useEffect, useState, type AnchorHTMLAttributes } from 'react'

const MOVED = 'leastcut-moved'
export function go(to: string, replace = false) {
  if (to === location.pathname + location.search) return
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  dispatchEvent(new Event(MOVED))
  if (!replace) scrollTo(0, 0)
}
export function usePath() {
  const [path, set] = useState(location.pathname)
  useEffect(() => {
    const on = () => set(location.pathname)
    addEventListener('popstate', on); addEventListener(MOVED, on)
    return () => { removeEventListener('popstate', on); removeEventListener(MOVED, on) }
  }, [])
  return path
}
export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} href={to} onClick={e => { onClick?.(e); if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); go(to) } }} />
}
