import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { api, getUser, onMutation } from '../lib/api'
import { priorEditionsLabel } from './schedule/utils'
import ConfirmModal from '../components/ConfirmModal'
import UserMenu from '../components/UserMenu'
import PanelShell from '../components/PanelShell'
import ScheduleSection from './schedule/ScheduleSection'
import MovePicker from './schedule/MovePicker'
import { formatDay, formatTime, toISODate } from './schedule/utils'
import type { ApplicationAdmin, ApplicationDetail, Ban, Festival, FestivalForm, FestivalTeam, FormQuestion, Series, SeriesRule, SeriesVolunteer, SeriesVolunteerDetail, Shift, TeamMember, TeamRequirement, UndoState, VolunteerShift } from '../lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

type Confirm = { title: string; message: string; label: string; onConfirm: () => Promise<void> }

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

type Section = 'overview' | 'applications' | 'volunteers' | 'bans' | 'teams' | 'form' | 'schedule' | 'rules'

const NAV_ITEMS: { id: string; label: string; future?: boolean; organizerOnly?: boolean }[] = [
  { id: 'overview',     label: 'Overview' },
  { id: 'form',         label: 'Application form' },
  { id: 'teams',        label: 'Teams' },
  { id: 'applications', label: 'Applications' },
  { id: 'volunteers',   label: 'Volunteers' },
  { id: 'bans',         label: 'Bans' },
  { id: 'schedule',     label: 'Schedule' },
  { id: 'rules',        label: 'Series rules', organizerOnly: true },
  { id: 'messaging',    label: 'Messaging', future: true },
]

// ── Festival switcher ─────────────────────────────────────────────────────────

const SWITCHER_LIMIT = 3

function FestivalSwitcher({ currentId, currentName }: { currentId: number; currentName: string }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<{ series: Series[]; coAdmin: Festival[] } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  // ponytail: click-outside copied from UserMenu — extract a hook if a third dropdown shows up
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  function toggle() {
    setOpen(o => !o)
    if (!data) {
      Promise.all([api.listSeries(), api.coAdminFestivals()])
        .then(([series, coAdmin]) => setData({ series, coAdmin }))
        .catch(() => setData({ series: [], coAdmin: [] }))
    }
  }

  // Editions arrive newest-first; keep the top 3 plus the open one if it fell off.
  function recent<T extends { id: number }>(items: T[]) {
    const top = items.slice(0, SWITCHER_LIMIT)
    const current = items.find(i => i.id === currentId)
    return current && !top.includes(current) ? [...top, current] : top
  }

  const groups = data
    ? [
        ...data.series.map(s => ({ label: s.name, items: recent(s.editions) })),
        ...(data.coAdmin.length > 0 ? [{ label: 'Co-admin', items: recent(data.coAdmin) }] : []),
      ].filter(g => g.items.length > 0)
    : []

  return (
    <div className="relative min-w-0" ref={ref}>
      <button
        onClick={toggle}
        className="flex items-center gap-1 min-w-0 text-gray-500 hover:text-gray-800 transition-colors"
      >
        <span className="truncate max-w-[200px]">{currentName}</span>
        <span className="text-xs text-gray-400 shrink-0">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="absolute left-0 mt-1 w-72 max-h-80 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg py-1 z-50">
          {!data ? (
            <p className="px-4 py-2.5 text-sm text-gray-400">Loading…</p>
          ) : groups.length === 0 ? (
            <p className="px-4 py-2.5 text-sm text-gray-400">No other festivals.</p>
          ) : (
            groups.map(group => (
              <div key={group.label}>
                <p className="px-4 pt-2 pb-1 text-xs font-semibold text-gray-400 uppercase tracking-wide">
                  {group.label}
                </p>
                {group.items.map(item => {
                  const row = (
                    <>
                      <span className="truncate">{item.name}</span>
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${STATUS_STYLES[item.status] ?? 'bg-gray-100 text-gray-500'}`}>
                        {item.status}
                      </span>
                    </>
                  )
                  return item.id === currentId ? (
                    <p key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm bg-indigo-50 text-indigo-700 font-medium">
                      {row}
                    </p>
                  ) : (
                    <Link
                      key={item.id}
                      to={`/festivals/${item.id}`}
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                    >
                      {row}
                    </Link>
                  )
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ── Stat card ─────────────────────────────────────────────────────────────────

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <p className="text-xs font-medium text-gray-400 mb-1">{label}</p>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
  )
}

// ── Application bar ───────────────────────────────────────────────────────────

function AppBar({ apps }: { apps: ApplicationAdmin[] }) {
  const total     = apps.length
  if (total === 0) return null
  const accepted  = apps.filter(a => a.status === 'ACCEPTED').length
  const rejected  = apps.filter(a => a.status === 'REJECTED').length
  const withdrawn = apps.filter(a => a.status === 'WITHDRAWN').length
  const pending   = total - accepted - rejected - withdrawn
  return (
    <div className="space-y-1.5">
      <div className="flex h-2 rounded-full overflow-hidden bg-gray-100 gap-px">
        {accepted  > 0 && <div className="bg-green-500"  style={{ width: `${(accepted  / total) * 100}%` }} />}
        {pending   > 0 && <div className="bg-gray-300"   style={{ width: `${(pending   / total) * 100}%` }} />}
        {rejected  > 0 && <div className="bg-red-400"    style={{ width: `${(rejected  / total) * 100}%` }} />}
        {withdrawn > 0 && <div className="bg-yellow-300" style={{ width: `${(withdrawn / total) * 100}%` }} />}
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500  inline-block" />{accepted} accepted</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-300   inline-block" />{pending} pending</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400    inline-block" />{rejected} rejected</span>
        {withdrawn > 0 && (
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-300 inline-block" />{withdrawn} withdrawn</span>
        )}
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

// ── Ban modal ─────────────────────────────────────────────────────────────────

function BanModal({ name, onConfirm, onCancel }: {
  name: string
  onConfirm: (reason: string) => Promise<void>
  onCancel: () => void
}) {
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { ref.current?.focus() }, [])

  async function handleSubmit() {
    if (!reason.trim() || loading) return
    setLoading(true)
    setError('')
    try {
      await onConfirm(reason.trim())
    } catch (err: any) {
      setError(err?.detail ?? 'Failed to ban user.')
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <h2 className="text-lg font-bold text-gray-900">Ban {name}</h2>
        <p className="text-sm text-gray-600">
          This user will be banned from all editions of this festival series. They will not be notified.
        </p>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-gray-500">Reason (required)</label>
          <textarea
            ref={ref}
            value={reason}
            onChange={e => { setReason(e.target.value); setError('') }}
            rows={3}
            placeholder="e.g. No-show at previous edition without notice"
            className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        <div className="flex gap-3 pt-1">
          <button onClick={onCancel} disabled={loading}
            className="flex-1 rounded-xl border border-gray-300 text-gray-700 py-2.5 text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40">
            Cancel
          </button>
          <button onClick={handleSubmit} disabled={!reason.trim() || loading}
            className="flex-1 rounded-xl bg-red-600 text-white py-2.5 text-sm font-medium hover:bg-red-700 transition-colors disabled:opacity-40">
            {loading ? 'Banning…' : 'Ban'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Team card ─────────────────────────────────────────────────────────────────

function TeamCard({
  festivalId, team, isOrganizer, accessCode, currentUserId,
  onTeamChange, onAccessCodeChange, onFestivalChange, onConfirm,
}: {
  festivalId: number
  team: TeamMember[]
  isOrganizer: boolean
  accessCode: string
  currentUserId: number
  onTeamChange: (t: TeamMember[]) => void
  onAccessCodeChange: (code: string) => void
  onFestivalChange: (f: Festival) => void
  onConfirm: (c: Confirm) => void
}) {
  const [copied, setCopied] = useState(false)

  function handleCopy() {
    navigator.clipboard.writeText(accessCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  function handleRotate() {
    onConfirm({
      title: 'Rotate access code',
      message: 'This will invalidate the current code. Anyone with the old code will no longer be able to join.',
      label: 'Rotate',
      onConfirm: async () => {
        const { access_code } = await api.rotateCode(festivalId)
        onAccessCodeChange(access_code)
      },
    })
  }

  function handleKick(member: TeamMember) {
    onConfirm({
      title: 'Remove co-admin',
      message: `Remove ${member.first_name} ${member.last_name} from the team? They will lose access to this festival.`,
      label: 'Remove',
      onConfirm: async () => {
        await api.kickCoAdmin(festivalId, member.user_id)
        onTeamChange(team.filter(m => m.user_id !== member.user_id))
      },
    })
  }

  function handleTransfer(member: TeamMember) {
    onConfirm({
      title: 'Transfer ownership',
      message: `Make ${member.first_name} ${member.last_name} the new organizer? You will become a co-admin.`,
      label: 'Transfer',
      onConfirm: async () => {
        const updated = await api.transferOwnership(festivalId, member.user_id)
        onFestivalChange(updated)
        const newTeam: TeamMember[] = team.map(m => {
          if (m.user_id === member.user_id) return { ...m, role: 'ORGANIZER' as const }
          if (m.user_id === currentUserId)   return { ...m, role: 'CO_ADMIN' as const }
          return m
        })
        onTeamChange(newTeam)
      },
    })
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
      <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Team</p>

      <ul className="divide-y divide-gray-100">
        {team.map(member => {
          const isMe = member.user_id === currentUserId
          const isOwner = member.role === 'ORGANIZER'
          return (
            <li key={member.user_id} className="flex items-center justify-between py-2.5 gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-medium text-gray-900">
                    {member.first_name} {member.last_name}
                  </p>
                  {isOwner && (
                    <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">Owner</span>
                  )}
                  {isMe && (
                    <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">You</span>
                  )}
                </div>
                {member.location && <p className="text-xs text-gray-400 truncate">{member.location}</p>}
              </div>

              {isOrganizer && !isMe && !isOwner && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleTransfer(member)}
                    className="text-xs text-indigo-600 hover:text-indigo-800 font-medium transition-colors"
                  >
                    Make owner
                  </button>
                  <button
                    onClick={() => handleKick(member)}
                    className="text-xs text-red-500 hover:text-red-700 font-medium transition-colors"
                  >
                    Remove
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {isOrganizer && accessCode && (
        <div className="pt-3 border-t border-gray-100 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-sm tracking-widest text-gray-500">{accessCode}</span>
            <div className="flex items-center gap-3">
              <button onClick={handleCopy}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button onClick={handleRotate}
                className="text-xs font-medium text-gray-400 hover:text-gray-700 transition-colors">
                Rotate
              </button>
            </div>
          </div>
          <p className="text-xs text-gray-400">Share this code with anyone you want to add as co-admin.</p>
        </div>
      )}
    </div>
  )
}

// ── Overview section ──────────────────────────────────────────────────────────

function OverviewSection({
  festival, apps, isOrganizer, accessCode, team, currentUserId,
  onUpdated, onTransitioned, onTeamChange, onAccessCodeChange,
}: {
  festival: Festival
  apps: ApplicationAdmin[]
  isOrganizer: boolean
  accessCode: string
  team: TeamMember[]
  currentUserId: number
  onUpdated: (f: Festival) => void
  onTransitioned: (f: Festival) => void
  onTeamChange: (t: TeamMember[]) => void
  onAccessCodeChange: (code: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [error, setError] = useState('')

  const canEdit = isOrganizer && festival.status === 'DRAFT'
  const nextStatus = isOrganizer ? NEXT_STATUS[festival.status] : undefined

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
    onTransitioned(await api.transitionFestival(festival.id, nextStatus!))
    setConfirm(null)
  }

  return (
    <div className="space-y-8">

      {/* Status + transition */}
      <div className="flex items-center gap-3">
        <span className={`text-sm font-medium px-3 py-1 rounded-full ${STATUS_STYLES[festival.status]}`}>
          {festival.status}
        </span>
        {nextStatus && (
          <button onClick={() => setConfirm({
            title: TRANSITION_LABEL[festival.status],
            message: TRANSITION_CONFIRM[festival.status] ?? 'Are you sure?',
            label: TRANSITION_LABEL[festival.status],
            onConfirm: doTransition,
          })}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
            {TRANSITION_LABEL[festival.status]}
          </button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Applications" value={apps.length}
          sub={festival.status === 'DRAFT' ? 'Opens with registration' : undefined} />
        <StatCard label="Start date" value={fmt(festival.start_date)} sub={daysUntil(festival.start_date)} />
        <StatCard label="End date"   value={fmt(festival.end_date)} />
        <StatCard
          label="Duration"
          value={`${Math.ceil((new Date(festival.end_date).getTime() - new Date(festival.start_date).getTime()) / 86_400_000) + 1}d`}
          sub={festival.location}
        />
      </div>

      {/* Application breakdown */}
      {apps.length > 0 && (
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

      {/* Team */}
      <TeamCard
        festivalId={festival.id}
        team={team}
        isOrganizer={isOrganizer}
        accessCode={accessCode}
        currentUserId={currentUserId}
        onTeamChange={onTeamChange}
        onAccessCodeChange={onAccessCodeChange}
        onFestivalChange={onUpdated}
        onConfirm={c => setConfirm(c)}
      />

      {confirm && (
        <ConfirmModal
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.label}
          onConfirm={async () => { await confirm.onConfirm(); setConfirm(null) }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}

// ── Application detail modal ──────────────────────────────────────────────────

function ApplicationDetailModal({ festivalId, app, onClose }: {
  festivalId: number
  app: ApplicationAdmin
  onClose: () => void
}) {
  const [detail, setDetail] = useState<ApplicationDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.getApplicationDetail(festivalId, app.id)
      .then(setDetail)
      .finally(() => setLoading(false))
  }, [festivalId, app.id])

  const name = `${app.applicant.first_name} ${app.applicant.last_name}`

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90dvh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="font-semibold text-gray-900">{name}</h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {app.applicant.age != null ? `${app.applicant.age} y/o` : ''}
              {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
              {app.applicant.location ?? ''}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {loading && <p className="text-sm text-gray-400">Loading…</p>}

          {detail && (
            <>
              {/* Status & history */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                  detail.status === 'ACCEPTED' ? 'bg-green-100 text-green-700'
                  : detail.status === 'REJECTED' ? 'bg-red-100 text-red-500'
                  : 'bg-gray-100 text-gray-600'
                }`}>{detail.status}</span>
                {detail.is_banned && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded bg-red-100 text-red-600">Banned</span>
                )}
                {detail.prior_accepted_count > 0 && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                    Returning · {detail.prior_accepted_count}×
                  </span>
                )}
              </div>

              {detail.prior_accepted_festivals.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-400 mb-1">Previous editions</p>
                  <div className="flex flex-wrap gap-1.5">
                    {detail.prior_accepted_festivals.map(name => (
                      <span key={name} className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">{name}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* Team choices */}
              {detail.team_choices.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-400 mb-1.5">Team preferences</p>
                  <div className="flex flex-col gap-1">
                    {detail.team_choices.sort((a, b) => a.order - b.order).map(tc => (
                      <div key={tc.team_id} className="flex items-center gap-2 text-sm">
                        <span className="text-xs text-gray-400 w-6 text-right">{tc.order + 1}.</span>
                        <span className="text-gray-800">{tc.team_name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Teammate preference */}
              {detail.teammate_preference && (
                <div>
                  <p className="text-xs font-medium text-gray-400 mb-1">Teammate preference</p>
                  <p className="text-sm text-gray-800 italic">"{detail.teammate_preference}"</p>
                </div>
              )}

              {/* Answers */}
              {detail.answers.length > 0 ? (
                <div>
                  <p className="text-xs font-medium text-gray-400 mb-2">Application answers</p>
                  <dl className="space-y-3">
                    {detail.answers.map(a => (
                      <div key={a.question_id} className="border-l-2 border-gray-100 pl-3">
                        <dt className="text-xs font-medium text-gray-500">{a.question_text}</dt>
                        <dd className="text-sm text-gray-800 mt-0.5">
                          {a.answer || <em className="text-gray-400">No answer</em>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-gray-400">No answers submitted.</p>
              )}

              <p className="text-xs text-gray-400 border-t border-gray-100 pt-3">Applied {new Date(detail.applied_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Review board ──────────────────────────────────────────────────────────────

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th']

function CapacityGauge({ accepted, capacity }: { accepted: number; capacity: number }) {
  const limited = capacity > 0
  const pct = limited ? Math.min((accepted / capacity) * 100, 100) : 0
  const slotsLeft = limited ? Math.max(capacity - accepted, 0) : null
  return (
    <div className="flex items-center gap-2">
      {limited && (
        <div className="w-20 h-1.5 bg-gray-100 rounded-full overflow-hidden">
          <div className={`h-full rounded-full transition-all ${pct >= 100 ? 'bg-red-500' : 'bg-green-500'}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="text-xs text-gray-500">
        {accepted} accepted{limited && ` · ${slotsLeft === 0 ? 'Full' : `${slotsLeft} left`}`}
      </p>
    </div>
  )
}

function ReviewBoard({
  festival, apps, festivalTeams, isOrganizer,
  onReviewed, onBanned, onUnbanned,
}: {
  festival: Festival
  apps: ApplicationAdmin[]
  festivalTeams: FestivalTeam[]
  isOrganizer: boolean
  onReviewed: (updated: ApplicationAdmin) => void
  onBanned: (ban: Ban, userId: number) => void
  onUnbanned: (userId: number) => void
}) {
  const [pendingOnly, setPendingOnly] = useState(true)
  const [acceptingAll, setAcceptingAll] = useState<number | null>(null)
  const [banTarget, setBanTarget] = useState<{ appId: number; userId: number; name: string } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [detailApp, setDetailApp] = useState<ApplicationAdmin | null>(null)

  async function handleReview(app: ApplicationAdmin, status: 'ACCEPTED' | 'REJECTED') {
    const updated = await api.reviewApplication(festival.id, app.id, status)
    onReviewed({ ...app, status: updated.status })
  }

  async function handleAcceptAll(teamId: number, pending: ApplicationAdmin[]) {
    setAcceptingAll(teamId)
    try {
      for (const app of pending) {
        const updated = await api.reviewApplication(festival.id, app.id, 'ACCEPTED')
        onReviewed({ ...app, status: updated.status })
      }
    } finally {
      setAcceptingAll(null)
    }
  }

  async function handleBan(reason: string) {
    if (!banTarget) return
    const ban = await api.banUser(festival.id, banTarget.userId, reason)
    onBanned(ban, banTarget.userId)
    setBanTarget(null)
  }

  function handleUnban(app: ApplicationAdmin) {
    setConfirm({
      title: 'Unban user',
      message: `Remove the ban on ${app.applicant.first_name} ${app.applicant.last_name}? They will be able to join future editions of this festival series.`,
      label: 'Unban',
      onConfirm: async () => {
        await api.unbanUser(festival.id, app.applicant_id)
        onUnbanned(app.applicant_id)
        setConfirm(null)
      },
    })
  }

  const teamIds = new Set(festivalTeams.map(t => t.id))

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">{apps.length} application{apps.length !== 1 ? 's' : ''}</p>
        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5 text-xs">
          <button
            onClick={() => setPendingOnly(true)}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${pendingOnly ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            Pending
          </button>
          <button
            onClick={() => setPendingOnly(false)}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${!pendingOnly ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            All
          </button>
        </div>
      </div>

      {festivalTeams.map(team => {
        const allTeamApps = apps.filter(a => a.team_choices.some(tc => tc.team_id === team.id))
        const pendingApps = allTeamApps.filter(a => a.status === 'PENDING' && !a.is_banned)
        const teamApps = (pendingOnly ? pendingApps : allTeamApps)
          .sort((a, b) => {
            const oA = a.team_choices.find(tc => tc.team_id === team.id)!.order
            const oB = b.team_choices.find(tc => tc.team_id === team.id)!.order
            return oA - oB
          })
        const accepted = allTeamApps.filter(a => a.status === 'ACCEPTED').length
        const isAcceptingAll = acceptingAll === team.id

        return (
          <div key={team.id} className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="font-semibold text-gray-900">{team.name}</h3>
              <div className="flex items-center gap-3">
                {isOrganizer && pendingApps.length > 0 && (
                  <button
                    onClick={() => handleAcceptAll(team.id, pendingApps)}
                    disabled={isAcceptingAll}
                    className="text-xs font-medium text-green-700 hover:text-green-900 transition-colors disabled:opacity-50"
                  >
                    {isAcceptingAll ? 'Accepting…' : `Accept all pending (${pendingApps.length})`}
                  </button>
                )}
                <CapacityGauge accepted={accepted} capacity={team.capacity} />
              </div>
            </div>

            {teamApps.length === 0 ? (
              <p className="text-sm text-gray-400 pl-1">No {pendingOnly ? 'pending ' : ''}applications for this team.</p>
            ) : (
              <div className="border border-gray-200 rounded-xl overflow-hidden">
                {teamApps.map(app => {
                  const thisChoice = app.team_choices.find(tc => tc.team_id === team.id)!
                  const otherChoices = app.team_choices.filter(tc => tc.team_id !== team.id)
                  const veteran = priorEditionsLabel(app.prior_accepted_count)
                  return (
                    <div key={app.id} className={`px-4 py-3 border-b border-gray-100 last:border-0 transition-colors ${app.is_banned ? 'bg-red-50/40' : 'hover:bg-gray-50'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-medium text-gray-900">
                              {app.applicant.first_name} {app.applicant.last_name}
                            </p>
                            <span className={`text-xs font-medium px-1.5 py-0.5 rounded-full ${thisChoice.order === 0 ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-100 text-gray-600'}`}>
                              {ORDINAL[thisChoice.order] ?? `${thisChoice.order + 1}th`} choice
                            </span>
                            {veteran && (
                              <span
                                className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-green-100 text-green-700"
                                title={`${app.prior_accepted_count} previous editions of this series`}
                              >
                                {veteran}
                              </span>
                            )}
                            {app.is_banned && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">Banned</span>}
                            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${APP_STATUS_STYLES[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
                              {app.status}
                            </span>
                          </div>
                          <p className="text-xs text-gray-400 mt-0.5">
                            {app.applicant.age != null ? `${app.applicant.age} y/o` : ''}
                            {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
                            {app.applicant.location ?? ''}
                          </p>
                          {otherChoices.length > 0 && (
                            <p className="text-xs text-gray-400 mt-1">
                              Also: {otherChoices.map(tc => `${tc.team_name} (${ORDINAL[tc.order] ?? `${tc.order + 1}th`})`).join(', ')}
                            </p>
                          )}
                          {app.teammate_preference && (
                            <p className="text-xs text-gray-400 mt-1 italic">"{app.teammate_preference}"</p>
                          )}
                        </div>
                        <div className="flex gap-2 flex-wrap justify-end shrink-0">
                          <button onClick={() => setDetailApp(app)}
                            className="px-2.5 py-1 rounded-lg border border-gray-200 text-gray-600 text-xs font-medium hover:bg-gray-50 transition-colors">
                            View
                          </button>
                          {isOrganizer && (
                            <>
                              {app.status === 'PENDING' && !app.is_banned && (
                                <>
                                  <button onClick={() => handleReview(app, 'ACCEPTED')}
                                    className="px-2.5 py-1 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 transition-colors">
                                    Accept
                                  </button>
                                  <button onClick={() => handleReview(app, 'REJECTED')}
                                    className="px-2.5 py-1 rounded-lg border border-red-300 text-red-600 text-xs font-medium hover:bg-red-50 transition-colors">
                                    Reject
                                  </button>
                                </>
                              )}
                              {app.is_banned ? (
                                <button onClick={() => handleUnban(app)}
                                  className="px-2.5 py-1 rounded-lg border border-gray-300 text-gray-500 text-xs font-medium hover:bg-gray-50 transition-colors">
                                  Unban
                                </button>
                              ) : (
                                <button onClick={() => setBanTarget({ appId: app.id, userId: app.applicant_id, name: `${app.applicant.first_name} ${app.applicant.last_name}` })}
                                  className="px-2.5 py-1 rounded-lg border border-red-200 text-red-500 text-xs font-medium hover:bg-red-50 transition-colors">
                                  Ban
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}

      {/* Edge case: apps with no valid team choices */}
      {(() => {
        const orphans = apps
          .filter(a => a.team_choices.length === 0 || !a.team_choices.some(tc => teamIds.has(tc.team_id)))
          .filter(a => !pendingOnly || a.status === 'PENDING')
        if (orphans.length === 0) return null
        return (
          <div className="space-y-3">
            <h3 className="font-semibold text-gray-500">No team preference</h3>
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              {orphans.map(app => (
                <div key={app.id} className="px-4 py-3 border-b border-gray-100 last:border-0 hover:bg-gray-50">
                  <p className="text-sm font-medium text-gray-900">{app.applicant.first_name} {app.applicant.last_name}</p>
                </div>
              ))}
            </div>
          </div>
        )
      })()}

      {banTarget && <BanModal name={banTarget.name} onConfirm={handleBan} onCancel={() => setBanTarget(null)} />}
      {confirm && <ConfirmModal title={confirm.title} message={confirm.message} confirmLabel={confirm.label} onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />}
      {detailApp && <ApplicationDetailModal festivalId={festival.id} app={detailApp} onClose={() => setDetailApp(null)} />}
    </div>
  )
}

// ── Applications section ──────────────────────────────────────────────────────

function ApplicationsSection({
  festival, apps, festivalTeams, isOrganizer, isAdmin, onReviewed, onBanned, onUnbanned,
}: {
  festival: Festival
  apps: ApplicationAdmin[]
  festivalTeams: FestivalTeam[]
  isOrganizer: boolean
  isAdmin: boolean
  onReviewed: (updated: ApplicationAdmin) => void
  onBanned: (ban: Ban, userId: number) => void
  onUnbanned: (userId: number) => void
}) {
  const [page, setPage] = useState(0)
  const [banTarget, setBanTarget] = useState<{ appId: number; userId: number; name: string } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [detailApp, setDetailApp] = useState<ApplicationAdmin | null>(null)

  const canView = ['OPEN', 'REVIEWING', 'CLOSED'].includes(festival.status)

  useEffect(() => { setPage(0) }, [apps.length])

  if (!canView) {
    return <p className="text-gray-400 text-sm">Applications will appear here once registration is open.</p>
  }

  if (festival.status === 'REVIEWING') {
    return (
      <ReviewBoard
        festival={festival}
        apps={apps}
        festivalTeams={festivalTeams}
        isOrganizer={isOrganizer}
        onReviewed={onReviewed}
        onBanned={onBanned}
        onUnbanned={onUnbanned}
      />
    )
  }

  const totalPages = Math.ceil(apps.length / PAGE_SIZE)
  const slice = apps.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const offset = page * PAGE_SIZE

  async function handleBan(reason: string) {
    if (!banTarget) return
    const ban = await api.banUser(festival.id, banTarget.userId, reason)
    onBanned(ban, banTarget.userId)
    setBanTarget(null)
  }

  function handleUnban(app: ApplicationAdmin) {
    setConfirm({
      title: 'Unban user',
      message: `Remove the ban on ${app.applicant.first_name} ${app.applicant.last_name}? They will be able to join future editions of this festival series.`,
      label: 'Unban',
      onConfirm: async () => {
        await api.unbanUser(festival.id, app.applicant_id)
        onUnbanned(app.applicant_id)
        setConfirm(null)
      },
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">
          {apps.length} application{apps.length !== 1 ? 's' : ''}
          {totalPages > 1 && ` · page ${page + 1} of ${totalPages}`}
        </p>
        {festival.status === 'OPEN' && (
          <p className="text-xs text-gray-400">Close registration to accept or reject.</p>
        )}
      </div>

      {apps.length === 0 ? (
        <p className="text-gray-400 text-sm">No applications yet.</p>
      ) : (
        <>
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 w-10">#</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">Applicant</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">Teams</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">Applied</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">Status</th>
                  <th className="px-4 py-2.5 w-40" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {slice.map((app, i) => (
                  <tr key={app.id} className={`hover:bg-gray-50 transition-colors ${app.is_banned ? 'bg-red-50/40' : ''}`}>
                    <td className="px-4 py-3 text-xs text-gray-300 tabular-nums">{offset + i + 1}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-gray-900">{app.applicant.first_name} {app.applicant.last_name}</p>
                        {priorEditionsLabel(app.prior_accepted_count) && (
                          <span
                            className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-green-100 text-green-700"
                            title={`${app.prior_accepted_count} previous editions of this series`}
                          >
                            {priorEditionsLabel(app.prior_accepted_count)}
                          </span>
                        )}
                        {app.is_banned && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">Banned</span>}
                      </div>
                      <p className="text-xs text-gray-400">
                        {app.applicant.age != null ? `${app.applicant.age} y/o` : ''}
                        {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
                        {app.applicant.location ?? ''}
                      </p>
                      {app.teammate_preference && (
                        <p className="text-xs text-gray-400 italic mt-0.5">"{app.teammate_preference}"</p>
                      )}
                    </td>
                    <td className="px-4 py-3 hidden sm:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {app.team_choices.map(tc => (
                          <span key={tc.team_id} className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                            {tc.team_name}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-400 hidden sm:table-cell">{fmt(app.applied_at)}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium px-2 py-1 rounded-full ${APP_STATUS_STYLES[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
                        {app.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2 flex-wrap justify-end">
                        <button onClick={() => setDetailApp(app)}
                          className="px-2.5 py-1 rounded-lg border border-gray-200 text-gray-600 text-xs font-medium hover:bg-gray-50 transition-colors">
                          View
                        </button>
                        {isAdmin && (
                          app.is_banned ? (
                            <button onClick={() => handleUnban(app)}
                              className="px-2.5 py-1 rounded-lg border border-gray-300 text-gray-500 text-xs font-medium hover:bg-gray-50 transition-colors">
                              Unban
                            </button>
                          ) : (
                            <button onClick={() => setBanTarget({ appId: app.id, userId: app.applicant_id, name: `${app.applicant.first_name} ${app.applicant.last_name}` })}
                              className="px-2.5 py-1 rounded-lg border border-red-200 text-red-500 text-xs font-medium hover:bg-red-50 transition-colors">
                              Ban
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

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

      {banTarget && <BanModal name={banTarget.name} onConfirm={handleBan} onCancel={() => setBanTarget(null)} />}
      {confirm && <ConfirmModal title={confirm.title} message={confirm.message} confirmLabel={confirm.label} onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />}
      {detailApp && <ApplicationDetailModal festivalId={festival.id} app={detailApp} onClose={() => setDetailApp(null)} />}
    </div>
  )
}

// ── Form section ──────────────────────────────────────────────────────────────

const QUESTION_TYPE_LABELS: Record<string, string> = {
  short_text: 'Short text',
  long_text:  'Long text',
  yes_no:     'Yes / No',
  select:     'Single choice',
  multi_select: 'Multiple choice',
}

const hasChoices = (type: string) => type === 'select' || type === 'multi_select'

function SortableQuestionRow({
  question, isAdmin, onEdit, onDelete,
}: {
  question: FormQuestion
  isAdmin: boolean
  onEdit: (q: FormQuestion, text: string, type: string, choices: string[], required: boolean) => Promise<void>
  onDelete: (q: FormQuestion) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: question.id })
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(question.text)
  const [type, setType] = useState(question.type)
  const [choicesRaw, setChoicesRaw] = useState(question.choices.join('\n'))
  const [required, setRequired] = useState(question.required)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { if (editing) inputRef.current?.focus() }, [editing])

  function cancelEdit() {
    setEditing(false)
    setText(question.text); setType(question.type)
    setChoicesRaw(question.choices.join('\n')); setRequired(question.required)
    setError('')
  }

  async function handleSave() {
    if (!text.trim()) return
    const choices = hasChoices(type) ? choicesRaw.split('\n').map(s => s.trim()).filter(Boolean) : []
    setSaving(true); setError('')
    try {
      await onEdit(question, text.trim(), type, choices, required)
      setEditing(false)
    } catch (err: any) {
      setError(err.detail ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }

  return (
    <div ref={setNodeRef} style={style} className="py-3 border-b border-gray-100 last:border-0">
      {editing ? (
        <div className="space-y-2">
          <input
            ref={inputRef}
            value={text}
            onChange={e => { setText(e.target.value); setError('') }}
            placeholder="Question text"
            className="w-full rounded-lg border border-indigo-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={type}
              onChange={e => setType(e.target.value as FormQuestion['type'])}
              className="rounded-lg border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {Object.entries(QUESTION_TYPE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={required} onChange={e => setRequired(e.target.checked)} className="rounded" />
              Required
            </label>
          </div>
          {hasChoices(type) && (
            <textarea
              value={choicesRaw}
              onChange={e => setChoicesRaw(e.target.value)}
              placeholder="One choice per line"
              rows={3}
              className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-3">
            <button onClick={handleSave} disabled={saving}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50">
              {saving ? '…' : 'Save'}
            </button>
            <button onClick={cancelEdit}
              className="text-xs font-medium text-gray-400 hover:text-gray-600">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          {isAdmin && (
            <button
              {...attributes} {...listeners}
              className="text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing touch-none p-1 mt-0.5"
              aria-label="Drag to reorder"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <circle cx="5" cy="4" r="1.5"/><circle cx="5" cy="8" r="1.5"/><circle cx="5" cy="12" r="1.5"/>
                <circle cx="11" cy="4" r="1.5"/><circle cx="11" cy="8" r="1.5"/><circle cx="11" cy="12" r="1.5"/>
              </svg>
            </button>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm text-gray-900">{question.text}</p>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xs text-gray-400">{QUESTION_TYPE_LABELS[question.type]}</span>
              {question.required && <span className="text-xs text-red-400">Required</span>}
              {hasChoices(question.type) && question.choices.length > 0 && (
                <span className="text-xs text-gray-400">— {question.choices.join(', ')}</span>
              )}
            </div>
          </div>
          {isAdmin && (
            <div className="flex items-center gap-3 shrink-0">
              <button onClick={() => setEditing(true)}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
                Edit
              </button>
              <button onClick={() => onDelete(question)}
                className="text-xs font-medium text-red-500 hover:text-red-700 transition-colors">
                Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function FormSection({ festivalId, festivalStatus, isAdmin, form }: {
  festivalId: number
  festivalStatus: string
  isAdmin: boolean
  form: FestivalForm | null
}) {
  const [questions, setQuestions] = useState<FormQuestion[]>(form?.questions ?? [])
  const [newText, setNewText] = useState('')
  const [newType, setNewType] = useState('short_text')
  const [newChoicesRaw, setNewChoicesRaw] = useState('')
  const [newRequired, setNewRequired] = useState(true)
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const [copyLoading, setCopyLoading] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const locked = festivalStatus !== 'DRAFT'

  useEffect(() => { setQuestions(form?.questions ?? []) }, [form])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
  )

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIndex = questions.findIndex(q => q.id === active.id)
    const newIndex = questions.findIndex(q => q.id === over.id)
    const reordered = arrayMove(questions, oldIndex, newIndex)
    setQuestions(reordered)
    try {
      const updated = await api.reorderQuestions(festivalId, reordered.map(q => q.id))
      setQuestions(updated)
    } catch {
      setQuestions(questions)
    }
  }

  async function handleAdd() {
    if (!newText.trim()) return
    const choices = hasChoices(newType) ? newChoicesRaw.split('\n').map(s => s.trim()).filter(Boolean) : []
    setAdding(true); setAddError('')
    try {
      const q = await api.createQuestion(festivalId, { text: newText.trim(), type: newType, choices, required: newRequired })
      setQuestions(prev => [...prev, q])
      setNewText(''); setNewType('short_text'); setNewChoicesRaw(''); setNewRequired(true)
    } catch (err: any) {
      setAddError(err.detail ?? 'Failed to add question')
    } finally {
      setAdding(false)
    }
  }

  async function handleEdit(q: FormQuestion, text: string, type: string, choices: string[], required: boolean) {
    const updated = await api.updateQuestion(festivalId, q.id, { text, type, choices, required })
    setQuestions(prev => prev.map(x => x.id === updated.id ? updated : x))
  }

  function handleDelete(q: FormQuestion) {
    setConfirm({
      title: 'Delete question',
      message: `Delete "${q.text}"? All existing answers will be lost.`,
      label: 'Delete',
      onConfirm: async () => {
        await api.deleteQuestion(festivalId, q.id)
        setQuestions(prev => prev.filter(x => x.id !== q.id))
        setConfirm(null)
      },
    })
  }

  async function handleCopy(overwrite = false) {
    setCopyLoading(true); setCopyError('')
    try {
      const qs = await api.copyQuestionsFromPrevious(festivalId, overwrite)
      setQuestions(qs)
    } catch (err: any) {
      if (err.detail?.includes('already has questions')) {
        setConfirm({
          title: 'Replace existing questions?',
          message: `This will replace all ${questions.length} existing question(s) with questions from the previous edition.`,
          label: 'Replace',
          onConfirm: async () => { setConfirm(null); await handleCopy(true) },
        })
      } else {
        setCopyError(err.detail ?? 'Failed to copy questions')
      }
    } finally {
      setCopyLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-gray-900">Application form</h2>
        <p className="text-sm text-gray-500 mt-0.5">Questions shown to volunteers when they apply.</p>
      </div>

      {locked && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-700">
          Form is locked — festival is {festivalStatus.toLowerCase()}.
        </div>
      )}

      {form?.previous_edition_name && !locked && isAdmin && (
        <div className="flex items-center justify-between bg-indigo-50 border border-indigo-200 rounded-lg px-4 py-3">
          <p className="text-sm text-indigo-700">
            Copy questions from <strong>{form.previous_edition_name}</strong>
          </p>
          <button
            onClick={() => handleCopy(false)}
            disabled={copyLoading}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50 shrink-0 ml-4"
          >
            {copyLoading ? '…' : 'Copy'}
          </button>
        </div>
      )}
      {copyError && <p className="text-sm text-red-600">{copyError}</p>}

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        {questions.length === 0 ? (
          <p className="text-sm text-gray-400 px-4 py-6 text-center">No questions yet.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={questions.map(q => q.id)} strategy={verticalListSortingStrategy}>
              <div className="px-4">
                {questions.map(q => (
                  <SortableQuestionRow
                    key={q.id}
                    question={q}
                    isAdmin={isAdmin && !locked}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {isAdmin && !locked && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          <p className="text-sm font-medium text-gray-700">Add question</p>
          <input
            value={newText}
            onChange={e => { setNewText(e.target.value); setAddError('') }}
            placeholder="Question text"
            onKeyDown={e => { if (e.key === 'Enter') handleAdd() }}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={newType}
              onChange={e => setNewType(e.target.value)}
              className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {Object.entries(QUESTION_TYPE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={newRequired} onChange={e => setNewRequired(e.target.checked)} className="rounded" />
              Required
            </label>
          </div>
          {hasChoices(newType) && (
            <textarea
              value={newChoicesRaw}
              onChange={e => setNewChoicesRaw(e.target.value)}
              placeholder="One choice per line"
              rows={3}
              className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          )}
          {addError && <p className="text-xs text-red-600">{addError}</p>}
          <button
            onClick={handleAdd}
            disabled={adding || !newText.trim()}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50 transition-colors"
          >
            {adding ? 'Adding…' : '+ Add question'}
          </button>
        </div>
      )}

      {confirm && <ConfirmModal title={confirm.title} message={confirm.message} confirmLabel={confirm.label} onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />}
    </div>
  )
}

// ── Teams section ─────────────────────────────────────────────────────────────

function SortableTeamRow({
  team, isAdmin, onEdit, onDelete,
}: {
  team: FestivalTeam
  isAdmin: boolean
  onEdit: (team: FestivalTeam, name: string, capacity: number, swapLocked: boolean) => Promise<void>
  onDelete: (team: FestivalTeam) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: team.id })
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(team.name)
  const [capacity, setCapacity] = useState(team.capacity)
  const [swapLocked, setSwapLocked] = useState(team.swap_locked)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { if (editing) inputRef.current?.focus() }, [editing])

  function cancelEdit() {
    setEditing(false)
    setName(team.name); setCapacity(team.capacity); setSwapLocked(team.swap_locked)
    setError('')
  }

  async function handleSave() {
    if (!name.trim()) return
    const unchanged =
      name.trim() === team.name && capacity === team.capacity && swapLocked === team.swap_locked
    if (unchanged) { setEditing(false); return }
    setSaving(true); setError('')
    try {
      await onEdit(team, name.trim(), capacity, swapLocked)
      setEditing(false)
    } catch (err: any) {
      setError(err.detail ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }

  return (
    <div ref={setNodeRef} style={style} className="flex items-center gap-3 py-2.5 border-b border-gray-100 last:border-0">
      {isAdmin && (
        <button
          {...attributes} {...listeners}
          className="text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing touch-none p-1 -ml-1"
          aria-label="Drag to reorder"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="5" cy="4" r="1.5"/><circle cx="5" cy="8" r="1.5"/><circle cx="5" cy="12" r="1.5"/>
            <circle cx="11" cy="4" r="1.5"/><circle cx="11" cy="8" r="1.5"/><circle cx="11" cy="12" r="1.5"/>
          </svg>
        </button>
      )}
      <div className="flex-1 min-w-0">
        {editing ? (
          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={inputRef}
              value={name}
              onChange={e => { setName(e.target.value); setError('') }}
              onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') cancelEdit() }}
              placeholder="Team name"
              className="flex-1 min-w-0 rounded-lg border border-indigo-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="number"
              min="0"
              value={capacity}
              onChange={e => setCapacity(Math.max(0, Number(e.target.value)))}
              title="Capacity (0 = unlimited)"
              placeholder="0"
              className="w-20 rounded-lg border border-indigo-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
              <input
                type="checkbox"
                checked={swapLocked}
                onChange={e => setSwapLocked(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span title="Volunteers cannot hand these shifts to each other">No swaps</span>
            </label>
            <button onClick={handleSave} disabled={saving}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50">
              {saving ? '…' : 'Save'}
            </button>
            <button onClick={cancelEdit}
              className="text-xs font-medium text-gray-400 hover:text-gray-600">
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-900">{team.name}</span>
            <span className="text-xs text-gray-400">{team.capacity > 0 ? `${team.capacity} spots` : 'Unlimited'}</span>
            {team.swap_locked && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500" title="Volunteers cannot hand these shifts to each other">
                no swaps
              </span>
            )}
          </div>
        )}
        {error && <p className="text-xs text-red-600 mt-0.5">{error}</p>}
      </div>
      {isAdmin && !editing && (
        <div className="flex items-center gap-3 shrink-0">
          <button onClick={() => setEditing(true)}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
            Edit
          </button>
          <button onClick={() => onDelete(team)}
            className="text-xs font-medium text-red-500 hover:text-red-700 transition-colors">
            Delete
          </button>
        </div>
      )}
    </div>
  )
}

// ── Team requirements ─────────────────────────────────────────────────────────

function TeamRequirementsPanel({ festivalId, team, questions }: {
  festivalId: number
  team: FestivalTeam
  questions: FormQuestion[]
}) {
  const [reqs, setReqs] = useState<TeamRequirement[] | null>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState<number | null>(null)
  const [questionId, setQuestionId] = useState<number | ''>('')
  const [accepted, setAccepted] = useState<string[]>([])
  const [error, setError] = useState('')

  const gated = questions.filter(q => ['yes_no', 'select', 'multi_select'].includes(q.type))
  const selectedQ = gated.find(q => q.id === questionId)
  const choices = selectedQ?.type === 'yes_no' ? ['Yes', 'No'] : (selectedQ?.choices ?? [])

  // Load eagerly so trigger shows correct count immediately
  useEffect(() => {
    api.listRequirements(festivalId, team.id).then(setReqs)
  }, [festivalId, team.id])

  async function handleAdd() {
    if (!questionId || accepted.length === 0) return
    setSaving(true); setError('')
    try {
      const r = await api.createRequirement(festivalId, team.id, { question_id: Number(questionId), accepted })
      setReqs(prev => [...(prev ?? []), r])
      setQuestionId(''); setAccepted([])
    } catch (e: any) {
      setError(e?.detail ?? 'Failed to add requirement')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(req: TeamRequirement) {
    setRemoving(req.id)
    try {
      await api.deleteRequirement(festivalId, team.id, req.id)
      setReqs(prev => (prev ?? []).filter(r => r.id !== req.id))
    } finally {
      setRemoving(null)
    }
  }

  function toggleAccepted(val: string) {
    setAccepted(prev => prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val])
  }

  const reqCount = reqs?.length ?? 0
  const triggerLabel = reqs === null
    ? 'Requirements…'
    : reqCount > 0
      ? `${reqCount} requirement${reqCount === 1 ? '' : 's'}`
      : 'No requirements'

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-xs text-gray-400 hover:text-indigo-600 transition-colors mt-0.5"
      >
        {triggerLabel} ›
      </button>
    )
  }

  return (
    <div className="mt-2 ml-6 p-3 bg-gray-50 rounded-lg border border-gray-200 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">
          Requirements — {team.name}
        </p>
        <button onClick={() => setOpen(false)} className="text-sm text-gray-400 hover:text-gray-600 leading-none">×</button>
      </div>

      {/* Saved requirements as pills */}
      {reqs === null && <p className="text-xs text-gray-400">Loading…</p>}

      {reqs !== null && (
        <div className="space-y-1.5">
          {reqs.length === 0 ? (
            <p className="text-xs text-gray-400 italic">None — all volunteers qualify.</p>
          ) : (
            reqs.map(req => (
              <div key={req.id} className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg px-3 py-2">
                <div className="flex-1 min-w-0 text-xs text-gray-700">
                  <span className="font-medium">{req.question_text}</span>
                  <span className="text-gray-400"> = </span>
                  <span className="text-indigo-700">{req.accepted.join(' or ')}</span>
                </div>
                <button
                  onClick={() => handleDelete(req)}
                  disabled={removing === req.id}
                  className="text-xs text-red-400 hover:text-red-600 disabled:opacity-40 shrink-0 transition-colors"
                >
                  {removing === req.id ? '…' : 'Remove'}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Add form */}
      {gated.length === 0 ? (
        <p className="text-xs text-gray-400">No gateable questions on this form (need yes/no, single choice, or multiple choice).</p>
      ) : (
        <div className="pt-2 border-t border-gray-200 space-y-2">
          <p className="text-xs font-medium text-gray-500">Add a requirement</p>
          <select
            value={questionId}
            onChange={e => { setQuestionId(e.target.value ? Number(e.target.value) : ''); setAccepted([]) }}
            className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white"
          >
            <option value="">Select a question…</option>
            {gated.map(q => (
              <option key={q.id} value={q.id}>{q.text}</option>
            ))}
          </select>

          {choices.length > 0 && (
            <>
              <p className="text-xs text-gray-400">Volunteer must answer:</p>
              <div className="flex flex-wrap gap-2">
                {choices.map(c => (
                  <label
                    key={c}
                    className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors select-none
                      ${accepted.includes(c)
                        ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                        : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'}`}
                  >
                    <input
                      type="checkbox"
                      checked={accepted.includes(c)}
                      onChange={() => toggleAccepted(c)}
                      className="sr-only"
                    />
                    {accepted.includes(c) ? '✓ ' : ''}{c}
                  </label>
                ))}
              </div>
            </>
          )}

          {error && <p className="text-xs text-red-600">{error}</p>}

          <button
            onClick={handleAdd}
            disabled={saving || !questionId || accepted.length === 0}
            className="w-full rounded-lg bg-indigo-600 text-white text-xs font-medium py-2 hover:bg-indigo-700 disabled:opacity-40 transition-colors"
          >
            {saving ? 'Saving…' : 'Save requirement'}
          </button>
        </div>
      )}
    </div>
  )
}

function TeamsSection({ festivalId, teams, questions, isAdmin, onTeamsChange }: {
  festivalId: number
  teams: FestivalTeam[]
  questions: FormQuestion[]
  isAdmin: boolean
  onTeamsChange: (teams: FestivalTeam[]) => void
}) {
  const [newName, setNewName] = useState('')
  const [newCapacity, setNewCapacity] = useState(0)
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
  )

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIndex = teams.findIndex(t => t.id === active.id)
    const newIndex = teams.findIndex(t => t.id === over.id)
    const reordered = arrayMove(teams, oldIndex, newIndex)
    onTeamsChange(reordered)
    try {
      const updated = await api.reorderTeams(festivalId, reordered.map(t => t.id))
      onTeamsChange(updated)
    } catch {
      onTeamsChange(teams)
    }
  }

  async function handleAdd() {
    if (!newName.trim() || adding) return
    setAdding(true); setAddError('')
    try {
      const team = await api.createTeam(festivalId, newName.trim(), newCapacity)
      onTeamsChange([...teams, team])
      setNewName(''); setNewCapacity(0)
    } catch (err: any) {
      setAddError(err.detail ?? 'Failed to add team')
    } finally {
      setAdding(false)
    }
  }

  async function handleEdit(team: FestivalTeam, name: string, capacity: number, swapLocked: boolean) {
    const updated = await api.updateTeam(festivalId, team.id, name, capacity, swapLocked)
    onTeamsChange(teams.map(t => t.id === team.id ? updated : t))
  }

  function handleDelete(team: FestivalTeam) {
    setConfirm({
      title: 'Delete team',
      message: `Delete "${team.name}"? This cannot be undone.`,
      label: 'Delete',
      onConfirm: async () => {
        await api.deleteTeam(festivalId, team.id)
        onTeamsChange(teams.filter(t => t.id !== team.id))
        setConfirm(null)
      },
    })
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        {teams.length === 0 ? (
          <p className="text-sm text-gray-400 mb-4">No teams yet. Add one below.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={teams.map(t => t.id)} strategy={verticalListSortingStrategy}>
              {teams.map(team => (
                <div key={team.id} className="border-b border-gray-100 last:border-0 pb-2 mb-1">
                  <SortableTeamRow
                    team={team}
                    isAdmin={isAdmin}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                  />
                  {isAdmin && (
                    <TeamRequirementsPanel
                      festivalId={festivalId}
                      team={team}
                      questions={questions}
                    />
                  )}
                </div>
              ))}
            </SortableContext>
          </DndContext>
        )}

        {isAdmin && (
          <div className="pt-4 mt-2 border-t border-gray-100 space-y-2">
            <div className="flex items-start gap-2">
              <input
                value={newName}
                onChange={e => { setNewName(e.target.value); setAddError('') }}
                onKeyDown={e => { if (e.key === 'Enter') handleAdd() }}
                placeholder="New team name"
                className="flex-1 rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <input
                type="number"
                min="0"
                value={newCapacity || ''}
                onChange={e => setNewCapacity(Math.max(0, Number(e.target.value)))}
                placeholder="0"
                title="Capacity (0 = unlimited)"
                className="w-20 rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 shrink-0"
              />
              <button
                onClick={handleAdd}
                disabled={!newName.trim() || adding}
                className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50 shrink-0"
              >
                {adding ? '…' : 'Add'}
              </button>
            </div>
            <p className="text-xs text-gray-400">Capacity field: 0 = unlimited spots.</p>
          </div>
        )}
        {addError && <p className="text-xs text-red-600 mt-1.5">{addError}</p>}
      </div>

      <p className="text-xs text-gray-400">
        Volunteers will be asked to select one or more teams when applying. Drag to set preference order.
      </p>

      {confirm && (
        <ConfirmModal
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.label}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}

// ── Series rules section ──────────────────────────────────────────────────────

function RuleRow({ seriesId, rule, onSaved }: {
  seriesId: number
  rule: SeriesRule
  onSaved: (rule: SeriesRule) => void
}) {
  const [value, setValue] = useState(rule.value)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(enabled: boolean, next: Record<string, number>) {
    setSaving(true)
    setError('')
    try {
      onSaved(await api.setSeriesRule(seriesId, rule.key, { enabled, value: next }))
    } catch (err: any) {
      setError(err?.detail ?? 'Could not save this rule.')
      setValue(rule.value)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`border rounded-xl p-4 transition-colors ${rule.enabled ? 'border-indigo-200 bg-indigo-50/40' : 'border-gray-200'}`}>
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={rule.enabled}
          disabled={saving}
          onChange={e => save(e.target.checked, value)}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
        />
        <span>
          <span className="block text-sm font-medium text-gray-900">{rule.label}</span>
          <span className="block text-xs text-gray-500 mt-0.5">{rule.help}</span>
        </span>
      </label>

      {/* Inputs stay editable while off, so a rule can be tuned before switching it on. */}
      <div className="mt-3 pl-8 flex flex-wrap items-center gap-3">
        {Object.entries(rule.inputs).map(([name, spec]) => (
          <label key={name} className="flex items-center gap-2 text-xs text-gray-500">
            {spec.label}
            <input
              type="number"
              min={spec.min}
              value={value[name] ?? spec.min}
              disabled={saving}
              onChange={e => setValue({ ...value, [name]: Number(e.target.value) })}
              onBlur={() => { if (value[name] !== rule.value[name]) save(rule.enabled, value) }}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
              className="w-20 rounded-lg border border-gray-300 px-2 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </label>
        ))}
        {!rule.enabled && <span className="text-xs text-gray-400">Off — value kept for later.</span>}
      </div>

      {error && <p className="mt-2 pl-8 text-xs text-red-600">{error}</p>}
    </div>
  )
}

function RulesSection({ seriesId }: { seriesId: number }) {
  const [rules, setRules] = useState<SeriesRule[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.listSeriesRules(seriesId)
      .then(setRules)
      .catch(err => setError(err?.detail ?? 'Could not load the series rules.'))
  }, [seriesId])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!rules) return <p className="text-gray-400 text-sm">Loading…</p>

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500">
        These apply to every edition of this series, current and future.
      </p>
      <div className="space-y-3">
        {rules.map(rule => (
          <RuleRow
            key={rule.key}
            seriesId={seriesId}
            rule={rule}
            onSaved={saved => setRules(rs => rs!.map(r => r.key === saved.key ? saved : r))}
          />
        ))}
      </div>
    </div>
  )
}

// ── Undo / redo ───────────────────────────────────────────────────────────────

function UndoControls({ festivalId, onApplied }: {
  festivalId: number
  onApplied: (message: string) => void
}) {
  const [state, setState] = useState<UndoState | null>(null)
  const [busy, setBusy] = useState(false)

  // Re-read the stack after any mutation anywhere in the app, so both buttons
  // light up and go dark on their own.
  useEffect(() => {
    const refresh = () => api.undoState(festivalId).then(setState).catch(() => {})
    refresh()
    return onMutation(refresh)
  }, [festivalId])

  const canUndo = !!state?.can_undo && !busy
  const canRedo = !!state?.can_redo && !busy

  async function apply(direction: 'undo' | 'redo') {
    setBusy(true)
    try {
      const result = await (direction === 'undo' ? api.undo(festivalId) : api.redo(festivalId))
      setState(result)
      onApplied(`${direction === 'undo' ? 'Undid' : 'Redid'}: ${result.label}`)
    } catch (err: any) {
      onApplied(err?.detail ?? 'Could not change the history.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
      const el = e.target as HTMLElement | null
      // Leave the browser's own undo alone while someone is typing.
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      e.preventDefault()
      const direction = e.shiftKey ? 'redo' : 'undo'
      if (direction === 'undo' ? canUndo : canRedo) apply(direction)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canUndo, canRedo, festivalId])

  const base = 'min-h-11 px-3 rounded-lg border text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed'

  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => apply('undo')}
        disabled={!canUndo}
        title={state?.undo_label ? `Undo: ${state.undo_label}` : 'Nothing to undo'}
        className={`${base} border-gray-300 text-gray-600 hover:bg-gray-50`}
      >
        ↶<span className="hidden sm:inline ml-1.5">Undo</span>
      </button>
      <button
        onClick={() => apply('redo')}
        disabled={!canRedo}
        title={state?.redo_label ? `Redo: ${state.redo_label}` : 'Nothing to redo'}
        className={`${base} border-gray-300 text-gray-600 hover:bg-gray-50`}
      >
        ↷<span className="hidden sm:inline ml-1.5">Redo</span>
      </button>
    </div>
  )
}

// ── Volunteers section ────────────────────────────────────────────────────────

/** One volunteer, opened in place: history, this edition, and their shifts on it. */
function VolunteerDetail({ festivalId, userId, canSwap }: {
  festivalId: number
  userId: number
  /** Admin of this festival, and it is still open to schedule changes. */
  canSwap: boolean
}) {
  const [detail, setDetail] = useState<SeriesVolunteerDetail | null>(null)
  const [allShifts, setAllShifts] = useState<Shift[] | null>(null)
  const [moving, setMoving] = useState<VolunteerShift | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setDetail(null)
    api.seriesVolunteerDetail(festivalId, userId)
      .then(setDetail)
      .catch(err => setError(err?.detail ?? 'Could not load this volunteer.'))
  }, [festivalId, userId])

  async function startMove(shift: VolunteerShift) {
    setError('')
    setMoving(shift)
    // The rest of the schedule is only needed once someone actually swaps.
    if (allShifts) return
    try {
      setAllShifts(await api.listShifts(festivalId))
    } catch (err: any) {
      setError(err?.detail ?? 'Could not load the festival schedule.')
      setMoving(null)
    }
  }

  async function move(assignmentId: number, targetId: number, swapWith?: number) {
    setBusy(true); setError('')
    try {
      await api.moveAssignment(assignmentId, {
        target_shift_id: targetId,
        ...(swapWith ? { swap_with_application_id: swapWith } : {}),
      })
      const [fresh, shifts] = await Promise.all([
        api.seriesVolunteerDetail(festivalId, userId),
        api.listShifts(festivalId),
      ])
      setDetail(fresh)
      setAllShifts(shifts)
      setMoving(null)
    } catch (err: any) {
      setError(err?.detail ?? 'Could not move that shift.')
    } finally {
      setBusy(false)
    }
  }

  if (error && !detail) return <p className="text-sm text-red-600">{error}</p>
  if (!detail) return <p className="text-gray-400 text-sm">Loading…</p>

  const app = detail.current_application

  return (
    <div className="space-y-4">
      {detail.is_banned && (
        <p className="text-xs text-red-700 bg-red-50 rounded-xl px-3 py-2">
          Banned from this series{detail.ban_reason ? ` — ${detail.ban_reason}` : ''}
        </p>
      )}

      <div className="space-y-4">
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">History</h4>
          <p className="text-xs text-gray-600">
            {detail.applied_count} application{detail.applied_count === 1 ? '' : 's'} to this series
          </p>
          {detail.accepted_editions.length === 0 ? (
            <p className="text-xs text-gray-400">No earlier edition.</p>
          ) : (
            <p className="text-xs text-gray-600">Accepted on {detail.accepted_editions.join(' · ')}</p>
          )}
        </div>

        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">This edition</h4>
          {!app ? (
            <p className="text-xs text-gray-400">Did not apply.</p>
          ) : (
            <>
              <p className="text-xs text-gray-600">
                <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${APP_STATUS_STYLES[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
                  {app.status}
                </span>
                <span className="text-gray-400"> · applied {new Date(app.applied_at).toLocaleDateString()}</span>
              </p>
              {app.team_choices.length > 0 && (
                <p className="text-xs text-gray-600">
                  {app.team_choices.map(c => `${c.order + 1}. ${c.team_name}`).join(' · ')}
                </p>
              )}
              {app.teammate_preference && (
                <p className="text-xs text-gray-500">Wants to work with: {app.teammate_preference}</p>
              )}
            </>
          )}
        </div>
      </div>

      {app && app.answers.length > 0 && (
        <details className="space-y-1">
          <summary className="text-xs font-semibold text-gray-500 uppercase tracking-wide cursor-pointer">
            Form answers ({app.answers.length})
          </summary>
          {app.answers.map(a => (
            <p key={a.question_id} className="text-xs text-gray-600">
              <span className="text-gray-400">{a.question_text}: </span>{a.answer || '—'}
            </p>
          ))}
        </details>
      )}

      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Schedule on this edition</h4>
        {error && <p className="text-sm text-red-600">{error}</p>}

        {/* Why a schedule is missing is worth saying out loud — a blank block reads as a bug. */}
        {!app && <p className="text-xs text-gray-400">They did not apply to this edition, so there is nothing to schedule.</p>}
        {app && app.status !== 'ACCEPTED' && (
          <p className="text-xs text-gray-400">
            Their application is {app.status.toLowerCase()} — only accepted volunteers can be put on a shift.
          </p>
        )}
        {app && app.status === 'ACCEPTED' && detail.shifts.length === 0 && (
          <p className="text-xs text-gray-400">Accepted, but not on any shift yet.</p>
        )}

        {detail.shifts.map(s => (
          <div key={s.assignment_id} className="rounded-xl border border-gray-200">
            <div className="flex items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-gray-900 truncate">{s.title || s.team_name || 'Shift'}</span>
                <span className="block text-[11px] text-gray-400 tabular-nums">
                  {formatDay(toISODate(new Date(s.start)))} · {formatTime(s.start)}–{formatTime(s.end)}
                  {s.location ? ` · ${s.location}` : ''}
                </span>
              </span>
              {canSwap && (
                <button
                  onClick={() => startMove(s)}
                  disabled={busy}
                  className="shrink-0 min-h-11 px-3 rounded-xl border border-gray-300 text-xs text-gray-600 active:bg-gray-100 disabled:opacity-40"
                >
                  ⇄ Swap
                </button>
              )}
            </div>
            {moving?.assignment_id === s.assignment_id && allShifts && (
              <div className="border-t border-gray-100 bg-indigo-50/40 px-3 py-2">
                <MovePicker
                  name={`${detail.first_name} ${detail.last_name}`}
                  current={allShifts.find(x => x.id === s.shift_id) ?? null}
                  allShifts={allShifts}
                  busy={busy}
                  onMove={(targetId, swapWith) => move(s.assignment_id, targetId, swapWith)}
                  onCancel={() => setMoving(null)}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function VolunteersSection({ festivalId, festivalStatus, isAdmin }: {
  festivalId: number
  festivalStatus: string
  isAdmin: boolean
}) {
  const [roster, setRoster] = useState<SeriesVolunteer[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)
  // On a phone the panel is a bottom sheet, so it only shows once a row is tapped.
  const [panelOpen, setPanelOpen] = useState(false)

  useEffect(() => {
    api.seriesVolunteers(festivalId)
      .then(setRoster)
      .catch(err => setError(err?.detail ?? 'Could not load the volunteer list.'))
  }, [festivalId])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!roster) return <p className="text-gray-400 text-sm">Loading…</p>
  if (roster.length === 0) {
    return <p className="text-gray-400 text-sm">Nobody has applied to this series yet.</p>
  }

  const needle = query.trim().toLowerCase()
  const shown = needle
    ? roster.filter(v =>
        `${v.first_name} ${v.last_name} ${v.email} ${v.location ?? ''}`.toLowerCase().includes(needle),
      )
    : roster
  const returning = roster.filter(v => v.accepted_count > 0).length
  const selected = roster.find(v => v.user_id === openId) ?? null

  return (
    <div className="flex gap-6 items-start">
      <div className="flex-1 min-w-0 space-y-4">
      <p className="text-sm text-gray-500">
        {roster.length} {roster.length === 1 ? 'person' : 'people'} across every edition of this
        series · {returning} returning
      </p>

      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search by name, email or town"
        className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">Volunteer</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">Editions done</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">This edition</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {shown.map(v => {
              const open = openId === v.user_id
              return (
              <tr
                key={v.user_id}
                onClick={() => { setOpenId(v.user_id); setPanelOpen(true) }}
                className={`cursor-pointer transition-colors ${open ? 'bg-indigo-50/60' : v.is_banned ? 'bg-red-50/40' : ''}`}
              >
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-gray-900">{v.first_name} {v.last_name}</p>
                    {v.is_banned && (
                      <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">Banned</span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400">
                    {v.email}{v.location ? ` · ${v.location}` : ''}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {v.accepted_count === 0 ? (
                    <span className="text-xs text-gray-400">First time</span>
                  ) : (
                    <>
                      <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">
                        {v.accepted_count}×
                      </span>
                      {/* The names matter more than the number when deciding on someone. */}
                      <span className="block text-xs text-gray-400 mt-0.5">
                        {v.accepted_editions.join(' · ')}
                      </span>
                    </>
                  )}
                </td>
                <td className="px-4 py-3 hidden sm:table-cell">
                  {v.current_status ? (
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${APP_STATUS_STYLES[v.current_status] ?? 'bg-gray-100 text-gray-500'}`}>
                      {v.current_status}
                    </span>
                  ) : (
                    <span className="text-xs text-gray-300">Did not apply</span>
                  )}
                </td>
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {shown.length === 0 && <p className="text-gray-400 text-sm">Nobody matches that search.</p>}
      </div>

      <PanelShell open={panelOpen} onClose={() => { setPanelOpen(false); setOpenId(null) }}>
        {!selected ? (
          <p className="text-sm text-gray-400">Pick a volunteer to see their history and shifts.</p>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-gray-900">{selected.first_name} {selected.last_name}</h2>
                {selected.is_banned && (
                  <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">Banned</span>
                )}
              </div>
              <p className="text-xs text-gray-400">
                {selected.email}{selected.location ? ` · ${selected.location}` : ''}
              </p>
            </div>
            <VolunteerDetail
              festivalId={festivalId}
              userId={selected.user_id}
              canSwap={isAdmin && festivalStatus !== 'CLOSED'}
            />
          </div>
        )}
      </PanelShell>
    </div>
  )
}

// ── Bans section ──────────────────────────────────────────────────────────────

function BansSection({ festivalId, bans, onUnbanned }: {
  festivalId: number
  bans: Ban[]
  onUnbanned: (userId: number) => void
}) {
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  function handleUnban(ban: Ban) {
    setConfirm({
      title: 'Unban user',
      message: `Remove the ban on ${ban.first_name} ${ban.last_name}? They will be able to join future editions of this festival series.`,
      label: 'Unban',
      onConfirm: async () => {
        await api.unbanUser(festivalId, ban.user_id)
        onUnbanned(ban.user_id)
        setConfirm(null)
      },
    })
  }

  if (bans.length === 0) {
    return <p className="text-gray-400 text-sm">No active bans.</p>
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500">{bans.length} active ban{bans.length !== 1 ? 's' : ''}</p>
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">User</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">Reason</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">Banned</th>
              <th className="px-4 py-2.5 w-20" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {bans.map(ban => (
              <tr key={ban.id} className="hover:bg-gray-50 transition-colors">
                <td className="px-4 py-3">
                  <p className="font-medium text-gray-900">{ban.first_name} {ban.last_name}</p>
                </td>
                <td className="px-4 py-3 text-sm text-gray-600 max-w-xs">
                  <p className="truncate" title={ban.reason}>{ban.reason}</p>
                </td>
                <td className="px-4 py-3 text-xs text-gray-400 hidden sm:table-cell">{fmt(ban.created_at)}</td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => handleUnban(ban)}
                    className="px-2.5 py-1 rounded-lg border border-gray-300 text-gray-500 text-xs font-medium hover:bg-gray-50 transition-colors">
                    Unban
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {confirm && (
        <ConfirmModal
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.label}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FestivalAdmin() {
  const { id } = useParams<{ id: string }>()
  const currentUser = getUser()
  const [festival, setFestival] = useState<Festival | null>(null)
  const [apps, setApps] = useState<ApplicationAdmin[]>([])
  const [bans, setBans] = useState<Ban[]>([])
  const [team, setTeam] = useState<TeamMember[]>([])
  const [festivalTeams, setFestivalTeams] = useState<FestivalTeam[]>([])
  const [festivalForm, setFestivalForm] = useState<FestivalForm | null>(null)
  const [accessCode, setAccessCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [section, setSection] = useState<Section>('overview')
  // Bumped when an undo or redo moved data, so every section re-reads it.
  const [reloadKey, setReloadKey] = useState(0)
  const [historyNote, setHistoryNote] = useState('')

  const festivalId = Number(id)
  const isOrganizer = !!festival && !!currentUser && festival.organizer_id === currentUser.id
  const isAdmin = !!festival && !!currentUser && (
    festival.organizer_id === currentUser.id ||
    team.some(m => m.user_id === currentUser.id)
  )
  const canViewApps = (f: Festival) => ['OPEN', 'REVIEWING', 'CLOSED'].includes(f.status)

  useEffect(() => {
    api.getFestival(festivalId)
      .then(f => {
        setFestival(f)
        const fetches: Promise<unknown>[] = [
          api.festivalTeam(f.id).then(setTeam),
          api.festivalBans(f.id).then(setBans),
          api.listTeams(f.id).then(setFestivalTeams),
          api.getFormManage(f.id).then(setFestivalForm).catch(() => {}),
        ]
        if (canViewApps(f)) fetches.push(api.festivalApplications(f.id).then(setApps))
        if (f.organizer_id === currentUser?.id) {
          fetches.push(api.getAccessCode(f.id).then(r => setAccessCode(r.access_code)))
        }
        return Promise.all(fetches)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [festivalId, reloadKey])

  function handleHistoryApplied(message: string) {
    setHistoryNote(message)
    setReloadKey(k => k + 1)
  }

  function handleTransitioned(f: Festival) {
    setFestival(f)
    if (canViewApps(f)) api.festivalApplications(f.id).then(setApps)
  }

  function handleReviewed(updated: ApplicationAdmin) {
    setApps(prev => prev.map(a => a.id === updated.id ? { ...a, status: updated.status } : a))
  }

  function handleBanned(ban: Ban, userId: number) {
    setBans(prev => [ban, ...prev])
    setApps(prev => prev.map(a => a.applicant_id === userId ? { ...a, is_banned: true } : a))
  }

  function handleUnbanned(userId: number) {
    setBans(prev => prev.filter(b => b.user_id !== userId))
    setApps(prev => prev.map(a => a.applicant_id === userId ? { ...a, is_banned: false } : a))
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <p className="text-gray-400 text-sm">Loading…</p>
      </div>
    )
  }

  if (!festival || !currentUser) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <p className="text-gray-500 text-sm">Festival not found.</p>
      </div>
    )
  }

  // h-screen, not min-h-screen: <main> has to be the scrolling box, or the
  // sticky side panel scrolls away with the page.
  return (
    <div className="h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2 min-w-0 text-sm">
          <Link to="/dashboard" className="text-gray-400 hover:text-gray-700 transition-colors shrink-0">
            Dashboard
          </Link>
          <span className="text-gray-300">/</span>
          <FestivalSwitcher currentId={festival.id} currentName={festival.name} />
          <span className="text-gray-300">/</span>
          <h1 className="text-sm font-semibold text-gray-900 shrink-0">
            {NAV_ITEMS.find(i => i.id === section)?.label}
          </h1>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {isAdmin && (
            <UndoControls festivalId={festival.id} onApplied={handleHistoryApplied} />
          )}
          <UserMenu />
        </div>
      </header>

      {historyNote && (
        <div className="bg-indigo-50 border-b border-indigo-100 px-6 py-2 flex items-center justify-between gap-4">
          <p className="text-xs text-indigo-800">{historyNote}</p>
          <button
            onClick={() => setHistoryNote('')}
            className="text-xs text-indigo-500 hover:text-indigo-800 transition-colors shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-52 bg-white border-r border-gray-200 flex-shrink-0 flex flex-col py-4">
          <div className="px-4 pb-3 mb-1 border-b border-gray-100">
            <Link
              to="/dashboard"
              className="text-xs text-gray-400 hover:text-gray-700 transition-colors flex items-center gap-1"
            >
              ← Dashboard
            </Link>
            <p className="mt-1.5 text-xs font-semibold text-gray-700 truncate" title={festival.name}>
              {festival.name}
            </p>
          </div>
          <nav className="space-y-0.5 px-2">
            {NAV_ITEMS.filter(item => !item.organizerOnly || isOrganizer).map(item => (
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
                {item.id === 'teams' && (
                  <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">{festivalTeams.length}</span>
                )}
                {item.id === 'bans' && bans.length > 0 && (
                  <span className="ml-2 text-xs bg-red-100 text-red-500 px-1.5 py-0.5 rounded-full">{bans.length}</span>
                )}
                {item.future && <span className="ml-2 text-xs text-gray-300">soon</span>}
              </button>
            ))}
          </nav>
        </aside>

        <main className="flex-1 overflow-y-auto p-8">
          {/* key: after an undo/redo, sections that fetch their own data remount
              and re-read it. */}
          {/* Tables and the schedule need the room; forms and overview read better narrow. */}
          <div key={reloadKey} className={['schedule', 'volunteers', 'applications'].includes(section) ? 'max-w-none' : 'max-w-2xl'}>
            {section === 'overview' && (
              <OverviewSection
                festival={festival}
                apps={apps}
                isOrganizer={isOrganizer}
                accessCode={accessCode}
                team={team}
                currentUserId={currentUser.id}
                onUpdated={f => { setFestival(f); if (f.organizer_id === currentUser.id && !isOrganizer) api.getAccessCode(f.id).then(r => setAccessCode(r.access_code)) }}
                onTransitioned={handleTransitioned}
                onTeamChange={setTeam}
                onAccessCodeChange={setAccessCode}
              />
            )}
            {section === 'applications' && (
              <ApplicationsSection
                festival={festival}
                apps={apps}
                festivalTeams={festivalTeams}
                isOrganizer={isOrganizer}
                isAdmin={isAdmin}
                onReviewed={handleReviewed}
                onBanned={handleBanned}
                onUnbanned={handleUnbanned}
              />
            )}
            {section === 'teams' && (
              <TeamsSection
                festivalId={festival.id}
                teams={festivalTeams}
                questions={festivalForm?.questions ?? []}
                isAdmin={isAdmin}
                onTeamsChange={setFestivalTeams}
              />
            )}
            {section === 'form' && (
              <FormSection
                festivalId={festival.id}
                festivalStatus={festival.status}
                isAdmin={isAdmin}
                form={festivalForm}
              />
            )}
            {section === 'volunteers' && (
              <VolunteersSection
                festivalId={festival.id}
                festivalStatus={festival.status}
                isAdmin={isAdmin}
              />
            )}
            {section === 'bans' && (
              <BansSection
                festivalId={festival.id}
                bans={bans}
                onUnbanned={handleUnbanned}
              />
            )}
            {section === 'rules' && isOrganizer && (
              <RulesSection seriesId={festival.series_id} />
            )}
            {section === 'schedule' && (
              <ScheduleSection
                festival={festival}
                teams={festivalTeams}
                isAdmin={isAdmin}
                onFestivalChange={setFestival}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
