import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, clearToken, getUser } from '../lib/api'
import type { Festival } from '../lib/api'

// ── Status badge ─────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600',
  OPEN: 'bg-green-100 text-green-700',
  CLOSED: 'bg-red-100 text-red-600',
}

const NEXT_STATUS: Record<string, string> = {
  DRAFT: 'OPEN',
  OPEN: 'CLOSED',
}

const NEXT_LABEL: Record<string, string> = {
  DRAFT: 'Open registration',
  OPEN: 'Close registration',
}

// ── Create modal ─────────────────────────────────────────────────────────────

function CreateFestivalModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (f: Festival) => void
}) {
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const backdropRef = useRef<HTMLDivElement>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const form = new FormData(e.currentTarget)
    try {
      const festival = await api.createFestival({
        name: form.get('name') as string,
        description: form.get('description') as string,
        location: form.get('location') as string,
        start_date: form.get('start_date') as string,
        end_date: form.get('end_date') as string,
      })
      onCreated(festival)
    } catch (err: any) {
      setError(err.detail ?? 'Failed to create festival')
      setLoading(false)
    }
  }

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4"
      onClick={(e) => { if (e.target === backdropRef.current) onClose() }}
    >
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-5">
        <h2 className="text-xl font-bold text-gray-900">New festival</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Name" name="name" required />
          <Field label="Location" name="location" required />
          <div className="flex gap-3">
            <Field label="Start date" name="start_date" type="date" required className="flex-1" />
            <Field label="End date" name="end_date" type="date" required className="flex-1" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
            <textarea
              name="description"
              required
              rows={3}
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-gray-300 text-gray-700 py-3 text-sm font-medium hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 rounded-xl bg-indigo-600 text-white py-3 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50"
            >
              {loading ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function Field({
  label,
  name,
  type = 'text',
  required,
  className = '',
}: {
  label: string
  name: string
  type?: string
  required?: boolean
  className?: string
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        name={name}
        type={type}
        required={required}
        className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
    </div>
  )
}

// ── My festival card ──────────────────────────────────────────────────────────

function MyFestivalCard({
  festival,
  onTransitioned,
}: {
  festival: Festival
  onTransitioned: (f: Festival) => void
}) {
  const [transitioning, setTransitioning] = useState(false)
  const next = NEXT_STATUS[festival.status]

  const fmt = (d: string) =>
    new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

  async function handleTransition() {
    setTransitioning(true)
    try {
      const updated = await api.transitionFestival(festival.id, next)
      onTransitioned(updated)
    } finally {
      setTransitioning(false)
    }
  }

  return (
    <div className="border border-gray-200 rounded-2xl p-5 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">{festival.name}</h3>
          <p className="text-sm text-gray-500 mt-0.5">{festival.location} · {fmt(festival.start_date)} – {fmt(festival.end_date)}</p>
        </div>
        <span className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${STATUS_STYLES[festival.status] ?? 'bg-gray-100 text-gray-600'}`}>
          {festival.status}
        </span>
      </div>
      <p className="text-sm text-gray-600">{festival.description}</p>
      {next && (
        <button
          onClick={handleTransition}
          disabled={transitioning}
          className="self-start text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors disabled:opacity-50"
        >
          {transitioning ? '…' : NEXT_LABEL[festival.status]}
        </button>
      )}
    </div>
  )
}

// ── Open festival card (volunteer) ────────────────────────────────────────────

function OpenFestivalCard({ festival }: { festival: { id: number; name: string; description: string; start_date: string; end_date: string; location: string } }) {
  const [state, setState] = useState<'idle' | 'loading' | 'applied' | 'error'>('idle')
  const [error, setError] = useState('')

  const fmt = (d: string) =>
    new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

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

  return (
    <div className="border border-gray-200 rounded-2xl p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-semibold text-gray-900">{festival.name}</h3>
        <p className="text-sm text-gray-500 mt-0.5">{festival.location} · {fmt(festival.start_date)} – {fmt(festival.end_date)}</p>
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

// ── Dashboard ─────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const navigate = useNavigate()
  const user = getUser()
  const [myFestivals, setMyFestivals] = useState<Festival[]>([])
  const [openFestivals, setOpenFestivals] = useState<{ id: number; name: string; description: string; start_date: string; end_date: string; location: string }[]>([])
  const [loadingMine, setLoadingMine] = useState(true)
  const [loadingOpen, setLoadingOpen] = useState(true)
  const [showCreate, setShowCreate] = useState(false)

  useEffect(() => {
    api.myFestivals().then(setMyFestivals).finally(() => setLoadingMine(false))
    api.openFestivals().then(setOpenFestivals).finally(() => setLoadingOpen(false))
  }, [])

  async function handleLogout() {
    await api.logout().catch(() => {})
    clearToken()
    navigate('/')
  }

  function handleCreated(festival: Festival) {
    setMyFestivals(prev => [festival, ...prev])
    setShowCreate(false)
  }

  function handleTransitioned(updated: Festival) {
    setMyFestivals(prev => prev.map(f => f.id === updated.id ? updated : f))
  }

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <span className="font-semibold text-gray-900">Crewlybase</span>
        <div className="flex items-center gap-4">
          {user && <span className="text-sm text-gray-500">{user.first_name}</span>}
          <button onClick={handleLogout} className="text-sm text-gray-500 hover:text-gray-800 transition-colors">
            Log out
          </button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-8 space-y-10">

        {/* My festivals */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-gray-900">Your festivals</h2>
            <button
              onClick={() => setShowCreate(true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors"
            >
              + Create
            </button>
          </div>
          {loadingMine ? (
            <p className="text-gray-400 text-sm">Loading…</p>
          ) : myFestivals.length === 0 ? (
            <p className="text-gray-400 text-sm">No festivals yet. Create one to get started.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {myFestivals.map(f => (
                <MyFestivalCard key={f.id} festival={f} onTransitioned={handleTransitioned} />
              ))}
            </div>
          )}
        </section>

        {/* Open festivals */}
        <section>
          <h2 className="text-xl font-bold text-gray-900 mb-4">Open festivals</h2>
          {loadingOpen ? (
            <p className="text-gray-400 text-sm">Loading…</p>
          ) : openFestivals.length === 0 ? (
            <p className="text-gray-400 text-sm">No festivals open for applications right now.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {openFestivals.map(f => <OpenFestivalCard key={f.id} festival={f} />)}
            </div>
          )}
        </section>

      </main>

      {showCreate && (
        <CreateFestivalModal onClose={() => setShowCreate(false)} onCreated={handleCreated} />
      )}
    </div>
  )
}
