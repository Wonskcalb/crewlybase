import { useEffect, useRef, useState } from 'react'
import { api, getUser, setToken, setUser } from '../lib/api'

type DevUser = { id: number; email: string; first_name: string; last_name: string }

export default function DevBar() {
  const [users, setUsers] = useState<DevUser[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const current = getUser()

  useEffect(() => {
    api.devUsers().then(setUsers).catch(() => {})
  }, [])

  // Drives `html.has-devbar ion-app { top: var(--devbar-h) }` in index.css —
  // the app starts below the bar instead of behind it.
  useEffect(() => {
    document.documentElement.classList.add('has-devbar')
    return () => document.documentElement.classList.remove('has-devbar')
  }, [])

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  async function switchUser(user: DevUser) {
    setLoading(true)
    try {
      const { token } = await api.devImpersonate(user.id)
      setToken(token)
      const me = await api.me()
      setUser(me)
      window.location.href = '/dashboard'
    } catch {
      setLoading(false)
    }
  }

  return (
    <div
      style={{ fontFamily: 'monospace' }}
      className="fixed inset-x-0 top-0 z-50 flex h-(--devbar-h) items-center gap-3 bg-warning px-3 pt-[env(safe-area-inset-top)] text-xs text-action-on shadow"
    >
      <span className="shrink-0 font-bold">DEV</span>
      <span className="shrink-0 opacity-60">|</span>
      {/* Name only, one line: the bar is a fixed --devbar-h tall, so anything
          that wraps gets clipped instead of pushing the app down. */}
      <span className="min-w-0 truncate">
        {current ? `${current.first_name} ${current.last_name}` : 'not logged in'}
      </span>
      <div ref={ref} className="relative ml-auto shrink-0">
        <button
          onClick={() => setOpen(o => !o)}
          disabled={loading}
          className="whitespace-nowrap rounded border border-action-on/40 bg-warning-bg px-2 py-0.5 text-ink hover:bg-warning-bg/70 disabled:opacity-50"
        >
          {loading ? '…' : 'select ▾'}
        </button>
        {open && (
          <div className="absolute right-0 top-full mt-1 max-h-64 w-72 overflow-y-auto rounded border border-warning bg-surface shadow-lg">
            {users.length === 0 && (
              <div className="px-3 py-2 text-ink-muted">No users found</div>
            )}
            {users.map(u => (
              <button
                key={u.id}
                onClick={() => switchUser(u)}
                className={`flex w-full flex-col px-3 py-2 text-left text-ink hover:bg-warning-bg ${
                  current?.id === u.id ? 'bg-warning-bg font-semibold' : ''
                }`}
              >
                <span>{u.first_name} {u.last_name}</span>
                <span className="text-ink-muted">{u.email}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
