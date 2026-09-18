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
import { Trans, useTranslation } from 'react-i18next'
import i18n from '../i18n'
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

const NEXT_STATUS: Record<string, string> = {
  DRAFT:     'OPEN',
  OPEN:      'REVIEWING',
  REVIEWING: 'CLOSED',
}

// Status/transition strings are shared with the dashboard namespace.
const statusLabel = (code: string) => i18n.t(`dashboard.status.${code}`, code)
const transitionLabel = (status: string) => i18n.t(`dashboard.next.${status}`)
const transitionConfirmMsg = (status: string) => i18n.t(`dashboard.transitionConfirm.${status}`)

const APP_STATUS_STYLES: Record<string, string> = {
  PENDING:  'bg-gray-100 text-gray-500',
  ACCEPTED: 'bg-green-100 text-green-700',
  REJECTED: 'bg-red-100 text-red-500',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (d: string) =>
  new Date(d).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })

const fmtFull = (d: string) =>
  new Date(d).toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

function daysUntil(dateStr: string) {
  const diff = Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000)
  if (diff < 0) return i18n.t('festival.daysAgo', { count: Math.abs(diff) })
  if (diff === 0) return i18n.t('festival.today')
  return i18n.t('festival.inDays', { count: diff })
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
  const { t } = useTranslation()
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
        ...(data.coAdmin.length > 0 ? [{ label: i18n.t('dashboard.organizer.coAdmin'), items: recent(data.coAdmin) }] : []),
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
            <p className="px-4 py-2.5 text-sm text-gray-400">{t('common.loadingText')}</p>
          ) : groups.length === 0 ? (
            <p className="px-4 py-2.5 text-sm text-gray-400">{t('festival.switcher.empty')}</p>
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
                        {statusLabel(item.status)}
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
  const { t } = useTranslation()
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
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500  inline-block" />{t('festival.appbar.accepted', { count: accepted })}</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-300   inline-block" />{t('festival.appbar.pending', { count: pending })}</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400    inline-block" />{t('festival.appbar.rejected', { count: rejected })}</span>
        {withdrawn > 0 && (
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-300 inline-block" />{t('festival.appbar.withdrawn', { count: withdrawn })}</span>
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
  const { t } = useTranslation()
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
      setError(err?.detail ?? t('festival.ban.err'))
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <h2 className="text-lg font-bold text-gray-900">{t('festival.ban.title', { name })}</h2>
        <p className="text-sm text-gray-600">
          {t('festival.ban.body')}
        </p>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-gray-500">{t('festival.ban.reason')}</label>
          <textarea
            ref={ref}
            value={reason}
            onChange={e => { setReason(e.target.value); setError('') }}
            rows={3}
            placeholder={t('festival.ban.placeholder')}
            className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        <div className="flex gap-3 pt-1">
          <button onClick={onCancel} disabled={loading}
            className="flex-1 rounded-xl border border-gray-300 text-gray-700 py-2.5 text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40">
            {t('common.cancel')}
          </button>
          <button onClick={handleSubmit} disabled={!reason.trim() || loading}
            className="flex-1 rounded-xl bg-red-600 text-white py-2.5 text-sm font-medium hover:bg-red-700 transition-colors disabled:opacity-40">
            {loading ? t('festival.ban.banning') : t('festival.ban.submit')}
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
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

  function handleCopy() {
    navigator.clipboard.writeText(accessCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  function handleRotate() {
    onConfirm({
      title: t('festival.team.rotateTitle'),
      message: t('festival.team.rotateMsg'),
      label: t('festival.team.rotate'),
      onConfirm: async () => {
        const { access_code } = await api.rotateCode(festivalId)
        onAccessCodeChange(access_code)
      },
    })
  }

  function handleKick(member: TeamMember) {
    onConfirm({
      title: t('festival.team.removeTitle'),
      message: t('festival.team.removeMsg', { name: `${member.first_name} ${member.last_name}` }),
      label: t('festival.team.remove'),
      onConfirm: async () => {
        await api.kickCoAdmin(festivalId, member.user_id)
        onTeamChange(team.filter(m => m.user_id !== member.user_id))
      },
    })
  }

  function handleTransfer(member: TeamMember) {
    onConfirm({
      title: t('festival.team.transferTitle'),
      message: t('festival.team.transferMsg', { name: `${member.first_name} ${member.last_name}` }),
      label: t('festival.team.transfer'),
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
      <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">{t('festival.team.title')}</p>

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
                    <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">{t('festival.team.owner')}</span>
                  )}
                  {isMe && (
                    <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">{t('festival.team.you')}</span>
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
                    {t('festival.team.makeOwner')}
                  </button>
                  <button
                    onClick={() => handleKick(member)}
                    className="text-xs text-red-500 hover:text-red-700 font-medium transition-colors"
                  >
                    {t('festival.team.remove')}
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
                {copied ? t('festival.team.copied') : t('festival.team.copy')}
              </button>
              <button onClick={handleRotate}
                className="text-xs font-medium text-gray-400 hover:text-gray-700 transition-colors">
                {t('festival.team.rotate')}
              </button>
            </div>
          </div>
          <p className="text-xs text-gray-400">{t('festival.team.shareHint')}</p>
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
  const { t } = useTranslation()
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
      setError(err.detail ?? t('festival.overview.errSave'))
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
          {statusLabel(festival.status)}
        </span>
        {nextStatus && (
          <button onClick={() => setConfirm({
            title: transitionLabel(festival.status),
            message: transitionConfirmMsg(festival.status),
            label: transitionLabel(festival.status),
            onConfirm: doTransition,
          })}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
            {transitionLabel(festival.status)}
          </button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label={t('festival.overview.applications')} value={apps.length}
          sub={festival.status === 'DRAFT' ? t('festival.overview.opensWithReg') : undefined} />
        <StatCard label={t('festival.overview.startDate')} value={fmt(festival.start_date)} sub={daysUntil(festival.start_date)} />
        <StatCard label={t('festival.overview.endDate')}   value={fmt(festival.end_date)} />
        <StatCard
          label={t('festival.overview.duration')}
          value={`${Math.ceil((new Date(festival.end_date).getTime() - new Date(festival.start_date).getTime()) / 86_400_000) + 1}d`}
          sub={festival.location}
        />
      </div>

      {/* Application breakdown */}
      {apps.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          <p className="text-xs font-medium text-gray-400">{t('festival.overview.breakdown')}</p>
          <AppBar apps={apps} />
        </div>
      )}

      {/* Festival details */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">{t('festival.overview.details')}</p>
          {canEdit && !editing && (
            <button onClick={() => setEditing(true)}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
              {t('common.edit')}
            </button>
          )}
        </div>
        {editing ? (
          <form onSubmit={handleSave} className="space-y-4">
            <EditField label={t('dashboard.fields.name')}     name="name"     defaultValue={festival.name} />
            <EditField label={t('dashboard.fields.location')} name="location" defaultValue={festival.location} />
            <div className="flex gap-3">
              <EditField label={t('dashboard.fields.startDate')} name="start_date" type="date" defaultValue={festival.start_date} className="flex-1" />
              <EditField label={t('dashboard.fields.endDate')}   name="end_date"   type="date" defaultValue={festival.end_date}   className="flex-1" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">{t('dashboard.fields.description')}</label>
              <textarea name="description" defaultValue={festival.description} required rows={4}
                className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex gap-3">
              <button type="button" onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-50 transition-colors">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={saving}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50">
                {saving ? t('account.saving') : t('common.save')}
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-2 gap-x-8 gap-y-4">
            <InfoRow label={t('dashboard.fields.name')}       value={festival.name} />
            <InfoRow label={t('dashboard.fields.location')}   value={festival.location} />
            <InfoRow label={t('festival.overview.start')}      value={fmtFull(festival.start_date)} />
            <InfoRow label={t('festival.overview.end')}        value={fmtFull(festival.end_date)} />
            <div className="col-span-2">
              <InfoRow label={t('dashboard.fields.description')} value={festival.description} />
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
  const { t } = useTranslation()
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
              {app.applicant.age != null ? t('festival.appDetail.age', { count: app.applicant.age }) : ''}
              {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
              {app.applicant.location ?? ''}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {loading && <p className="text-sm text-gray-400">{t('common.loadingText')}</p>}

          {detail && (
            <>
              {/* Status & history */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                  detail.status === 'ACCEPTED' ? 'bg-green-100 text-green-700'
                  : detail.status === 'REJECTED' ? 'bg-red-100 text-red-500'
                  : 'bg-gray-100 text-gray-600'
                }`}>{statusLabel(detail.status)}</span>
                {detail.is_banned && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded bg-red-100 text-red-600">{t('festival.appDetail.banned')}</span>
                )}
                {detail.prior_accepted_count > 0 && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                    {t('festival.appDetail.returning', { count: detail.prior_accepted_count })}
                  </span>
                )}
              </div>

              {detail.prior_accepted_festivals.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-400 mb-1">{t('festival.appDetail.previousEditions')}</p>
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
                  <p className="text-xs font-medium text-gray-400 mb-1.5">{t('festival.appDetail.teamPrefs')}</p>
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
                  <p className="text-xs font-medium text-gray-400 mb-1">{t('festival.appDetail.teammatePref')}</p>
                  <p className="text-sm text-gray-800 italic">"{detail.teammate_preference}"</p>
                </div>
              )}

              {/* Answers */}
              {detail.answers.length > 0 ? (
                <div>
                  <p className="text-xs font-medium text-gray-400 mb-2">{t('festival.appDetail.answers')}</p>
                  <dl className="space-y-3">
                    {detail.answers.map(a => (
                      <div key={a.question_id} className="border-l-2 border-gray-100 pl-3">
                        <dt className="text-xs font-medium text-gray-500">{a.question_text}</dt>
                        <dd className="text-sm text-gray-800 mt-0.5">
                          {a.answer || <em className="text-gray-400">{t('dashboard.applications.noAnswer')}</em>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-gray-400">{t('festival.appDetail.noAnswers')}</p>
              )}

              <p className="text-xs text-gray-400 border-t border-gray-100 pt-3">{t('dashboard.applications.appliedOn', { date: new Date(detail.applied_at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Review board ──────────────────────────────────────────────────────────────

// 1-based ordinal ("1st" / "1er"), localized.
const ordinal = (n: number) => i18n.t('festival.ordinal', { count: n, ordinal: true })

function CapacityGauge({ accepted, capacity }: { accepted: number; capacity: number }) {
  const { t } = useTranslation()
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
        {t('festival.review.accepted', { count: accepted })}{limited && ` · ${slotsLeft === 0 ? t('festival.review.full') : t('festival.review.left', { count: slotsLeft })}`}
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
  const { t } = useTranslation()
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
      title: t('festival.review.unbanTitle'),
      message: t('festival.review.unbanMsg', { name: `${app.applicant.first_name} ${app.applicant.last_name}` }),
      label: t('festival.review.unban'),
      onConfirm: async () => {
        await api.unbanUser(festival.id, app.applicant_id)
        onUnbanned(app.applicant_id)
        setConfirm(null)
      },
    })
  }

  const teamIds = new Set(festivalTeams.map(tm => tm.id))

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">{t('dashboard.applications.count', { count: apps.length })}</p>
        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5 text-xs">
          <button
            onClick={() => setPendingOnly(true)}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${pendingOnly ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            {t('festival.review.pending')}
          </button>
          <button
            onClick={() => setPendingOnly(false)}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${!pendingOnly ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            {t('festival.review.all')}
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
                    {isAcceptingAll ? t('festival.review.accepting') : t('festival.review.acceptAll', { count: pendingApps.length })}
                  </button>
                )}
                <CapacityGauge accepted={accepted} capacity={team.capacity} />
              </div>
            </div>

            {teamApps.length === 0 ? (
              <p className="text-sm text-gray-400 pl-1">{pendingOnly ? t('festival.review.noPendingTeam') : t('festival.review.noAppsTeam')}</p>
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
                              {t('festival.review.nthChoice', { ordinal: ordinal(thisChoice.order + 1) })}
                            </span>
                            {veteran && (
                              <span
                                className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-green-100 text-green-700"
                                title={t('festival.review.priorTitle', { count: app.prior_accepted_count })}
                              >
                                {veteran}
                              </span>
                            )}
                            {app.is_banned && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">{t('festival.appDetail.banned')}</span>}
                            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${APP_STATUS_STYLES[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
                              {statusLabel(app.status)}
                            </span>
                          </div>
                          <p className="text-xs text-gray-400 mt-0.5">
                            {app.applicant.age != null ? t('festival.appDetail.age', { count: app.applicant.age }) : ''}
                            {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
                            {app.applicant.location ?? ''}
                          </p>
                          {otherChoices.length > 0 && (
                            <p className="text-xs text-gray-400 mt-1">
                              {t('festival.review.also', { list: otherChoices.map(tc => `${tc.team_name} (${ordinal(tc.order + 1)})`).join(', ') })}
                            </p>
                          )}
                          {app.teammate_preference && (
                            <p className="text-xs text-gray-400 mt-1 italic">"{app.teammate_preference}"</p>
                          )}
                        </div>
                        <div className="flex gap-2 flex-wrap justify-end shrink-0">
                          <button onClick={() => setDetailApp(app)}
                            className="px-2.5 py-1 rounded-lg border border-gray-200 text-gray-600 text-xs font-medium hover:bg-gray-50 transition-colors">
                            {t('festival.review.view')}
                          </button>
                          {isOrganizer && (
                            <>
                              {app.status === 'PENDING' && !app.is_banned && (
                                <>
                                  <button onClick={() => handleReview(app, 'ACCEPTED')}
                                    className="px-2.5 py-1 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 transition-colors">
                                    {t('festival.review.accept')}
                                  </button>
                                  <button onClick={() => handleReview(app, 'REJECTED')}
                                    className="px-2.5 py-1 rounded-lg border border-red-300 text-red-600 text-xs font-medium hover:bg-red-50 transition-colors">
                                    {t('festival.review.reject')}
                                  </button>
                                </>
                              )}
                              {app.is_banned ? (
                                <button onClick={() => handleUnban(app)}
                                  className="px-2.5 py-1 rounded-lg border border-gray-300 text-gray-500 text-xs font-medium hover:bg-gray-50 transition-colors">
                                  {t('festival.review.unban')}
                                </button>
                              ) : (
                                <button onClick={() => setBanTarget({ appId: app.id, userId: app.applicant_id, name: `${app.applicant.first_name} ${app.applicant.last_name}` })}
                                  className="px-2.5 py-1 rounded-lg border border-red-200 text-red-500 text-xs font-medium hover:bg-red-50 transition-colors">
                                  {t('festival.review.ban')}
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
            <h3 className="font-semibold text-gray-500">{t('festival.review.noTeamPref')}</h3>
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
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const [banTarget, setBanTarget] = useState<{ appId: number; userId: number; name: string } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [detailApp, setDetailApp] = useState<ApplicationAdmin | null>(null)

  const canView = ['OPEN', 'REVIEWING', 'CLOSED'].includes(festival.status)

  useEffect(() => { setPage(0) }, [apps.length])

  if (!canView) {
    return <p className="text-gray-400 text-sm">{t('festival.apps.notOpen')}</p>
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
      title: t('festival.review.unbanTitle'),
      message: t('festival.review.unbanMsg', { name: `${app.applicant.first_name} ${app.applicant.last_name}` }),
      label: t('festival.review.unban'),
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
          {t('dashboard.applications.count', { count: apps.length })}
          {totalPages > 1 && ` · ${t('festival.apps.page', { page: page + 1, total: totalPages })}`}
        </p>
        {festival.status === 'OPEN' && (
          <p className="text-xs text-gray-400">{t('festival.apps.closeHint')}</p>
        )}
      </div>

      {apps.length === 0 ? (
        <p className="text-gray-400 text-sm">{t('dashboard.applications.empty')}</p>
      ) : (
        <>
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 w-10">#</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">{t('festival.apps.col.applicant')}</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">{t('festival.apps.col.teams')}</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">{t('festival.apps.col.applied')}</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">{t('festival.apps.col.status')}</th>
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
                            title={t('festival.review.priorTitle', { count: app.prior_accepted_count })}
                          >
                            {priorEditionsLabel(app.prior_accepted_count)}
                          </span>
                        )}
                        {app.is_banned && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">{t('festival.appDetail.banned')}</span>}
                      </div>
                      <p className="text-xs text-gray-400">
                        {app.applicant.age != null ? t('festival.appDetail.age', { count: app.applicant.age }) : ''}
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
                        {statusLabel(app.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2 flex-wrap justify-end">
                        <button onClick={() => setDetailApp(app)}
                          className="px-2.5 py-1 rounded-lg border border-gray-200 text-gray-600 text-xs font-medium hover:bg-gray-50 transition-colors">
                          {t('festival.review.view')}
                        </button>
                        {isAdmin && (
                          app.is_banned ? (
                            <button onClick={() => handleUnban(app)}
                              className="px-2.5 py-1 rounded-lg border border-gray-300 text-gray-500 text-xs font-medium hover:bg-gray-50 transition-colors">
                              {t('festival.review.unban')}
                            </button>
                          ) : (
                            <button onClick={() => setBanTarget({ appId: app.id, userId: app.applicant_id, name: `${app.applicant.first_name} ${app.applicant.last_name}` })}
                              className="px-2.5 py-1 rounded-lg border border-red-200 text-red-500 text-xs font-medium hover:bg-red-50 transition-colors">
                              {t('festival.review.ban')}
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
                {t('festival.apps.range', { from: offset + 1, to: Math.min(offset + PAGE_SIZE, apps.length), total: apps.length })}
              </span>
              <div className="flex gap-2">
                <button onClick={() => setPage(p => p - 1)} disabled={page === 0}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 text-xs hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  {t('festival.apps.prev')}
                </button>
                <button onClick={() => setPage(p => p + 1)} disabled={page >= totalPages - 1}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 text-xs hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  {t('festival.apps.next')}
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

const QUESTION_TYPE_CODES = ['short_text', 'long_text', 'yes_no', 'select', 'multi_select'] as const
const questionTypeLabel = (type: string) => i18n.t(`festival.form.qtype.${type}`)

const hasChoices = (type: string) => type === 'select' || type === 'multi_select'

function SortableQuestionRow({
  question, isAdmin, onEdit, onDelete,
}: {
  question: FormQuestion
  isAdmin: boolean
  onEdit: (q: FormQuestion, text: string, type: string, choices: string[], required: boolean) => Promise<void>
  onDelete: (q: FormQuestion) => void
}) {
  const { t } = useTranslation()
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
      setError(err.detail ?? t('festival.overview.errSave'))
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
            placeholder={t('festival.form.questionText')}
            className="w-full rounded-lg border border-indigo-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={type}
              onChange={e => setType(e.target.value as FormQuestion['type'])}
              className="rounded-lg border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {QUESTION_TYPE_CODES.map(v => (
                <option key={v} value={v}>{questionTypeLabel(v)}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={required} onChange={e => setRequired(e.target.checked)} className="rounded" />
              {t('festival.form.required')}
            </label>
          </div>
          {hasChoices(type) && (
            <textarea
              value={choicesRaw}
              onChange={e => setChoicesRaw(e.target.value)}
              placeholder={t('festival.form.oneChoice')}
              rows={3}
              className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-3">
            <button onClick={handleSave} disabled={saving}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50">
              {saving ? '…' : t('common.save')}
            </button>
            <button onClick={cancelEdit}
              className="text-xs font-medium text-gray-400 hover:text-gray-600">
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          {isAdmin && (
            <button
              {...attributes} {...listeners}
              className="text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing touch-none p-1 mt-0.5"
              aria-label={t('festival.form.dragReorder')}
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
              <span className="text-xs text-gray-400">{questionTypeLabel(question.type)}</span>
              {question.required && <span className="text-xs text-red-400">{t('festival.form.required')}</span>}
              {hasChoices(question.type) && question.choices.length > 0 && (
                <span className="text-xs text-gray-400">— {question.choices.join(', ')}</span>
              )}
            </div>
          </div>
          {isAdmin && (
            <div className="flex items-center gap-3 shrink-0">
              <button onClick={() => setEditing(true)}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
                {t('common.edit')}
              </button>
              <button onClick={() => onDelete(question)}
                className="text-xs font-medium text-red-500 hover:text-red-700 transition-colors">
                {t('common.delete')}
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
  const { t } = useTranslation()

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
      setAddError(err.detail ?? t('festival.form.errAdd'))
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
      title: t('festival.form.deleteTitle'),
      message: t('festival.form.deleteMsg', { text: q.text }),
      label: t('common.delete'),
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
      if (err.status === 409) {
        setConfirm({
          title: t('festival.form.replaceTitle'),
          message: t('festival.form.replaceMsg', { count: questions.length }),
          label: t('festival.form.replace'),
          onConfirm: async () => { setConfirm(null); await handleCopy(true) },
        })
      } else {
        setCopyError(err.detail ?? t('festival.form.errCopy'))
      }
    } finally {
      setCopyLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-gray-900">{t('festival.form.title')}</h2>
        <p className="text-sm text-gray-500 mt-0.5">{t('festival.form.subtitle')}</p>
      </div>

      {locked && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-700">
          {t('festival.form.locked', { status: statusLabel(festivalStatus).toLowerCase() })}
        </div>
      )}

      {form?.previous_edition_name && !locked && isAdmin && (
        <div className="flex items-center justify-between bg-indigo-50 border border-indigo-200 rounded-lg px-4 py-3">
          <p className="text-sm text-indigo-700">
            <Trans i18nKey="festival.form.copyFrom" values={{ name: form.previous_edition_name }} components={{ b: <strong /> }} />
          </p>
          <button
            onClick={() => handleCopy(false)}
            disabled={copyLoading}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50 shrink-0 ml-4"
          >
            {copyLoading ? '…' : t('festival.form.copy')}
          </button>
        </div>
      )}
      {copyError && <p className="text-sm text-red-600">{copyError}</p>}

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        {questions.length === 0 ? (
          <p className="text-sm text-gray-400 px-4 py-6 text-center">{t('festival.form.noQuestions')}</p>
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
          <p className="text-sm font-medium text-gray-700">{t('festival.form.addQuestion')}</p>
          <input
            value={newText}
            onChange={e => { setNewText(e.target.value); setAddError('') }}
            placeholder={t('festival.form.questionText')}
            onKeyDown={e => { if (e.key === 'Enter') handleAdd() }}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={newType}
              onChange={e => setNewType(e.target.value)}
              className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {QUESTION_TYPE_CODES.map(v => (
                <option key={v} value={v}>{questionTypeLabel(v)}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={newRequired} onChange={e => setNewRequired(e.target.checked)} className="rounded" />
              {t('festival.form.required')}
            </label>
          </div>
          {hasChoices(newType) && (
            <textarea
              value={newChoicesRaw}
              onChange={e => setNewChoicesRaw(e.target.value)}
              placeholder={t('festival.form.oneChoice')}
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
            {adding ? t('festival.form.adding') : t('festival.form.addQuestionBtn')}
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
  const { t } = useTranslation()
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
      setError(err.detail ?? t('festival.overview.errSave'))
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
          aria-label={t('festival.form.dragReorder')}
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
              placeholder={t('festival.teams.teamName')}
              className="flex-1 min-w-0 rounded-lg border border-indigo-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="number"
              min="0"
              value={capacity}
              onChange={e => setCapacity(Math.max(0, Number(e.target.value)))}
              title={t('festival.teams.capacityTitle')}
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
              <span title={t('festival.teams.noSwapsTitle')}>{t('festival.teams.noSwaps')}</span>
            </label>
            <button onClick={handleSave} disabled={saving}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50">
              {saving ? '…' : t('common.save')}
            </button>
            <button onClick={cancelEdit}
              className="text-xs font-medium text-gray-400 hover:text-gray-600">
              {t('common.cancel')}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-900">{team.name}</span>
            <span className="text-xs text-gray-400">{team.capacity > 0 ? t('festival.teams.spots', { count: team.capacity }) : t('festival.teams.unlimited')}</span>
            {team.swap_locked && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500" title={t('festival.teams.noSwapsTitle')}>
                {t('festival.teams.noSwapsBadge')}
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
            {t('common.edit')}
          </button>
          <button onClick={() => onDelete(team)}
            className="text-xs font-medium text-red-500 hover:text-red-700 transition-colors">
            {t('common.delete')}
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
  const { t } = useTranslation()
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
      setError(e?.detail ?? t('festival.req.errAdd'))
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
    ? t('festival.req.loading')
    : reqCount > 0
      ? t('festival.req.count', { count: reqCount })
      : t('festival.req.none')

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
          {t('festival.req.title', { name: team.name })}
        </p>
        <button onClick={() => setOpen(false)} className="text-sm text-gray-400 hover:text-gray-600 leading-none">×</button>
      </div>

      {/* Saved requirements as pills */}
      {reqs === null && <p className="text-xs text-gray-400">{t('common.loadingText')}</p>}

      {reqs !== null && (
        <div className="space-y-1.5">
          {reqs.length === 0 ? (
            <p className="text-xs text-gray-400 italic">{t('festival.req.empty')}</p>
          ) : (
            reqs.map(req => (
              <div key={req.id} className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg px-3 py-2">
                <div className="flex-1 min-w-0 text-xs text-gray-700">
                  <span className="font-medium">{req.question_text}</span>
                  <span className="text-gray-400"> = </span>
                  <span className="text-indigo-700">{req.accepted.join(` ${t('festival.req.or')} `)}</span>
                </div>
                <button
                  onClick={() => handleDelete(req)}
                  disabled={removing === req.id}
                  className="text-xs text-red-400 hover:text-red-600 disabled:opacity-40 shrink-0 transition-colors"
                >
                  {removing === req.id ? '…' : t('festival.req.remove')}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Add form */}
      {gated.length === 0 ? (
        <p className="text-xs text-gray-400">{t('festival.req.noGateable')}</p>
      ) : (
        <div className="pt-2 border-t border-gray-200 space-y-2">
          <p className="text-xs font-medium text-gray-500">{t('festival.req.add')}</p>
          <select
            value={questionId}
            onChange={e => { setQuestionId(e.target.value ? Number(e.target.value) : ''); setAccepted([]) }}
            className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white"
          >
            <option value="">{t('festival.req.selectQuestion')}</option>
            {gated.map(q => (
              <option key={q.id} value={q.id}>{q.text}</option>
            ))}
          </select>

          {choices.length > 0 && (
            <>
              <p className="text-xs text-gray-400">{t('festival.req.mustAnswer')}</p>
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
            {saving ? t('account.saving') : t('festival.req.save')}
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
  const { t } = useTranslation()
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
      setAddError(err.detail ?? t('festival.teams.errAdd'))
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
      title: t('festival.teams.deleteTitle'),
      message: t('festival.teams.deleteMsg', { name: team.name }),
      label: t('common.delete'),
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
          <p className="text-sm text-gray-400 mb-4">{t('festival.teams.empty')}</p>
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
                placeholder={t('festival.teams.newTeamName')}
                className="flex-1 rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <input
                type="number"
                min="0"
                value={newCapacity || ''}
                onChange={e => setNewCapacity(Math.max(0, Number(e.target.value)))}
                placeholder="0"
                title={t('festival.teams.capacityTitle')}
                className="w-20 rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 shrink-0"
              />
              <button
                onClick={handleAdd}
                disabled={!newName.trim() || adding}
                className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50 shrink-0"
              >
                {adding ? '…' : t('festival.teams.add')}
              </button>
            </div>
            <p className="text-xs text-gray-400">{t('festival.teams.capacityHint')}</p>
          </div>
        )}
        {addError && <p className="text-xs text-red-600 mt-1.5">{addError}</p>}
      </div>

      <p className="text-xs text-gray-400">
        {t('festival.teams.footerHint')}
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
  const { t } = useTranslation()
  const [value, setValue] = useState(rule.value)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(enabled: boolean, next: Record<string, number>) {
    setSaving(true)
    setError('')
    try {
      onSaved(await api.setSeriesRule(seriesId, rule.key, { enabled, value: next }))
    } catch (err: any) {
      setError(err?.detail ?? t('festival.rules.errSave'))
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
        {!rule.enabled && <span className="text-xs text-gray-400">{t('festival.rules.offKept')}</span>}
      </div>

      {error && <p className="mt-2 pl-8 text-xs text-red-600">{error}</p>}
    </div>
  )
}

function RulesSection({ seriesId }: { seriesId: number }) {
  const { t } = useTranslation()
  const [rules, setRules] = useState<SeriesRule[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.listSeriesRules(seriesId)
      .then(setRules)
      .catch(err => setError(err?.detail ?? t('festival.rules.errLoad')))
  }, [seriesId, t])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!rules) return <p className="text-gray-400 text-sm">{t('common.loadingText')}</p>

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500">
        {t('festival.rules.intro')}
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
  const { t } = useTranslation()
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
      onApplied(direction === 'undo' ? t('festival.undo.undid', { label: result.label }) : t('festival.undo.redid', { label: result.label }))
    } catch (err: any) {
      onApplied(err?.detail ?? t('festival.undo.err'))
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
        title={state?.undo_label ? t('festival.undo.undoTitle', { label: state.undo_label }) : t('festival.undo.nothingUndo')}
        className={`${base} border-gray-300 text-gray-600 hover:bg-gray-50`}
      >
        ↶<span className="hidden sm:inline ml-1.5">{t('festival.undo.undo')}</span>
      </button>
      <button
        onClick={() => apply('redo')}
        disabled={!canRedo}
        title={state?.redo_label ? t('festival.undo.redoTitle', { label: state.redo_label }) : t('festival.undo.nothingRedo')}
        className={`${base} border-gray-300 text-gray-600 hover:bg-gray-50`}
      >
        ↷<span className="hidden sm:inline ml-1.5">{t('festival.undo.redo')}</span>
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
  const { t } = useTranslation()
  const [detail, setDetail] = useState<SeriesVolunteerDetail | null>(null)
  const [allShifts, setAllShifts] = useState<Shift[] | null>(null)
  const [moving, setMoving] = useState<VolunteerShift | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setDetail(null)
    api.seriesVolunteerDetail(festivalId, userId)
      .then(setDetail)
      .catch(err => setError(err?.detail ?? t('festival.vol.errLoad')))
  }, [festivalId, userId, t])

  async function startMove(shift: VolunteerShift) {
    setError('')
    setMoving(shift)
    // The rest of the schedule is only needed once someone actually swaps.
    if (allShifts) return
    try {
      setAllShifts(await api.listShifts(festivalId))
    } catch (err: any) {
      setError(err?.detail ?? t('festival.vol.errSchedule'))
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
      setError(err?.detail ?? t('festival.vol.errMove'))
    } finally {
      setBusy(false)
    }
  }

  if (error && !detail) return <p className="text-sm text-red-600">{error}</p>
  if (!detail) return <p className="text-gray-400 text-sm">{t('common.loadingText')}</p>

  const app = detail.current_application

  return (
    <div className="space-y-4">
      {detail.is_banned && (
        <p className="text-xs text-red-700 bg-red-50 rounded-xl px-3 py-2">
          {detail.ban_reason ? t('festival.vol.bannedReason', { reason: detail.ban_reason }) : t('festival.vol.banned')}
        </p>
      )}

      <div className="space-y-4">
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('festival.vol.history')}</h4>
          <p className="text-xs text-gray-600">
            {t('festival.vol.applications', { count: detail.applied_count })}
          </p>
          {detail.accepted_editions.length === 0 ? (
            <p className="text-xs text-gray-400">{t('festival.vol.noEarlier')}</p>
          ) : (
            <p className="text-xs text-gray-600">{t('festival.vol.acceptedOn', { list: detail.accepted_editions.join(' · ') })}</p>
          )}
        </div>

        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('festival.vol.thisEdition')}</h4>
          {!app ? (
            <p className="text-xs text-gray-400">{t('festival.vol.didNotApply')}</p>
          ) : (
            <>
              <p className="text-xs text-gray-600">
                <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${APP_STATUS_STYLES[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
                  {statusLabel(app.status)}
                </span>
                <span className="text-gray-400"> · {t('festival.vol.appliedShort', { date: new Date(app.applied_at).toLocaleDateString(i18n.language) })}</span>
              </p>
              {app.team_choices.length > 0 && (
                <p className="text-xs text-gray-600">
                  {app.team_choices.map(c => `${c.order + 1}. ${c.team_name}`).join(' · ')}
                </p>
              )}
              {app.teammate_preference && (
                <p className="text-xs text-gray-500">{t('festival.vol.wantsWith', { name: app.teammate_preference })}</p>
              )}
            </>
          )}
        </div>
      </div>

      {app && app.answers.length > 0 && (
        <details className="space-y-1">
          <summary className="text-xs font-semibold text-gray-500 uppercase tracking-wide cursor-pointer">
            {t('festival.vol.formAnswers', { count: app.answers.length })}
          </summary>
          {app.answers.map(a => (
            <p key={a.question_id} className="text-xs text-gray-600">
              <span className="text-gray-400">{a.question_text}: </span>{a.answer || '—'}
            </p>
          ))}
        </details>
      )}

      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('festival.vol.scheduleTitle')}</h4>
        {error && <p className="text-sm text-red-600">{error}</p>}

        {/* Why a schedule is missing is worth saying out loud — a blank block reads as a bug. */}
        {!app && <p className="text-xs text-gray-400">{t('festival.vol.noApplySchedule')}</p>}
        {app && app.status !== 'ACCEPTED' && (
          <p className="text-xs text-gray-400">
            {t('festival.vol.notAccepted', { status: statusLabel(app.status).toLowerCase() })}
          </p>
        )}
        {app && app.status === 'ACCEPTED' && detail.shifts.length === 0 && (
          <p className="text-xs text-gray-400">{t('festival.vol.acceptedNoShift')}</p>
        )}

        {detail.shifts.map(s => (
          <div key={s.assignment_id} className="rounded-xl border border-gray-200">
            <div className="flex items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-gray-900 truncate">{s.title || s.team_name || t('common.shift')}</span>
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
                  ⇄ {t('festival.vol.swap')}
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
  const { t } = useTranslation()
  const [roster, setRoster] = useState<SeriesVolunteer[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)
  // On a phone the panel is a bottom sheet, so it only shows once a row is tapped.
  const [panelOpen, setPanelOpen] = useState(false)

  useEffect(() => {
    api.seriesVolunteers(festivalId)
      .then(setRoster)
      .catch(err => setError(err?.detail ?? t('festival.vol.errList')))
  }, [festivalId, t])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!roster) return <p className="text-gray-400 text-sm">{t('common.loadingText')}</p>
  if (roster.length === 0) {
    return <p className="text-gray-400 text-sm">{t('festival.vol.empty')}</p>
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
        {t('festival.vol.summary', { count: roster.length, returning })}
      </p>

      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder={t('festival.vol.search')}
        className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">{t('festival.vol.col.volunteer')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">{t('festival.vol.col.editionsDone')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">{t('festival.vol.col.thisEdition')}</th>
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
                      <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">{t('festival.appDetail.banned')}</span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400">
                    {v.email}{v.location ? ` · ${v.location}` : ''}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {v.accepted_count === 0 ? (
                    <span className="text-xs text-gray-400">{t('festival.vol.firstTime')}</span>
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
                      {statusLabel(v.current_status)}
                    </span>
                  ) : (
                    <span className="text-xs text-gray-300">{t('festival.vol.didNotApply')}</span>
                  )}
                </td>
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {shown.length === 0 && <p className="text-gray-400 text-sm">{t('festival.vol.noMatch')}</p>}
      </div>

      <PanelShell open={panelOpen} onClose={() => { setPanelOpen(false); setOpenId(null) }}>
        {!selected ? (
          <p className="text-sm text-gray-400">{t('festival.vol.pickVolunteer')}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-gray-900">{selected.first_name} {selected.last_name}</h2>
                {selected.is_banned && (
                  <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">{t('festival.appDetail.banned')}</span>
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
  const { t } = useTranslation()
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  function handleUnban(ban: Ban) {
    setConfirm({
      title: t('festival.review.unbanTitle'),
      message: t('festival.review.unbanMsg', { name: `${ban.first_name} ${ban.last_name}` }),
      label: t('festival.review.unban'),
      onConfirm: async () => {
        await api.unbanUser(festivalId, ban.user_id)
        onUnbanned(ban.user_id)
        setConfirm(null)
      },
    })
  }

  if (bans.length === 0) {
    return <p className="text-gray-400 text-sm">{t('festival.bans.empty')}</p>
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500">{t('festival.bans.count', { count: bans.length })}</p>
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">{t('festival.bans.col.user')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400">{t('festival.bans.col.reason')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-gray-400 hidden sm:table-cell">{t('festival.bans.col.banned')}</th>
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
                    {t('festival.review.unban')}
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
  const { t } = useTranslation()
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
        <p className="text-gray-400 text-sm">{t('common.loadingText')}</p>
      </div>
    )
  }

  if (!festival || !currentUser) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <p className="text-gray-500 text-sm">{t('festival.notFound')}</p>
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
            {t('common.dashboard')}
          </Link>
          <span className="text-gray-300">/</span>
          <FestivalSwitcher currentId={festival.id} currentName={festival.name} />
          <span className="text-gray-300">/</span>
          <h1 className="text-sm font-semibold text-gray-900 shrink-0">
            {t(`festival.nav.${section}`)}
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
            {t('festival.dismiss')}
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
              ← {t('common.dashboard')}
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
                {t(`festival.nav.${item.id}`)}
                {item.id === 'applications' && apps.length > 0 && (
                  <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">{apps.length}</span>
                )}
                {item.id === 'teams' && (
                  <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">{festivalTeams.length}</span>
                )}
                {item.id === 'bans' && bans.length > 0 && (
                  <span className="ml-2 text-xs bg-red-100 text-red-500 px-1.5 py-0.5 rounded-full">{bans.length}</span>
                )}
                {item.future && <span className="ml-2 text-xs text-gray-300">{t('festival.nav.soon')}</span>}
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
