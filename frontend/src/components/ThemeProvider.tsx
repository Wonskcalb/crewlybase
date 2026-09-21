import { useEffect } from 'react'
import { apply } from '../lib/theme'
import type { ThemePref } from '../lib/theme'

/**
 * Applies the resolved theme on mount and keeps it live while the preference
 * is SYSTEM — the inline boot script in index.html already avoided the flash,
 * this only has to stay in sync after that. Reads the `theme` key alone (same
 * as the boot script) rather than the cached `user` object: `apply()` writes
 * `theme` immediately on every change, while `user` only updates once the
 * profile PATCH resolves — trusting `user` first meant a failed/slow save
 * silently reverted the theme on next reload.
 */
export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const pref = (localStorage.getItem('theme') ?? 'DARK') as ThemePref
    apply(pref)

    if (pref !== 'SYSTEM') return
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const onChange = () => apply(pref)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return <>{children}</>
}
