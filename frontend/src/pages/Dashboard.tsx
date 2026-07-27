import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, clearToken } from '../lib/api'

type Festival = {
  id: number
  name: string
  description: string
  start_date: string
  end_date: string
  location: string
}

function FestivalCard({ festival }: { festival: Festival }) {
  const [state, setState] = useState<'idle' | 'loading' | 'applied' | 'error'>('idle')
  const [error, setError] = useState('')

  async function handleApply() {
    setState('loading')
    try {
      await api.apply(festival.id)
      setState('applied')
    } catch (err: any) {
      setError(err.detail ?? 'Failed to apply')
      setState('error')
    }
  }

  const fmt = (d: string) =>
    new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <div className="border border-gray-200 rounded-2xl p-5 flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">{festival.name}</h2>
        <p className="text-sm text-gray-500 mt-1">{festival.location} · {fmt(festival.start_date)} – {fmt(festival.end_date)}</p>
      </div>
      <p className="text-sm text-gray-600 flex-1">{festival.description}</p>
      <div className="flex items-center gap-3">
        {state === 'applied' ? (
          <span className="text-sm font-medium text-green-600">Applied ✓</span>
        ) : (
          <button
            onClick={handleApply}
            disabled={state === 'loading'}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50"
          >
            {state === 'loading' ? 'Applying…' : 'Apply'}
          </button>
        )}
        {state === 'error' && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </div>
  )
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [festivals, setFestivals] = useState<Festival[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.openFestivals()
      .then(setFestivals)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  async function handleLogout() {
    await api.logout().catch(() => {})
    clearToken()
    navigate('/')
  }

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <span className="font-semibold text-gray-900">Crewlybase</span>
        <button
          onClick={handleLogout}
          className="text-sm text-gray-500 hover:text-gray-800 transition-colors"
        >
          Log out
        </button>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-6">Open festivals</h1>
        {loading ? (
          <p className="text-gray-400 text-sm">Loading…</p>
        ) : festivals.length === 0 ? (
          <p className="text-gray-400 text-sm">No festivals open for applications right now.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {festivals.map(f => <FestivalCard key={f.id} festival={f} />)}
          </div>
        )}
      </main>
    </div>
  )
}
