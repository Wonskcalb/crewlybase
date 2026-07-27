import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'
import type { Festival } from '../lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

type ApplicationAdmin = {
  id: number
  applied_at: string
  status: string
  applicant: { first_name: string; last_name: string; age: number | null; location: string | null }
}

// ── Constants ─────────────────────────────────────────────────────────────────

const PAGE_SIZE = 10

const STATUS_STYLES: Record<string, string> = {
  DRAFT:     'bg-gray-100 text-gray-600',
  OPEN:      'bg-green-100 text-green-700',
  REVIEWING: 'bg-amber-100 text-amber-700',
  CLOSED:    'bg-red-100 text-red-600',
}

const TRANSITION_LABEL: Record<string, string> = {
  DRAFT:     'Open registration',
  OPEN:      'Close registration',
  REVIEWING: 'Finalize & close',
}

const TRANSITION_CONFIRM: Record<string, string> = {
  DRAFT:     'This will open registration. Volunteers will be able to apply.',
  OPEN:      'This will close registration. No new applications will be accepted.',
  REVIEWING: 'This will finalize the festival. This action cannot be undone.',
}

const NEXT_STATUS: Record<string, string> = {
  DRAFT:     'OPEN',
  OPEN:      'REVIEWING',
  REVIEWING: 'CLOSED',
}

const APP_STATUS_STYLES: Record<string, string> = {
  PENDING:  'bg-gray-100 text-gray-500',
  ACCEPTED: 'bg-green-100 text-green-700',
  REJECTED: 'bg-red-100 text-red-500',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (d: string) =>
  new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

const fmtFull = (d: string) =>
  new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

function daysUntil(dateStr: string) {
  const diff = Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000)
  if (diff < 0) return `${Math.abs(diff)} days ago`
  if (diff === 0) return 'Today'
  return `In ${diff} day${diff === 1 ? '' : 's'}`
}

// ── Sidebar nav ───────────────────────────────────────────────────────────────

type Section = 'overview' | 'applications'

const NAV_ITEMS: { id: string; label: string; future?: boolean }[] = [
  { id: 'overview',     label: 'Overview' },
  { id: 'applications', label: 'Applications' },
  { id: 'schedule',    label: 'Schedule',  future: true },
  { id: 'messaging',   label: 'Messaging', future: true },
]

// ── Stat card ─────────────────────────────────────────────────────────────────

function StatCard({ label, value, sub, accent }: { label: string; value: string | number; sub?: string; accent?: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <p className="text-xs font-medium text-gray-400 mb-1">{label}</p>
      <p className={`text-2xl font-bold ${accent ?? 'text-gray-900'}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
  )
}

// ── Application bar ───────────────────────────────────────────────────────────

function AppBar({ apps }: { apps: ApplicationAdmin[] }) {
  const total = apps.length
  if (total === 0) return null
  const accepted = apps.filter(a => a.status === 'ACCEPTED').length
  const rejected = apps.filter(a => a.status === 'REJECTED').length
  const pending  = total - accepted - rejected
  return (
    <div className="space-y-1.5">
      <div className="flex h-2 rounded-full overflow-hidden bg-gray-100 gap-px">
        {accepted > 0 && <div className="bg-green-500" style={{ width: `${(accepted / total) * 100}%` }} />}
        {pending  > 0 && <div className="bg-gray-300" style={{ width: `${(pending  / total) * 100}%` }} />}
        {rejected > 0 && <div className="bg-red-400"  style={{ width: `${(rejected / total) * 100}%` }} />}
      </div>
      <div className="flex gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500 inline-block" />{accepted} accepted</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-300 inline-block" />{pending} pending</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400 inline-block" />{rejected} rejected</span>
      </div>
    </div>
  )
}

// ── Edit helpers ──────────────────────────────────────────────────────────────

function EditField({ label, name, defaultValue, type = 'text', className = '' }: {
  label: string; name: string; defaultValue: string; type?: string; className?: string
}) {
  return (
    <div className={className}>
      <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
      <input name={name} type={type} defaultValue={defaultValue} required
        className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
      <p className="text-sm text-gray-800">{value}</p>
    </div>
  )
}

// ── Overview section ──────────────────────────────────────────────────────────

function OverviewSection({
  festival, apps, onUpdated, onTransitioned,
}: {
  festival: Festival
  apps: ApplicationAdmin[]
  onUpdated: (f: Festival) => void
  onTransitioned: (f: Festival) => void
}) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')

  const canEdit = festival.status === 'DRAFT'
  const nextStatus = NEXT_STATUS[festival.status]
  const showApps = apps.length > 0

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaving(true); setError('')
    const form = new FormData(e.currentTarget)
    try {
      const updated = await api.updateFestival(festival.id, {
        name:        form.get('name') as string,
        description: form.get('description') as string,
        location:    form.get('location') as string,
        start_date:  form.get('start_date') as string,
        end_date:    form.get('end_date') as string,
      })
      onUpdated(updated); setEditing(false)
    } catch (err: any) {
      setError(err.detail ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  async function doTransition() {
    setConfirming(false); setTransitioning(true)
    try {
      onTransitioned(await api.transitionFestival(festival.id, nextStatus))
    } finally {
      setTransitioning(false)
    }
  }

  return (
    <div className="space-y-8">

      {/* Header: status + transition */}
      <div className="flex items-center gap-3">
        <span className={`text-sm font-medium px-3 py-1 rounded-full ${STATUS_STYLES[festival.status]}`}>
          {festival.status}
        </span>
        {nextStatus && (
          <button onClick={() => setConfirming(true)} disabled={transitioning}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors disabled:opacity-50">
            {transitioning ? '…' : TRANSITION_LABEL[festival.status]}
          </button>
        )}
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard
          label="Applications"
          value={apps.length}
          sub={festival.status === 'DRAFT' ? 'Opens with registration' : undefined}
        />
        <StatCard
          label="Start date"
          value={fmt(festival.start_date)}
          sub={daysUntil(festival.start_date)}
        />
        <StatCard
          label="End date"
          value={fmt(festival.end_date)}
        />
        <StatCard
          label="Duration"
          value={`${Math.ceil((new Date(festival.end_date).getTime() - new Date(festival.start_date).getTime()) / 86_400_000) + 1}d`}
          sub={festival.location}
        />
      </div>

      {/* Application breakdown bar */}
      {showApps && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          <p className="text-xs font-medium text-gray-400">Application breakdown</p>
          <AppBar apps={apps} />
        </div>
      )}

      {/* Festival details */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Details</p>
          {canEdit && !editing && (
            <button onClick={() => setEditing(true)}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
              Edit
            </button>
          )}
        </div>

        {editing ? (
          <form onSubmit={handleSave} className="space-y-4">
            <EditField label="Name"     name="name"     defaultValue={festival.name} />
            <EditField label="Location" name="location" defaultValue={festival.location} />
            <div className="flex gap-3">
              <EditField label="Start date" name="start_date" type="date" defaultValue={festival.start_date} className="flex-1" />
              <EditField label="End date"   name="end_date"   type="date" defaultValue={festival.end_date}   className="flex-1" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Description</label>
              <textarea name="description" defaultValue={festival.description} required rows={4}
                className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex gap-3">
              <button type="button" onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-50 transition-colors">
                Cancel
              </button>
              <button type="submit" disabled={saving}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-2 gap-x-8 gap-y-4">
            <InfoRow label="Name"       value={festival.name} />
            <InfoRow label="Location"   value={festival.location} />
            <InfoRow label="Start"      value={fmtFull(festival.start_date)} />
            <InfoRow label="End"        value={fmtFull(festival.end_date)} />
            <div className="col-span-2">
              <InfoRow label="Description" value={festival.description} />
            </div>
          </div>
        )}
      </div>

      {confirming && (
        <ConfirmModal
          title={TRANSITION_LABEL[festival.status]}
          message={TRANSITION_CONFIRM[festival.status] ?? 'Are you sure?'}
          confirmLabel={TRANSITION_LABEL[festival.status]}
          onConfirm={doTransition}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  )
}

// ── Applications section ──────────────────────────────────────────────────────

function ApplicationsSection({ festival, apps, onReviewed }: {
  festival: Festival
  apps: ApplicationAdmin[]
  onReviewed: (updated: ApplicationAdmin) => void
}) {
  const [page, setPage] = useState(0)
  const canReview = festival.status === 'REVIEWING'
  const canView = ['OPEN', 'REVIEWING', 'CLOSED'].includes(festival.status)

  // Reset to page 0 when apps change
  useEffect(() => { setPage(0) }, [apps.length])

  if (!canView) {
    return <p className="text-gray-400 text-sm">Applications will appear here once registration is open.</p>
  }

  const totalPages = Math.ceil(apps.length / PAGE_SIZE)
  const slice = apps.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const offset = page * PAGE_SIZE

  async function handleReview(appId: number, status: 'ACCEPTED' | 'REJECTED') {
    const updated = await api.reviewApplication(festival.id, appId, status)
    onReviewed({ ...updated, applicant: apps.find(a => a.id === appId)!.applicant })
  }

  return (
    <div className="space-y-4">
      {/* Summary + hint */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">
          {apps.length} application{apps.length !== 1 ? 's' : ''}
          {totalPages > 1 && ` · page ${page + 1} of ${totalPages}`}
        </p>
        {!canReview && festival.status === 'OPEN' && (
          <p className="text-xs text-gray-400">Close registration to accept or reject.</p>
        )}
      </div>

      {apps.length === 0 ? (
        <p className="text-gray-400 text-sm">No applications yet.</p>
      ) : (
        <>
          {/* Table */}
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 w-10">#</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">Applicant</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">Applied</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">Status</th>
                  {canReview && <th className="px-4 py-2.5 w-32" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {slice.map((app, i) => (
                  <tr key={app.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-xs text-gray-300 tabular-nums">{offset + i + 1}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">{app.applicant.first_name} {app.applicant.last_name}</p>
                      <p className="text-xs text-gray-400">
                        {app.applicant.age != null ? `${app.applicant.age} y/o` : ''}
                        {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
                        {app.applicant.location ?? ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-400 hidden sm:table-cell">{fmt(app.applied_at)}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium px-2 py-1 rounded-full ${APP_STATUS_STYLES[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
                        {app.status}
                      </span>
                    </td>
                    {canReview && (
                      <td className="px-4 py-3">
                        {app.status === 'PENDING' && (
                          <div className="flex gap-2">
                            <button onClick={() => handleReview(app.id, 'ACCEPTED')}
                              className="px-2.5 py-1 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 transition-colors">
                              Accept
                            </button>
                            <button onClick={() => handleReview(app.id, 'REJECTED')}
                              className="px-2.5 py-1 rounded-lg border border-red-300 text-red-600 text-xs font-medium hover:bg-red-50 transition-colors">
                              Reject
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-xs text-gray-400">
                {offset + 1}–{Math.min(offset + PAGE_SIZE, apps.length)} of {apps.length}
              </span>
              <div className="flex gap-2">
                <button onClick={() => setPage(p => p - 1)} disabled={page === 0}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 text-xs hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  ← Prev
                </button>
                <button onClick={() => setPage(p => p + 1)} disabled={page >= totalPages - 1}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 text-xs hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  Next →
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FestivalAdmin() {
  const { id } = useParams<{ id: string }>()
  const [festival, setFestival] = useState<Festival | null>(null)
  const [apps, setApps] = useState<ApplicationAdmin[]>([])
  const [loading, setLoading] = useState(true)
  const [section, setSection] = useState<Section>('overview')

  const canViewApps = (f: Festival) => ['OPEN', 'REVIEWING', 'CLOSED'].includes(f.status)

  useEffect(() => {
    api.getFestival(Number(id))
      .then(f => {
        setFestival(f)
        if (canViewApps(f)) {
          api.festivalApplications(f.id).then(setApps)
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [id])

  // Refetch apps when status transitions into a viewable state
  function handleTransitioned(f: Festival) {
    setFestival(f)
    if (canViewApps(f)) {
      api.festivalApplications(f.id).then(setApps)
    }
  }

  function handleReviewed(updated: ApplicationAdmin) {
    setApps(prev => prev.map(a => a.id === updated.id ? updated : a))
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <p className="text-gray-400 text-sm">Loading…</p>
      </div>
    )
  }

  if (!festival) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <p className="text-gray-500 text-sm">Festival not found.</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center gap-4">
        <Link to="/dashboard" className="text-sm text-gray-400 hover:text-gray-700 transition-colors">
          ← My festivals
        </Link>
        <span className="text-gray-300">/</span>
        <h1 className="text-sm font-semibold text-gray-900 truncate">{festival.name}</h1>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-52 bg-white border-r border-gray-200 flex-shrink-0 py-4">
          <nav className="space-y-0.5 px-2">
            {NAV_ITEMS.map(item => (
              <button
                key={item.id}
                onClick={() => !item.future && setSection(item.id as Section)}
                disabled={item.future}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                  item.future
                    ? 'text-gray-300 cursor-not-allowed'
                    : section === item.id
                    ? 'bg-indigo-50 text-indigo-700 font-medium'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {item.label}
                {item.id === 'applications' && apps.length > 0 && (
                  <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">{apps.length}</span>
                )}
                {item.future && <span className="ml-2 text-xs text-gray-300">soon</span>}
              </button>
            ))}
          </nav>
        </aside>

        <main className="flex-1 overflow-y-auto p-8">
          <div className="max-w-2xl">
            {section === 'overview' && (
              <OverviewSection
                festival={festival}
                apps={apps}
                onUpdated={setFestival}
                onTransitioned={handleTransitioned}
              />
            )}
            {section === 'applications' && (
              <ApplicationsSection
                festival={festival}
                apps={apps}
                onReviewed={handleReviewed}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
