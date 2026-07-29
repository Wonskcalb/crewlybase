import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { api } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'
import UserMenu from '../components/UserMenu'
import type { Festival, Series, SeriesEdition } from '../lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

type OpenFestival = {
  id: number; name: string; description: string
  start_date: string; end_date: string; location: string
}

type MyApplication = {
  id: number; applied_at: string; status: string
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

function Field({ label, name, type = 'text', required, className = '', defaultValue }: {
  label: string; name: string; type?: string; required?: boolean; className?: string; defaultValue?: string
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        name={name} type={type} required={required} defaultValue={defaultValue}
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

const APP_STATUS_STYLES: Record<string, string> = {
  PENDING:   'bg-gray-100 text-gray-600',
  ACCEPTED:  'bg-green-100 text-green-700',
  REJECTED:  'bg-red-100 text-red-500',
  WITHDRAWN: 'bg-yellow-100 text-yellow-700',
}

type SortKey = 'date_desc' | 'date_asc' | 'name' | 'status'

function sortApplications(apps: MyApplication[], key: SortKey): MyApplication[] {
  return [...apps].sort((a, b) => {
    if (key === 'date_desc') return new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime()
    if (key === 'date_asc')  return new Date(a.applied_at).getTime() - new Date(b.applied_at).getTime()
    if (key === 'name')      return a.festival.name.localeCompare(b.festival.name)
    if (key === 'status')    return a.status.localeCompare(b.status)
    return 0
  })
}

function ApplicationsTab({ refreshKey, onReapplied }: { refreshKey: number; onReapplied: () => void }) {
  const [applications, setApplications] = useState<MyApplication[]>([])
  const [loading, setLoading] = useState(true)
  const [sort, setSort] = useState<SortKey>('date_desc')
  const [withdrawing, setWithdrawing] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<{ id: number; name: string } | null>(null)

  useEffect(() => {
    setLoading(true)
    api.myApplications().then(setApplications).finally(() => setLoading(false))
  }, [refreshKey])

  async function handleWithdraw(id: number) {
    setWithdrawing(id)
    try {
      const updated = await api.withdrawApplication(id)
      setApplications(prev => prev.map(a => a.id === id ? { ...a, status: updated.status } : a))
    } finally {
      setWithdrawing(null)
      setConfirm(null)
    }
  }

  async function handleReapply(festivalId: number, appId: number) {
    setWithdrawing(appId)
    try {
      await api.apply(festivalId)
      setApplications(prev => prev.map(a => a.id === appId ? { ...a, status: 'PENDING' } : a))
      onReapplied()
    } finally {
      setWithdrawing(null)
    }
  }

  if (loading) return <p className="text-gray-400 text-sm">Loading…</p>
  if (applications.length === 0) return <p className="text-gray-400 text-sm">No applications yet.</p>

  const sorted = sortApplications(applications, sort)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">{applications.length} application{applications.length !== 1 ? 's' : ''}</p>
        <select
          value={sort}
          onChange={e => setSort(e.target.value as SortKey)}
          className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 text-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="date_desc">Newest first</option>
          <option value="date_asc">Oldest first</option>
          <option value="name">Festival name</option>
          <option value="status">Status</option>
        </select>
      </div>

      <div className="flex flex-col gap-3">
        {sorted.map(a => (
          <Card key={a.id}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-gray-900">{a.festival.name}</h3>
                <p className="text-sm text-gray-500 mt-0.5">
                  {a.festival.location} · {fmt(a.festival.start_date)} – {fmt(a.festival.end_date)}
                </p>
              </div>
              <span className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${APP_STATUS_STYLES[a.status] ?? 'bg-gray-100 text-gray-600'}`}>
                {a.status}
              </span>
            </div>
            <p className="text-sm text-gray-600">{a.festival.description}</p>
            <div className="flex items-center justify-between">
              <p className="text-xs text-gray-400">Applied {fmt(a.applied_at)}</p>
              <div className="flex gap-2">
                {a.status === 'PENDING' && (
                  <button
                    onClick={() => setConfirm({ id: a.id, name: a.festival.name })}
                    disabled={withdrawing === a.id}
                    className="text-xs text-gray-400 hover:text-red-600 font-medium transition-colors disabled:opacity-40"
                  >
                    {withdrawing === a.id ? 'Withdrawing…' : 'Withdraw'}
                  </button>
                )}
                {a.status === 'WITHDRAWN' && a.festival.status === 'OPEN' && (
                  <button
                    onClick={() => handleReapply(a.festival.id, a.id)}
                    disabled={withdrawing === a.id}
                    className="text-xs text-indigo-600 hover:text-indigo-800 font-medium transition-colors disabled:opacity-40"
                  >
                    {withdrawing === a.id ? 'Re-applying…' : 'Re-apply'}
                  </button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {confirm && (
        <ConfirmModal
          title="Withdraw application"
          message={`Withdraw your application for ${confirm.name}? You can re-apply later if registration is still open.`}
          confirmLabel="Withdraw"
          onConfirm={() => handleWithdraw(confirm.id)}
          onCancel={() => setConfirm(null)}
        />
      )}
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

// ── Add edition modal ─────────────────────────────────────────────────────────

function CreateEditionModal({ series, onClose, onCreated }: {
  series: Series; onClose: () => void; onCreated: (edition: SeriesEdition) => void
}) {
  const latest = series.editions[0]
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const backdropRef = useRef<HTMLDivElement>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const form = new FormData(e.currentTarget)
    try {
      const festival = await api.createEdition(series.id, {
        name: form.get('name') as string,
        description: form.get('description') as string,
        location: form.get('location') as string,
        start_date: form.get('start_date') as string,
        end_date: form.get('end_date') as string,
      })
      onCreated({
        id: festival.id,
        name: festival.name,
        description: festival.description,
        start_date: festival.start_date,
        end_date: festival.end_date,
        location: festival.location,
        status: festival.status,
      })
    } catch (err: any) {
      setError(err.detail ?? 'Failed to create edition')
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
        <div>
          <h2 className="text-xl font-bold text-gray-900">New edition</h2>
          <p className="text-sm text-gray-500 mt-1">Adding to <span className="font-medium">{series.name}</span>. Co-admins from the previous edition will be copied.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Edition name" name="name" required defaultValue={latest?.name ?? series.name} />
          <Field label="Location" name="location" required defaultValue={latest?.location ?? ''} />
          <div className="flex gap-3">
            <Field label="Start date" name="start_date" type="date" required className="flex-1" />
            <Field label="End date" name="end_date" type="date" required className="flex-1" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
            <textarea
              name="description" required rows={3}
              defaultValue={latest?.description ?? ''}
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
              {loading ? 'Creating…' : 'Create edition'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Tab: My festivals (organizer) ─────────────────────────────────────────────

function EditionRow({ edition, onTransitioned }: {
  edition: SeriesEdition; onTransitioned: (e: SeriesEdition) => void
}) {
  const [transitioning, setTransitioning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const next = NEXT_STATUS[edition.status]

  async function doTransition() {
    setConfirming(false)
    setTransitioning(true)
    try {
      const updated = await api.transitionFestival(edition.id, next)
      onTransitioned({ ...edition, status: updated.status })
    } finally {
      setTransitioning(false)
    }
  }

  return (
    <>
      <div className="flex items-center gap-3 py-2.5 border-t border-gray-100 first:border-0">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-900 truncate">{edition.name}</p>
          <p className="text-xs text-gray-400 mt-0.5">{edition.location} · {fmt(edition.start_date)} – {fmt(edition.end_date)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_STYLES[edition.status] ?? 'bg-gray-100 text-gray-600'}`}>
            {edition.status}
          </span>
          {next && (
            <button onClick={() => setConfirming(true)} disabled={transitioning}
              className="text-xs text-indigo-600 hover:text-indigo-800 font-medium transition-colors disabled:opacity-50">
              {transitioning ? '…' : NEXT_LABEL[edition.status]}
            </button>
          )}
          <Link to={`/festivals/${edition.id}`}
            className="text-xs text-gray-400 hover:text-gray-700 transition-colors">
            Manage →
          </Link>
        </div>
      </div>
      {confirming && (
        <ConfirmModal
          title={NEXT_LABEL[edition.status]}
          message={TRANSITION_CONFIRM[edition.status] ?? 'Are you sure?'}
          confirmLabel={NEXT_LABEL[edition.status]}
          onConfirm={doTransition}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}

function SeriesCard({ series, onUpdate }: {
  series: Series; onUpdate: (s: Series) => void
}) {
  const [showAddEdition, setShowAddEdition] = useState(false)

  function handleEditionCreated(edition: SeriesEdition) {
    onUpdate({ ...series, editions: [edition, ...series.editions] })
    setShowAddEdition(false)
  }

  function handleTransitioned(updated: SeriesEdition) {
    onUpdate({ ...series, editions: series.editions.map(e => e.id === updated.id ? updated : e) })
  }

  return (
    <>
      <Card>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-gray-900">{series.name}</h3>
          <button
            onClick={() => setShowAddEdition(true)}
            className="text-xs px-3 py-1.5 rounded-lg border border-indigo-200 text-indigo-600 hover:bg-indigo-50 font-medium transition-colors shrink-0"
          >
            + Add edition
          </button>
        </div>
        {series.editions.length === 0 ? (
          <p className="text-sm text-gray-400">No editions yet.</p>
        ) : (
          <div>
            {series.editions.map(e => (
              <EditionRow key={e.id} edition={e} onTransitioned={handleTransitioned} />
            ))}
          </div>
        )}
      </Card>
      {showAddEdition && (
        <CreateEditionModal
          series={series}
          onClose={() => setShowAddEdition(false)}
          onCreated={handleEditionCreated}
        />
      )}
    </>
  )
}

function OrganizerTab() {
  const [seriesList, setSeriesList] = useState<Series[]>([])
  const [coAdminFestivals, setCoAdminFestivals] = useState<Festival[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)

  useEffect(() => {
    Promise.all([api.listSeries(), api.coAdminFestivals()])
      .then(([series, coAdmin]) => { setSeriesList(series); setCoAdminFestivals(coAdmin) })
      .finally(() => setLoading(false))
  }, [])

  function handleCreated(f: Festival) {
    const edition: SeriesEdition = {
      id: f.id, name: f.name, description: f.description,
      start_date: f.start_date, end_date: f.end_date,
      location: f.location, status: f.status,
    }
    if (f.series_id !== null) {
      setSeriesList(prev => {
        const existing = prev.find(s => s.id === f.series_id)
        if (existing) {
          return prev.map(s => s.id === f.series_id
            ? { ...s, editions: [edition, ...s.editions] }
            : s)
        }
        return [{ id: f.series_id!, name: f.name, editions: [edition] }, ...prev]
      })
    }
    setShowCreate(false)
  }

  return (
    <>
      <div className="flex justify-end mb-4">
        <button onClick={() => setShowCreate(true)}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors">
          + New festival
        </button>
      </div>
      {loading ? (
        <p className="text-gray-400 text-sm">Loading…</p>
      ) : (
        <>
          {seriesList.length === 0 && coAdminFestivals.length === 0 ? (
            <p className="text-gray-400 text-sm">No festivals yet. Create one to get started.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {seriesList.map(s => (
                <SeriesCard key={s.id} series={s} onUpdate={updated => setSeriesList(prev => prev.map(x => x.id === updated.id ? updated : x))} />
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

// ── Dashboard root ────────────────────────────────────────────────────────────

export default function Dashboard() {
  const [tab, setTab] = useState<Tab>('discover')
  const [applyRefreshKey, setApplyRefreshKey] = useState(0)

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <span className="font-semibold text-gray-900">Crewlybase</span>
        <UserMenu />
      </header>

      <main className="max-w-2xl mx-auto px-4 py-8">
        <TabBar active={tab} onChange={setTab} />
        {tab === 'discover' && (
          <DiscoverTab onApplied={() => setApplyRefreshKey(k => k + 1)} />
        )}
        {tab === 'applications' && (
          <ApplicationsTab refreshKey={applyRefreshKey} onReapplied={() => setApplyRefreshKey(k => k + 1)} />
        )}
        {tab === 'organizer' && <OrganizerTab />}
      </main>
    </div>
  )
}
