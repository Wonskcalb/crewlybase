import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { api, clearToken, getUser } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'
import type { Festival } from '../lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

type OpenFestival = {
  id: number; name: string; description: string
  start_date: string; end_date: string; location: string
}

type MyApplication = {
  id: number; applied_at: string
  festival: OpenFestival & { status: string }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (d: string) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600',
  OPEN: 'bg-green-100 text-green-700',
  CLOSED: 'bg-red-100 text-red-600',
}

const NEXT_STATUS: Record<string, string> = { DRAFT: 'OPEN', OPEN: 'REVIEWING', REVIEWING: 'CLOSED' }
const NEXT_LABEL: Record<string, string> = { DRAFT: 'Open registration', OPEN: 'Close registration', REVIEWING: 'Finalize & close' }
const TRANSITION_CONFIRM: Record<string, string> = {
  DRAFT:     'This will open registration. Volunteers will be able to apply.',
  OPEN:      'This will close registration. No new applications will be accepted.',
  REVIEWING: 'This will finalize the festival. This action cannot be undone.',
}

// ── Shared card shell ─────────────────────────────────────────────────────────

function Card({ children }: { children: React.ReactNode }) {
  return <div className="border border-gray-200 rounded-2xl p-5 flex flex-col gap-3">{children}</div>
}

// ── Tab bar ───────────────────────────────────────────────────────────────────

type Tab = 'discover' | 'applications' | 'organizer'

function TabBar({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  const tabs: { id: Tab; label: string }[] = [
    { id: 'discover', label: 'Discover' },
    { id: 'applications', label: 'My applications' },
    { id: 'organizer', label: 'My festivals' },
  ]
  return (
    <div className="flex border-b border-gray-200 mb-6">
      {tabs.map(t => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
            active === t.id
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

// ── Create modal ──────────────────────────────────────────────────────────────

function Field({ label, name, type = 'text', required, className = '' }: {
  label: string; name: string; type?: string; required?: boolean; className?: string
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        name={name} type={type} required={required}
        className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
    </div>
  )
}

function CreateFestivalModal({ onClose, onCreated }: {
  onClose: () => void; onCreated: (f: Festival) => void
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
      onClick={e => { if (e.target === backdropRef.current) onClose() }}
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
              name="description" required rows={3}
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 rounded-xl border border-gray-300 text-gray-700 py-3 text-sm font-medium hover:bg-gray-50 transition-colors">
              Cancel
            </button>
            <button type="submit" disabled={loading}
              className="flex-1 rounded-xl bg-indigo-600 text-white py-3 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50">
              {loading ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Tab: Discover ─────────────────────────────────────────────────────────────

function DiscoverTab({ onApplied }: { onApplied: (id: number) => void }) {
  const [festivals, setFestivals] = useState<OpenFestival[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.openFestivals().then(setFestivals).finally(() => setLoading(false))
  }, [])

  async function handleApply(id: number) {
    await api.apply(id)
    setFestivals(prev => prev.filter(f => f.id !== id))
    onApplied(id)
  }

  if (loading) return <p className="text-gray-400 text-sm">Loading…</p>
  if (festivals.length === 0) return <p className="text-gray-400 text-sm">No festivals open for applications right now.</p>

  return (
    <div className="flex flex-col gap-4">
      {festivals.map(f => (
        <DiscoverCard key={f.id} festival={f} onApply={() => handleApply(f.id)} />
      ))}
    </div>
  )
}

function DiscoverCard({ festival, onApply }: { festival: OpenFestival; onApply: () => void }) {
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [error, setError] = useState('')

  async function handleApply() {
    setState('loading')
    try {
      await onApply()
    } catch (err: any) {
      setError(err.detail ?? 'Failed to apply')
      setState('error')
    }
  }

  return (
    <Card>
      <div>
        <h3 className="font-semibold text-gray-900">{festival.name}</h3>
        <p className="text-sm text-gray-500 mt-0.5">{festival.location} · {fmt(festival.start_date)} – {fmt(festival.end_date)}</p>
      </div>
      <p className="text-sm text-gray-600">{festival.description}</p>
      <div className="flex items-center gap-3">
        <button onClick={handleApply} disabled={state === 'loading'}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50">
          {state === 'loading' ? 'Applying…' : 'Apply'}
        </button>
        {state === 'error' && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Card>
  )
}

// ── Tab: My applications ──────────────────────────────────────────────────────

function ApplicationsTab({ refreshKey }: { refreshKey: number }) {
  const [applications, setApplications] = useState<MyApplication[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    api.myApplications().then(setApplications).finally(() => setLoading(false))
  }, [refreshKey])

  if (loading) return <p className="text-gray-400 text-sm">Loading…</p>
  if (applications.length === 0) return <p className="text-gray-400 text-sm">No applications yet.</p>

  return (
    <div className="flex flex-col gap-4">
      {applications.map(a => (
        <Card key={a.id}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold text-gray-900">{a.festival.name}</h3>
              <p className="text-sm text-gray-500 mt-0.5">
                {a.festival.location} · {fmt(a.festival.start_date)} – {fmt(a.festival.end_date)}
              </p>
            </div>
            <span className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${STATUS_STYLES[a.festival.status] ?? 'bg-gray-100 text-gray-600'}`}>
              {a.festival.status}
            </span>
          </div>
          <p className="text-sm text-gray-600">{a.festival.description}</p>
          <p className="text-xs text-gray-400">Applied {fmt(a.applied_at)}</p>
        </Card>
      ))}
    </div>
  )
}

function CoAdminFestivalCard({ festival }: { festival: Festival }) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">{festival.name}</h3>
          <p className="text-sm text-gray-500 mt-0.5">{festival.location} · {fmt(festival.start_date)} – {fmt(festival.end_date)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-medium px-2 py-1 rounded-full bg-indigo-100 text-indigo-700">Co-admin</span>
          <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${STATUS_STYLES[festival.status] ?? 'bg-gray-100 text-gray-600'}`}>
            {festival.status}
          </span>
        </div>
      </div>
      <p className="text-sm text-gray-600">{festival.description}</p>
      <div className="flex justify-end">
        <Link to={`/festivals/${festival.id}`} className="text-sm text-gray-400 hover:text-gray-700 transition-colors">
          Manage →
        </Link>
      </div>
    </Card>
  )
}

// ── Tab: My festivals (organizer) ─────────────────────────────────────────────

function OrganizerTab() {
  const [festivals, setFestivals] = useState<Festival[]>([])
  const [coAdminFestivals, setCoAdminFestivals] = useState<Festival[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)

  useEffect(() => {
    Promise.all([api.myFestivals(), api.coAdminFestivals()])
      .then(([owned, coAdmin]) => { setFestivals(owned); setCoAdminFestivals(coAdmin) })
      .finally(() => setLoading(false))
  }, [])

  function handleCreated(f: Festival) {
    setFestivals(prev => [f, ...prev])
    setShowCreate(false)
  }

  function handleTransitioned(updated: Festival) {
    setFestivals(prev => prev.map(f => f.id === updated.id ? updated : f))
  }

  return (
    <>
      <div className="flex justify-end mb-4">
        <button onClick={() => setShowCreate(true)}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors">
          + Create
        </button>
      </div>
      {loading ? (
        <p className="text-gray-400 text-sm">Loading…</p>
      ) : (
        <>
          {festivals.length === 0 && coAdminFestivals.length === 0 ? (
            <p className="text-gray-400 text-sm">No festivals yet. Create one to get started.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {festivals.map(f => (
                <OrganizerFestivalCard key={f.id} festival={f} onTransitioned={handleTransitioned} />
              ))}
              {coAdminFestivals.map(f => (
                <CoAdminFestivalCard key={f.id} festival={f} />
              ))}
            </div>
          )}
        </>
      )}
      {showCreate && <CreateFestivalModal onClose={() => setShowCreate(false)} onCreated={handleCreated} />}
    </>
  )
}

function OrganizerFestivalCard({ festival, onTransitioned }: {
  festival: Festival; onTransitioned: (f: Festival) => void
}) {
  const [transitioning, setTransitioning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const next = NEXT_STATUS[festival.status]

  async function doTransition() {
    setConfirming(false)
    setTransitioning(true)
    try {
      const updated = await api.transitionFestival(festival.id, next)
      onTransitioned(updated)
    } finally {
      setTransitioning(false)
    }
  }

  return (
    <>
      <Card>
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
        <div className="flex items-center gap-4">
          {next && (
            <button onClick={() => setConfirming(true)} disabled={transitioning}
              className="text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors disabled:opacity-50">
              {transitioning ? '…' : NEXT_LABEL[festival.status]}
            </button>
          )}
          <Link to={`/festivals/${festival.id}`}
            className="text-sm text-gray-400 hover:text-gray-700 transition-colors ml-auto">
            Manage →
          </Link>
        </div>
      </Card>
      {confirming && (
        <ConfirmModal
          title={NEXT_LABEL[festival.status]}
          message={TRANSITION_CONFIRM[festival.status] ?? 'Are you sure?'}
          confirmLabel={NEXT_LABEL[festival.status]}
          onConfirm={doTransition}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}

// ── Dashboard root ────────────────────────────────────────────────────────────

export default function Dashboard() {
  const navigate = useNavigate()
  const user = getUser()
  const [tab, setTab] = useState<Tab>('discover')
  const [applyRefreshKey, setApplyRefreshKey] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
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
        {user && (
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen(o => !o)}
              className="flex items-center gap-2 rounded-xl px-3 py-1.5 hover:bg-gray-100 transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 text-xs font-semibold flex items-center justify-center">
                {user.first_name[0]}{user.last_name[0]}
              </span>
              <span className="text-sm font-medium text-gray-700">{user.first_name} {user.last_name}</span>
              <span className="text-gray-400 text-xs">{menuOpen ? '▲' : '▼'}</span>
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-1 w-44 bg-white border border-gray-200 rounded-xl shadow-lg py-1 z-50">
                <Link
                  to="/account"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  My account
                </Link>
                <Link
                  to="/join-admin"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  Join a festival
                </Link>
                <div className="border-t border-gray-100 my-1" />
                <button
                  onClick={handleLogout}
                  className="w-full text-left flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                >
                  Log out
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="max-w-2xl mx-auto px-4 py-8">
        <TabBar active={tab} onChange={setTab} />
        {tab === 'discover' && (
          <DiscoverTab onApplied={() => setApplyRefreshKey(k => k + 1)} />
        )}
        {tab === 'applications' && (
          <ApplicationsTab refreshKey={applyRefreshKey} />
        )}
        {tab === 'organizer' && <OrganizerTab />}
      </main>
    </div>
  )
}
