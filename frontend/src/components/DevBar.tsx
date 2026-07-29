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
      className="fixed top-0 left-0 right-0 z-50 flex items-center gap-3 bg-yellow-300 px-3 py-1 text-xs text-yellow-900 shadow"
    >
      <span className="font-bold">DEV</span>
      <span className="opacity-60">|</span>
      <span>
        {current ? `${current.first_name} ${current.last_name} <${current.email}>` : 'not logged in'}
      </span>
      <div ref={ref} className="relative ml-auto">
        <button
          onClick={() => setOpen(o => !o)}
          disabled={loading}
          className="rounded border border-yellow-600 bg-yellow-200 px-2 py-0.5 hover:bg-yellow-100 disabled:opacity-50"
        >
          {loading ? 'switching…' : 'switch user ▾'}
        </button>
        {open && (
          <div className="absolute right-0 top-full mt-1 max-h-64 w-72 overflow-y-auto rounded border border-yellow-500 bg-white shadow-lg">
            {users.length === 0 && (
              <div className="px-3 py-2 text-gray-400">No users found</div>
            )}
            {users.map(u => (
              <button
                key={u.id}
                onClick={() => switchUser(u)}
                className={`flex w-full flex-col px-3 py-2 text-left hover:bg-yellow-50 ${
                  current?.id === u.id ? 'bg-yellow-100 font-semibold' : ''
                }`}
              >
                <span>{u.first_name} {u.last_name}</span>
                <span className="text-gray-400">{u.email}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
