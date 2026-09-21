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
import { statsChartOutline, documentTextOutline, calendarOutline, peopleOutline } from 'ionicons/icons'
import ConfirmModal from '../components/ConfirmModal'
import PanelShell from '../components/PanelShell'
import ConsoleShell from '../components/ConsoleShell'
import type { ConsoleNavItem } from '../components/ConsoleShell'
import Button from '../components/ui/Button'
import IconButton from '../components/ui/IconButton'
import StatusPill from '../components/ui/StatusPill'
import type { Status } from '../components/ui/StatusPill'
import Badge from '../components/ui/Badge'
import Panel from '../components/ui/Panel'
import EmptyState from '../components/ui/EmptyState'
import SkeletonRows from '../components/ui/SkeletonRows'
import { useToast } from '../components/ui/Toast'
import ScheduleSection from './schedule/ScheduleSection'
import MovePicker from './schedule/MovePicker'
import { formatDay, formatTime, toISODate } from './schedule/utils'
import type { ApplicationAdmin, ApplicationDetail, Ban, Festival, FestivalForm, FestivalTeam, FormQuestion, Series, SeriesRule, SeriesVolunteer, SeriesVolunteerDetail, Shift, TeamMember, TeamRequirement, UndoState, VolunteerShift } from '../lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

type Confirm = { title: string; message: string; label: string; onConfirm: () => Promise<void> }

// ── Constants ─────────────────────────────────────────────────────────────────

const PAGE_SIZE = 10

const STATUS_STYLES: Record<string, string> = {
  DRAFT:     'bg-neutral-bg text-neutral',
  OPEN:      'bg-success-bg text-success',
  REVIEWING: 'bg-warning-bg text-warning',
  CLOSED:    'bg-danger-bg text-danger',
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
  PENDING:  'bg-warning-bg text-warning',
  ACCEPTED: 'bg-success-bg text-success',
  REJECTED: 'bg-danger-bg text-danger',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (d: string) =>
  new Date(d).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })

const fmtFull = (d: string) =>
  new Date(d).toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

// ── Sidebar nav ───────────────────────────────────────────────────────────────

type Section = 'overview' | 'applications' | 'volunteers' | 'bans' | 'teams' | 'form' | 'schedule' | 'rules'

// Order matches D §7 step 5's build sequence and the touch tab bar's
// "Overview · Applications · Schedule · Volunteers" primary four.
// `icon` is only needed by the ids in PRIMARY_TOUCH_IDS below — the rest never
// reach the touch tab bar, they live under More as plain text.
const NAV_ITEMS: { id: string; label: string; icon?: string; future?: boolean; organizerOnly?: boolean }[] = [
  { id: 'overview',     label: 'Overview',         icon: statsChartOutline },
  { id: 'applications', label: 'Applications',     icon: documentTextOutline },
  { id: 'schedule',     label: 'Schedule',         icon: calendarOutline },
  { id: 'volunteers',   label: 'Volunteers',       icon: peopleOutline },
  { id: 'teams',        label: 'Teams' },
  { id: 'form',         label: 'Application form' },
  { id: 'bans',         label: 'Bans' },
  { id: 'rules',        label: 'Series rules', organizerOnly: true },
  { id: 'messaging',    label: 'Messaging', future: true },
]

const PRIMARY_TOUCH_IDS = ['overview', 'applications', 'schedule', 'volunteers']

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
        className="flex items-center gap-1 min-w-0 text-ink-secondary hover:text-ink transition-colors"
      >
        <span className="truncate max-w-[200px]">{currentName}</span>
        <span className="text-xs text-ink-muted shrink-0">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="absolute left-0 mt-1 w-72 max-h-80 overflow-y-auto bg-surface border border-line rounded-sm shadow-lg py-1 z-50">
          {!data ? (
            <p className="px-4 py-2.5 text-sm text-ink-muted">{t('common.loadingText')}</p>
          ) : groups.length === 0 ? (
            <p className="px-4 py-2.5 text-sm text-ink-muted">{t('festival.switcher.empty')}</p>
          ) : (
            groups.map(group => (
              <div key={group.label}>
                <p className="px-4 pt-2 pb-1 text-xs font-semibold text-ink-muted uppercase tracking-wide">
                  {group.label}
                </p>
                {group.items.map(item => {
                  const row = (
                    <>
                      <span className="truncate">{item.name}</span>
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${STATUS_STYLES[item.status] ?? 'bg-sunken text-ink-secondary'}`}>
                        {statusLabel(item.status)}
                      </span>
                    </>
                  )
                  return item.id === currentId ? (
                    <p key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm bg-action/10 text-action font-medium">
                      {row}
                    </p>
                  ) : (
                    <Link
                      key={item.id}
                      to={`/festivals/${item.id}`}
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm text-ink hover:bg-sunken transition-colors"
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
      <div className="flex h-2 rounded-full overflow-hidden bg-sunken gap-px">
        {accepted  > 0 && <div className="bg-success"  style={{ width: `${(accepted  / total) * 100}%` }} />}
        {pending   > 0 && <div className="bg-neutral"   style={{ width: `${(pending   / total) * 100}%` }} />}
        {rejected  > 0 && <div className="bg-danger"    style={{ width: `${(rejected  / total) * 100}%` }} />}
        {withdrawn > 0 && <div className="bg-neutral" style={{ width: `${(withdrawn / total) * 100}%` }} />}
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-ink-secondary">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-success  inline-block" />{t('festival.appbar.accepted', { count: accepted })}</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-neutral   inline-block" />{t('festival.appbar.pending', { count: pending })}</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-danger    inline-block" />{t('festival.appbar.rejected', { count: rejected })}</span>
        {withdrawn > 0 && (
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-neutral inline-block" />{t('festival.appbar.withdrawn', { count: withdrawn })}</span>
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
      <label className="block text-xs font-medium text-ink-secondary mb-1">{label}</label>
      <input name={name} type={type} defaultValue={defaultValue} required
        className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus" />
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-ink-muted mb-0.5">{label}</p>
      <p className="text-sm text-ink">{value}</p>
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
      <div className="bg-surface rounded-md shadow-xl w-full max-w-sm p-6 space-y-4">
        <h2 className="text-lg font-bold text-ink">{t('festival.ban.title', { name })}</h2>
        <p className="text-sm text-ink-secondary">
          {t('festival.ban.body')}
        </p>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-ink-secondary">{t('festival.ban.reason')}</label>
          <textarea
            ref={ref}
            value={reason}
            onChange={e => { setReason(e.target.value); setError('') }}
            rows={3}
            placeholder={t('festival.ban.placeholder')}
            className="w-full rounded-sm border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-danger resize-none"
          />
          {error && <p className="text-xs text-danger">{error}</p>}
        </div>
        <div className="flex gap-3 pt-1">
          <button onClick={onCancel} disabled={loading}
            className="flex-1 rounded-sm border border-line-strong text-ink py-2.5 text-sm font-medium hover:bg-sunken transition-colors disabled:opacity-40">
            {t('common.cancel')}
          </button>
          <button onClick={handleSubmit} disabled={!reason.trim() || loading}
            className="flex-1 rounded-sm bg-danger text-action-on py-2.5 text-sm font-medium hover:bg-danger transition-colors disabled:opacity-40">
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
    <div className="bg-surface border border-line rounded-sm p-5 space-y-3">
      <p className="text-xs font-medium text-ink-muted uppercase tracking-wide">{t('festival.team.title')}</p>

      <ul className="divide-y divide-line-subtle">
        {team.map(member => {
          const isMe = member.user_id === currentUserId
          const isOwner = member.role === 'ORGANIZER'
          return (
            <li key={member.user_id} className="flex items-center justify-between py-2.5 gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-medium text-ink">
                    {member.first_name} {member.last_name}
                  </p>
                  {isOwner && (
                    <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-action/10 text-action">{t('festival.team.owner')}</span>
                  )}
                  {isMe && (
                    <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-sunken text-ink-secondary">{t('festival.team.you')}</span>
                  )}
                </div>
                {member.location && <p className="text-xs text-ink-muted truncate">{member.location}</p>}
              </div>

              {isOrganizer && !isMe && !isOwner && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleTransfer(member)}
                    className="text-xs text-action hover:text-ink font-medium transition-colors"
                  >
                    {t('festival.team.makeOwner')}
                  </button>
                  <button
                    onClick={() => handleKick(member)}
                    className="text-xs text-danger hover:text-danger font-medium transition-colors"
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
        <div className="pt-3 border-t border-line-subtle space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-sm tracking-widest text-ink-secondary">{accessCode}</span>
            <div className="flex items-center gap-3">
              <button onClick={handleCopy}
                className="text-xs font-medium text-action hover:text-ink transition-colors">
                {copied ? t('festival.team.copied') : t('festival.team.copy')}
              </button>
              <button onClick={handleRotate}
                className="text-xs font-medium text-ink-muted hover:text-ink transition-colors">
                {t('festival.team.rotate')}
              </button>
            </div>
          </div>
          <p className="text-xs text-ink-muted">{t('festival.team.shareHint')}</p>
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
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill status={festival.status as Status} label={statusLabel(festival.status)} />
          {nextStatus && (
            <Button variant="secondary" size="lg" onClick={() => setConfirm({
              title: transitionLabel(festival.status),
              message: transitionConfirmMsg(festival.status),
              label: transitionLabel(festival.status),
              onConfirm: doTransition,
            })}>
              {transitionLabel(festival.status)}
            </Button>
          )}
        </div>
        {nextStatus && <p className="text-body-sm text-ink-secondary">{transitionConfirmMsg(festival.status)}</p>}
      </div>

      {/* Coverage strip — applications breakdown. (No seats meter yet: Overview
          isn't passed shift/capacity data, so that half of D §5.7's coverage
          strip is deferred to when the schedule data is plumbed through here.) */}
      <div className="rounded-md border border-line bg-surface p-4 space-y-3">
        <p className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted">
          {t('festival.overview.breakdown')} · <span className="text-ink">{apps.length}</span>
        </p>
        {apps.length > 0
          ? <AppBar apps={apps} />
          : <p className="text-body-sm text-ink-muted">{festival.status === 'DRAFT' ? t('festival.overview.opensWithReg') : t('festival.overview.applications')}: 0</p>}
      </div>

      {/* Festival details */}
      <div className="bg-surface border border-line rounded-sm p-5 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-ink-muted uppercase tracking-wide">{t('festival.overview.details')}</p>
          {canEdit && !editing && (
            <button onClick={() => setEditing(true)}
              className="text-xs font-medium text-action hover:text-ink transition-colors">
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
              <label className="block text-xs font-medium text-ink-secondary mb-1">{t('dashboard.fields.description')}</label>
              <textarea name="description" defaultValue={festival.description} required rows={4}
                className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus resize-none" />
            </div>
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex gap-3">
              <button type="button" onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-sm border border-line-strong text-ink text-sm font-medium hover:bg-sunken transition-colors">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={saving}
                className="px-4 py-2 rounded-sm bg-action text-action-on text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-50">
                {saving ? t('account.saving') : t('common.save')}
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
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

function ApplicationDetailModal({ festivalId, app, isAdmin, onClose, onReview, onBan, onUnban }: {
  festivalId: number
  app: ApplicationAdmin
  isAdmin: boolean
  onClose: () => void
  onReview?: (status: 'ACCEPTED' | 'REJECTED') => void
  onBan?: () => void
  onUnban?: () => void
}) {
  const { t } = useTranslation()
  const [detail, setDetail] = useState<ApplicationDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    setLoading(true); setLoadError('')
    api.getApplicationDetail(festivalId, app.id)
      .then(setDetail)
      .catch(err => setLoadError(err?.detail ?? t('common.somethingWentWrong')))
      .finally(() => setLoading(false))
  }, [festivalId, app.id])

  const name = `${app.applicant.first_name} ${app.applicant.last_name}`

  const footer = isAdmin && (
    <div className="flex flex-1 rounded-sm border border-line-strong overflow-hidden divide-x divide-line-strong">
      {app.status === 'PENDING' && !app.is_banned && onReview && (
        <>
          <Button variant="primary" className="!rounded-none !border-0 flex-1" onClick={() => onReview('ACCEPTED')}>{t('festival.review.accept')}</Button>
          <Button variant="secondary" className="!rounded-none !border-0 flex-1" onClick={() => onReview('REJECTED')}>{t('festival.review.reject')}</Button>
        </>
      )}
      {app.is_banned
        ? onUnban && <Button variant="secondary" className="!rounded-none !border-0 flex-1" onClick={onUnban}>{t('festival.review.unban')}</Button>
        : onBan && <Button variant="danger" className="!rounded-none !border-0 flex-1" onClick={onBan}>{t('festival.review.ban')}</Button>}
    </div>
  )

  return (
    <Panel open onClose={onClose} title={name} footer={footer || undefined}>
      <p className="text-body-sm text-ink-muted -mt-1 mb-4">
        {app.applicant.age != null ? t('festival.appDetail.age', { count: app.applicant.age }) : ''}
        {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
        {app.applicant.location ?? ''}
      </p>

      {loading && <SkeletonRows count={2} />}
      {loadError && <p className="text-body-sm text-danger">{loadError}</p>}

      {detail && (
        <div className="space-y-5">
          {/* Status & history */}
          <div className="flex items-center gap-2 flex-wrap">
            <StatusPill status={detail.status as Status} label={statusLabel(detail.status)} />
            {detail.is_banned && <Badge tone="danger">{t('festival.appDetail.banned')}</Badge>}
            {detail.prior_accepted_count > 0 && (
              <Badge tone="success">{t('festival.appDetail.returning', { count: detail.prior_accepted_count })}</Badge>
            )}
          </div>

          {detail.prior_accepted_festivals.length > 0 && (
            <div>
              <p className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted mb-1.5">{t('festival.appDetail.previousEditions')}</p>
              <div className="flex flex-wrap gap-1.5">
                {detail.prior_accepted_festivals.map(name => (
                  <span key={name} className="text-body-sm px-2 py-0.5 rounded-full bg-success-bg text-success border border-success/30">{name}</span>
                ))}
              </div>
            </div>
          )}

          {/* Team choices */}
          {detail.team_choices.length > 0 && (
            <div>
              <p className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted mb-1.5">{t('festival.appDetail.teamPrefs')}</p>
              <div className="flex flex-col gap-1">
                {detail.team_choices.sort((a, b) => a.order - b.order).map(tc => (
                  <div key={tc.team_id} className="flex items-center gap-2 text-body-sm">
                    <span className="text-ink-muted w-6 text-right">{tc.order + 1}.</span>
                    <span className="text-ink">{tc.team_name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Teammate preference */}
          {detail.teammate_preference && (
            <div>
              <p className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted mb-1">{t('festival.appDetail.teammatePref')}</p>
              <p className="text-body-sm text-ink italic">"{detail.teammate_preference}"</p>
            </div>
          )}

          {/* Answers */}
          {detail.answers.length > 0 ? (
            <div>
              <p className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted mb-2">{t('festival.appDetail.answers')}</p>
              <dl className="space-y-3">
                {detail.answers.map(a => (
                  <div key={a.question_id} className="border-l-2 border-line-subtle pl-3">
                    <dt className="text-body-sm font-medium text-ink-secondary">{a.question_text}</dt>
                    <dd className="text-body-sm text-ink mt-0.5">
                      {a.answer || <em className="text-ink-muted">{t('dashboard.applications.noAnswer')}</em>}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <p className="text-body-sm text-ink-muted">{t('festival.appDetail.noAnswers')}</p>
          )}

          <p className="text-body-sm text-ink-muted border-t border-line-subtle pt-3">{t('dashboard.applications.appliedOn', { date: new Date(detail.applied_at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
        </div>
      )}
    </Panel>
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
        <div className="w-20 h-1.5 bg-sunken rounded-full overflow-hidden">
          <div className={`h-full rounded-full transition-all ${pct >= 100 ? 'bg-danger' : 'bg-success'}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="text-xs text-ink-secondary">
        {t('festival.review.accepted', { count: accepted })}{limited && ` · ${slotsLeft === 0 ? t('festival.review.full') : t('festival.review.left', { count: slotsLeft })}`}
      </p>
    </div>
  )
}

function ReviewBoard({
  festival, apps, festivalTeams, isOrganizer,
  onReviewed, onBanned, onUnbanned, onUndo,
}: {
  festival: Festival
  apps: ApplicationAdmin[]
  festivalTeams: FestivalTeam[]
  isOrganizer: boolean
  onReviewed: (updated: ApplicationAdmin) => void
  onBanned: (ban: Ban, userId: number) => void
  onUnbanned: (userId: number) => void
  onUndo: () => Promise<void>
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [pendingOnly, setPendingOnly] = useState(true)
  const [acceptingAll, setAcceptingAll] = useState<number | null>(null)
  const [banTarget, setBanTarget] = useState<{ appId: number; userId: number; name: string } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [detailApp, setDetailApp] = useState<ApplicationAdmin | null>(null)

  async function handleReview(app: ApplicationAdmin, status: 'ACCEPTED' | 'REJECTED') {
    const updated = await api.reviewApplication(festival.id, app.id, status)
    onReviewed({ ...app, status: updated.status })
    const name = `${app.applicant.first_name} ${app.applicant.last_name}`
    toast({ message: t(status === 'ACCEPTED' ? 'festival.review.toastAccepted' : 'festival.review.toastRejected', { name }), tone: status === 'ACCEPTED' ? 'success' : 'neutral' })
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
    toast({ message: t('festival.review.toastBanned', { name: banTarget.name }), tone: 'danger', actionLabel: t('festival.undo.undo'), onAction: onUndo })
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
        toast({ message: t('festival.review.toastUnbanned', { name: `${app.applicant.first_name} ${app.applicant.last_name}` }), tone: 'neutral' })
        setConfirm(null)
      },
    })
  }

  const teamIds = new Set(festivalTeams.map(tm => tm.id))

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <p className="text-sm text-ink-secondary">{t('dashboard.applications.count', { count: apps.length })}</p>
        <div className="flex items-center gap-1 bg-sunken rounded-lg p-0.5 text-xs">
          <button
            onClick={() => setPendingOnly(true)}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${pendingOnly ? 'bg-surface text-ink shadow-sm' : 'text-ink-secondary hover:text-ink'}`}
          >
            {t('festival.review.pending')}
          </button>
          <button
            onClick={() => setPendingOnly(false)}
            className={`px-3 py-1 rounded-md font-medium transition-colors ${!pendingOnly ? 'bg-surface text-ink shadow-sm' : 'text-ink-secondary hover:text-ink'}`}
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
              <h3 className="font-semibold text-ink">{team.name}</h3>
              <div className="flex items-center gap-3">
                {isOrganizer && pendingApps.length > 0 && (
                  <button
                    onClick={() => handleAcceptAll(team.id, pendingApps)}
                    disabled={isAcceptingAll}
                    className="text-xs font-medium text-success hover:text-success transition-colors disabled:opacity-50"
                  >
                    {isAcceptingAll ? t('festival.review.accepting') : t('festival.review.acceptAll', { count: pendingApps.length })}
                  </button>
                )}
                <CapacityGauge accepted={accepted} capacity={team.capacity} />
              </div>
            </div>

            {teamApps.length === 0 ? (
              <p className="text-sm text-ink-muted pl-1">{pendingOnly ? t('festival.review.noPendingTeam') : t('festival.review.noAppsTeam')}</p>
            ) : (
              <div className="border border-line rounded-sm overflow-hidden">
                {teamApps.map(app => {
                  const thisChoice = app.team_choices.find(tc => tc.team_id === team.id)!
                  const otherChoices = app.team_choices.filter(tc => tc.team_id !== team.id)
                  const veteran = priorEditionsLabel(app.prior_accepted_count)
                  return (
                    <div key={app.id} className={`px-4 py-3 border-b border-line-subtle last:border-0 transition-colors ${app.is_banned ? 'bg-danger-bg/40' : 'hover:bg-sunken'}`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-medium text-ink">
                            {app.applicant.first_name} {app.applicant.last_name}
                          </p>
                          <span className={`text-xs font-medium px-1.5 py-0.5 rounded-full ${thisChoice.order === 0 ? 'bg-action/10 text-action' : 'bg-sunken text-ink-secondary'}`}>
                            {t('festival.review.nthChoice', { ordinal: ordinal(thisChoice.order + 1) })}
                          </span>
                          {veteran && (
                            <span
                              className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-success-bg text-success"
                              title={t('festival.review.priorTitle', { count: app.prior_accepted_count })}
                            >
                              {veteran}
                            </span>
                          )}
                          {app.is_banned && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-danger-bg text-danger">{t('festival.appDetail.banned')}</span>}
                          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${APP_STATUS_STYLES[app.status] ?? 'bg-sunken text-ink-secondary'}`}>
                            {statusLabel(app.status)}
                          </span>
                        </div>
                        <p className="text-xs text-ink-muted mt-0.5">
                          {app.applicant.age != null ? t('festival.appDetail.age', { count: app.applicant.age }) : ''}
                          {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
                          {app.applicant.location ?? ''}
                        </p>
                        {otherChoices.length > 0 && (
                          <p className="text-xs text-ink-muted mt-1">
                            {t('festival.review.also', { list: otherChoices.map(tc => `${tc.team_name} (${ordinal(tc.order + 1)})`).join(', ') })}
                          </p>
                        )}
                        {app.teammate_preference && (
                          <p className="text-xs text-ink-muted mt-1 italic">"{app.teammate_preference}"</p>
                        )}
                      </div>
                      {/* Actions: their own row, grouped — never crammed inline with the data on touch. */}
                      <div className="flex gap-2 flex-wrap mt-2.5 pt-2.5 border-t border-line-subtle sm:mt-2 sm:border-t-0 sm:pt-0 sm:justify-end">
                        <Button variant="secondary" size="lg" className="w-full sm:w-auto sm:!h-7 sm:!px-2.5 sm:text-xs sm:flex-none" onClick={() => setDetailApp(app)}>
                          {t('festival.review.view')}
                        </Button>
                        {isOrganizer && (
                          <div className="flex w-full sm:w-auto sm:flex-none rounded-sm border border-line-strong overflow-hidden divide-x divide-line-strong">
                            {app.status === 'PENDING' && !app.is_banned && (
                              <>
                                <Button variant="primary" size="lg" className="!rounded-none !border-0 sm:!h-7 sm:!px-2.5 sm:text-xs sm:bg-success sm:hover:bg-success min-w-0 flex-1 sm:flex-none" onClick={() => handleReview(app, 'ACCEPTED')}>
                                  {t('festival.review.accept')}
                                </Button>
                                <Button variant="secondary" size="lg" className="!rounded-none !border-0 sm:!h-7 sm:!px-2.5 sm:text-xs !text-danger min-w-0 flex-1 sm:flex-none" onClick={() => handleReview(app, 'REJECTED')}>
                                  {t('festival.review.reject')}
                                </Button>
                              </>
                            )}
                            {app.is_banned ? (
                              <Button variant="secondary" size="lg" className="!rounded-none !border-0 sm:!h-7 sm:!px-2.5 sm:text-xs min-w-0 flex-1 sm:flex-none" onClick={() => handleUnban(app)}>
                                {t('festival.review.unban')}
                              </Button>
                            ) : (
                              <Button variant="danger" size="lg" className="!rounded-none !border-0 sm:!h-7 sm:!px-2.5 sm:text-xs min-w-0 flex-1 sm:flex-none" onClick={() => setBanTarget({ appId: app.id, userId: app.applicant_id, name: `${app.applicant.first_name} ${app.applicant.last_name}` })}>
                                {t('festival.review.ban')}
                              </Button>
                            )}
                          </div>
                        )}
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
            <h3 className="font-semibold text-ink-secondary">{t('festival.review.noTeamPref')}</h3>
            <div className="border border-line rounded-sm overflow-hidden">
              {orphans.map(app => (
                <div key={app.id} className="px-4 py-3 border-b border-line-subtle last:border-0 hover:bg-sunken">
                  <p className="text-sm font-medium text-ink">{app.applicant.first_name} {app.applicant.last_name}</p>
                </div>
              ))}
            </div>
          </div>
        )
      })()}

      {banTarget && <BanModal name={banTarget.name} onConfirm={handleBan} onCancel={() => setBanTarget(null)} />}
      {confirm && <ConfirmModal title={confirm.title} message={confirm.message} confirmLabel={confirm.label} onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />}
      {detailApp && (
        <ApplicationDetailModal
          festivalId={festival.id}
          app={detailApp}
          isAdmin={isOrganizer}
          onClose={() => setDetailApp(null)}
          onReview={async status => { await handleReview(detailApp, status); setDetailApp(null) }}
          onBan={() => { setBanTarget({ appId: detailApp.id, userId: detailApp.applicant_id, name: `${detailApp.applicant.first_name} ${detailApp.applicant.last_name}` }); setDetailApp(null) }}
          onUnban={() => { handleUnban(detailApp); setDetailApp(null) }}
        />
      )}
    </div>
  )
}

// ── Applications section ──────────────────────────────────────────────────────

function ApplicationsSection({
  festival, apps, festivalTeams, isOrganizer, isAdmin, onReviewed, onBanned, onUnbanned, onTransitioned, onUndo,
}: {
  festival: Festival
  apps: ApplicationAdmin[]
  festivalTeams: FestivalTeam[]
  isOrganizer: boolean
  isAdmin: boolean
  onReviewed: (updated: ApplicationAdmin) => void
  onBanned: (ban: Ban, userId: number) => void
  onUnbanned: (userId: number) => void
  onTransitioned: (f: Festival) => void
  onUndo: () => Promise<void>
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [page, setPage] = useState(0)
  const [banTarget, setBanTarget] = useState<{ appId: number; userId: number; name: string } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [detailApp, setDetailApp] = useState<ApplicationAdmin | null>(null)
  const [closing, setClosing] = useState(false)

  const canView = ['OPEN', 'REVIEWING', 'CLOSED'].includes(festival.status)

  useEffect(() => { setPage(0) }, [apps.length])

  if (!canView) {
    return <EmptyState title={t('festival.apps.notOpen')} />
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
        onUndo={onUndo}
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
    toast({ message: t('festival.review.toastBanned', { name: banTarget.name }), tone: 'danger', actionLabel: t('festival.undo.undo'), onAction: onUndo })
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

  async function doClose() {
    onTransitioned(await api.transitionFestival(festival.id, 'REVIEWING'))
    setClosing(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="text-sm text-ink-secondary">
          {t('dashboard.applications.count', { count: apps.length })}
          {totalPages > 1 && ` · ${t('festival.apps.page', { page: page + 1, total: totalPages })}`}
        </p>
      </div>

      {festival.status === 'OPEN' && (
        <div className="flex items-center justify-between gap-4 rounded-md border border-info/30 bg-info-bg px-4 py-3 flex-wrap">
          <p className="text-body-sm text-info">{t('festival.apps.closeHint')}</p>
          {isOrganizer && <Button variant="secondary" size="lg" onClick={() => setClosing(true)}>{t('festival.apps.closeRegistration')}</Button>}
        </div>
      )}

      {apps.length === 0 ? (
        <EmptyState title={t('dashboard.applications.empty')} />
      ) : (
        <>
          {/* Pointer: real columns. Touch: stacked cards, actions on their own grouped row. */}
          <div className="hidden lg:block border border-line rounded-sm overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-sunken border-b border-line">
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted w-10">#</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.apps.col.applicant')}</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.apps.col.teams')}</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.apps.col.applied')}</th>
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.apps.col.status')}</th>
                  <th className="px-4 py-2.5 w-40" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {slice.map((app, i) => (
                  <tr key={app.id} className={`hover:bg-sunken transition-colors ${app.is_banned ? 'bg-danger-bg/40' : ''}`}>
                    <td className="px-4 py-3 text-xs text-ink-muted tabular-nums">{offset + i + 1}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-ink">{app.applicant.first_name} {app.applicant.last_name}</p>
                        {priorEditionsLabel(app.prior_accepted_count) && (
                          <Badge tone="success" className="!text-xs">{priorEditionsLabel(app.prior_accepted_count)}</Badge>
                        )}
                        {app.is_banned && <Badge tone="danger" className="!text-xs">{t('festival.appDetail.banned')}</Badge>}
                      </div>
                      <p className="text-xs text-ink-muted">
                        {app.applicant.age != null ? t('festival.appDetail.age', { count: app.applicant.age }) : ''}
                        {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
                        {app.applicant.location ?? ''}
                      </p>
                      {app.teammate_preference && (
                        <p className="text-xs text-ink-muted italic mt-0.5">"{app.teammate_preference}"</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {app.team_choices.map(tc => (
                          <span key={tc.team_id} className="text-xs px-1.5 py-0.5 rounded bg-sunken text-ink-secondary">
                            {tc.team_name}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted">{fmt(app.applied_at)}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={app.status as Status} label={statusLabel(app.status)} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2 flex-wrap justify-end">
                        <Button variant="secondary" size="md" className="!h-7 !px-2.5 text-xs" onClick={() => setDetailApp(app)}>
                          {t('festival.review.view')}
                        </Button>
                        {isAdmin && (
                          app.is_banned ? (
                            <Button variant="secondary" size="md" className="!h-7 !px-2.5 text-xs" onClick={() => handleUnban(app)}>
                              {t('festival.review.unban')}
                            </Button>
                          ) : (
                            <Button variant="danger" size="md" className="!h-7 !px-2.5 text-xs" onClick={() => setBanTarget({ appId: app.id, userId: app.applicant_id, name: `${app.applicant.first_name} ${app.applicant.last_name}` })}>
                              {t('festival.review.ban')}
                            </Button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:hidden flex flex-col gap-2">
            {slice.map((app, i) => (
              <div key={app.id} className={`rounded-md border border-line p-3 ${app.is_banned ? 'bg-danger-bg/40' : 'bg-surface'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs text-ink-muted tabular-nums">{offset + i + 1}</span>
                      <p className="font-medium text-ink truncate">{app.applicant.first_name} {app.applicant.last_name}</p>
                    </div>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {app.applicant.age != null ? t('festival.appDetail.age', { count: app.applicant.age }) : ''}
                      {app.applicant.age != null && app.applicant.location ? ' · ' : ''}
                      {app.applicant.location ?? ''}
                      {' · '}{fmt(app.applied_at)}
                    </p>
                  </div>
                  <StatusPill status={app.status as Status} label={statusLabel(app.status)} className="shrink-0" />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  {priorEditionsLabel(app.prior_accepted_count) && (
                    <Badge tone="success" className="!text-xs">{priorEditionsLabel(app.prior_accepted_count)}</Badge>
                  )}
                  {app.is_banned && <Badge tone="danger" className="!text-xs">{t('festival.appDetail.banned')}</Badge>}
                  {app.team_choices.map(tc => (
                    <span key={tc.team_id} className="text-xs px-1.5 py-0.5 rounded bg-sunken text-ink-secondary">{tc.team_name}</span>
                  ))}
                </div>
                {app.teammate_preference && (
                  <p className="text-xs text-ink-muted italic mt-1.5">"{app.teammate_preference}"</p>
                )}
                <div className="flex gap-2 mt-3 pt-2.5 border-t border-line-subtle">
                  <Button variant="secondary" size="lg" className="flex-1" onClick={() => setDetailApp(app)}>
                    {t('festival.review.view')}
                  </Button>
                  {isAdmin && (
                    app.is_banned ? (
                      <Button variant="secondary" size="lg" className="flex-1" onClick={() => handleUnban(app)}>
                        {t('festival.review.unban')}
                      </Button>
                    ) : (
                      <Button variant="danger" size="lg" className="flex-1" onClick={() => setBanTarget({ appId: app.id, userId: app.applicant_id, name: `${app.applicant.first_name} ${app.applicant.last_name}` })}>
                        {t('festival.review.ban')}
                      </Button>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-xs text-ink-muted">
                {t('festival.apps.range', { from: offset + 1, to: Math.min(offset + PAGE_SIZE, apps.length), total: apps.length })}
              </span>
              <div className="flex gap-2">
                <button onClick={() => setPage(p => p - 1)} disabled={page === 0}
                  className="px-3 py-1.5 rounded-lg border border-line text-ink-secondary text-xs hover:bg-sunken transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  {t('festival.apps.prev')}
                </button>
                <button onClick={() => setPage(p => p + 1)} disabled={page >= totalPages - 1}
                  className="px-3 py-1.5 rounded-lg border border-line text-ink-secondary text-xs hover:bg-sunken transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  {t('festival.apps.next')}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {banTarget && <BanModal name={banTarget.name} onConfirm={handleBan} onCancel={() => setBanTarget(null)} />}
      {confirm && <ConfirmModal title={confirm.title} message={confirm.message} confirmLabel={confirm.label} onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />}
      {closing && (
        <ConfirmModal
          title={t('festival.apps.closeRegistration')}
          message={transitionConfirmMsg('OPEN')}
          confirmLabel={t('festival.apps.closeRegistration')}
          onConfirm={doClose}
          onCancel={() => setClosing(false)}
        />
      )}
      {detailApp && (
        <ApplicationDetailModal
          festivalId={festival.id}
          app={detailApp}
          isAdmin={isAdmin}
          onClose={() => setDetailApp(null)}
          onBan={() => { setBanTarget({ appId: detailApp.id, userId: detailApp.applicant_id, name: `${detailApp.applicant.first_name} ${detailApp.applicant.last_name}` }); setDetailApp(null) }}
          onUnban={() => { handleUnban(detailApp); setDetailApp(null) }}
        />
      )}
    </div>
  )
}

// ── Form section ──────────────────────────────────────────────────────────────

const QUESTION_TYPE_CODES = ['short_text', 'long_text', 'yes_no', 'select', 'multi_select'] as const
const questionTypeLabel = (type: string) => i18n.t(`festival.form.qtype.${type}`)

const hasChoices = (type: string) => type === 'select' || type === 'multi_select'

function SortableQuestionRow({
  question, isAdmin, isFirst, isLast, onEdit, onDelete, onMoveUp, onMoveDown,
}: {
  question: FormQuestion
  isAdmin: boolean
  isFirst: boolean
  isLast: boolean
  onEdit: (q: FormQuestion, text: string, type: string, choices: string[], required: boolean) => Promise<void>
  onDelete: (q: FormQuestion) => void
  onMoveUp: () => void
  onMoveDown: () => void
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
    <div ref={setNodeRef} style={style} className="py-3 border-b border-line-subtle last:border-0">
      {editing ? (
        <div className="space-y-2">
          <input
            ref={inputRef}
            value={text}
            onChange={e => { setText(e.target.value); setError('') }}
            placeholder={t('festival.form.questionText')}
            className="w-full rounded-lg border border-action/40 px-3 py-1.5 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={type}
              onChange={e => setType(e.target.value as FormQuestion['type'])}
              className="rounded-lg border border-line-strong px-2 py-1 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
            >
              {QUESTION_TYPE_CODES.map(v => (
                <option key={v} value={v}>{questionTypeLabel(v)}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-ink-secondary cursor-pointer">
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
              className="w-full rounded-lg border border-line-strong px-3 py-1.5 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
            />
          )}
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex gap-3">
            <button onClick={handleSave} disabled={saving}
              className="text-xs font-medium text-action hover:text-ink disabled:opacity-50">
              {saving ? '…' : t('common.save')}
            </button>
            <button onClick={cancelEdit}
              className="text-xs font-medium text-ink-muted hover:text-ink-secondary">
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          {isAdmin && (
            <div className="flex items-center gap-1 shrink-0 mt-0.5">
              <IconButton
                variant="ghost" size="touch"
                aria-label={t('festival.form.moveUp', { text: question.text })}
                disabled={isFirst}
                onClick={onMoveUp}
              >↑</IconButton>
              <IconButton
                variant="ghost" size="touch"
                aria-label={t('festival.form.moveDown', { text: question.text })}
                disabled={isLast}
                onClick={onMoveDown}
              >↓</IconButton>
              <button
                {...attributes} {...listeners}
                className="hidden lg:inline-flex text-ink-muted hover:text-ink-secondary cursor-grab active:cursor-grabbing touch-none p-1"
                aria-label={t('festival.form.dragReorder')}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <circle cx="5" cy="4" r="1.5"/><circle cx="5" cy="8" r="1.5"/><circle cx="5" cy="12" r="1.5"/>
                  <circle cx="11" cy="4" r="1.5"/><circle cx="11" cy="8" r="1.5"/><circle cx="11" cy="12" r="1.5"/>
                </svg>
              </button>
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm text-ink">{question.text}</p>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xs text-ink-muted">{questionTypeLabel(question.type)}</span>
              {question.required && <span className="text-xs text-danger">{t('festival.form.required')}</span>}
              {hasChoices(question.type) && question.choices.length > 0 && (
                <span className="text-xs text-ink-muted">— {question.choices.join(', ')}</span>
              )}
            </div>
          </div>
          {isAdmin && (
            <div className="flex items-center gap-3 shrink-0">
              <button onClick={() => setEditing(true)}
                className="text-xs font-medium text-action hover:text-ink transition-colors">
                {t('common.edit')}
              </button>
              <button onClick={() => onDelete(question)}
                className="text-xs font-medium text-danger hover:text-danger transition-colors">
                {t('common.delete')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function FormSection({ festivalId, festivalStatus, isAdmin, form, onUndo }: {
  festivalId: number
  festivalStatus: string
  isAdmin: boolean
  form: FestivalForm | null
  onUndo: () => Promise<void>
}) {
  const toast = useToast()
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

  async function handleMove(q: FormQuestion, direction: -1 | 1) {
    const idx = questions.findIndex(x => x.id === q.id)
    const newIdx = idx + direction
    if (newIdx < 0 || newIdx >= questions.length) return
    const reordered = arrayMove(questions, idx, newIdx)
    setQuestions(reordered)
    try {
      const updated = await api.reorderQuestions(festivalId, reordered.map(x => x.id))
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
        toast({ message: t('festival.form.toastDeleted'), tone: 'danger', actionLabel: t('festival.undo.undo'), onAction: onUndo })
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
        <h2 className="text-base font-semibold text-ink">{t('festival.form.title')}</h2>
        <p className="text-sm text-ink-secondary mt-0.5">{t('festival.form.subtitle')}</p>
      </div>

      {locked && (
        <div className="bg-warning-bg border border-warning/40 rounded-lg px-4 py-3 text-sm text-warning">
          {t('festival.form.locked', { status: statusLabel(festivalStatus).toLowerCase() })}
        </div>
      )}

      {form?.previous_edition_name && !locked && isAdmin && (
        <div className="flex items-center justify-between bg-info-bg border border-info/30 rounded-lg px-4 py-3">
          <p className="text-sm text-action">
            <Trans i18nKey="festival.form.copyFrom" values={{ name: form.previous_edition_name }} components={{ b: <strong /> }} />
          </p>
          <button
            onClick={() => handleCopy(false)}
            disabled={copyLoading}
            className="text-sm font-medium text-action hover:text-ink disabled:opacity-50 shrink-0 ml-4"
          >
            {copyLoading ? '…' : t('festival.form.copy')}
          </button>
        </div>
      )}
      {copyError && <p className="text-sm text-danger">{copyError}</p>}

      <div className="bg-surface border border-line rounded-sm overflow-hidden">
        {questions.length === 0 ? (
          <p className="text-sm text-ink-muted px-4 py-6 text-center">{t('festival.form.noQuestions')}</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={questions.map(q => q.id)} strategy={verticalListSortingStrategy}>
              <div className="px-4">
                {questions.map((q, idx) => (
                  <SortableQuestionRow
                    key={q.id}
                    question={q}
                    isAdmin={isAdmin && !locked}
                    isFirst={idx === 0}
                    isLast={idx === questions.length - 1}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onMoveUp={() => handleMove(q, -1)}
                    onMoveDown={() => handleMove(q, 1)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {isAdmin && !locked && (
        <div className="bg-surface border border-line rounded-sm p-4 space-y-3">
          <p className="text-sm font-medium text-ink">{t('festival.form.addQuestion')}</p>
          <input
            value={newText}
            onChange={e => { setNewText(e.target.value); setAddError('') }}
            placeholder={t('festival.form.questionText')}
            onKeyDown={e => { if (e.key === 'Enter') handleAdd() }}
            className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
          />
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={newType}
              onChange={e => setNewType(e.target.value)}
              className="rounded-lg border border-line-strong px-2 py-1.5 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
            >
              {QUESTION_TYPE_CODES.map(v => (
                <option key={v} value={v}>{questionTypeLabel(v)}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-ink-secondary cursor-pointer">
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
              className="w-full rounded-lg border border-line-strong px-3 py-1.5 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
            />
          )}
          {addError && <p className="text-xs text-danger">{addError}</p>}
          <button
            onClick={handleAdd}
            disabled={adding || !newText.trim()}
            className="text-sm font-medium text-action hover:text-ink disabled:opacity-50 transition-colors"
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
  team, isAdmin, isFirst, isLast, onEdit, onDelete, onMoveUp, onMoveDown,
}: {
  team: FestivalTeam
  isAdmin: boolean
  isFirst: boolean
  isLast: boolean
  onEdit: (team: FestivalTeam, name: string, capacity: number, swapLocked: boolean) => Promise<void>
  onDelete: (team: FestivalTeam) => void
  onMoveUp: () => void
  onMoveDown: () => void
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
    <div ref={setNodeRef} style={style} className="flex items-center gap-3 py-2.5 border-b border-line-subtle last:border-0">
      {isAdmin && (
        <div className="flex items-center gap-1 shrink-0">
          <IconButton
            variant="ghost" size="touch"
            aria-label={t('festival.teams.moveUp', { name: team.name })}
            disabled={isFirst}
            onClick={onMoveUp}
          >↑</IconButton>
          <IconButton
            variant="ghost" size="touch"
            aria-label={t('festival.teams.moveDown', { name: team.name })}
            disabled={isLast}
            onClick={onMoveDown}
          >↓</IconButton>
          <button
            {...attributes} {...listeners}
            className="hidden lg:inline-flex text-ink-muted hover:text-ink-secondary cursor-grab active:cursor-grabbing touch-none p-1"
            aria-label={t('festival.form.dragReorder')}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
              <circle cx="5" cy="4" r="1.5"/><circle cx="5" cy="8" r="1.5"/><circle cx="5" cy="12" r="1.5"/>
              <circle cx="11" cy="4" r="1.5"/><circle cx="11" cy="8" r="1.5"/><circle cx="11" cy="12" r="1.5"/>
            </svg>
          </button>
        </div>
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
              className="flex-1 min-w-0 rounded-lg border border-action/40 px-2 py-1 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
            />
            <input
              type="number"
              min="0"
              value={capacity}
              onChange={e => setCapacity(Math.max(0, Number(e.target.value)))}
              title={t('festival.teams.capacityTitle')}
              placeholder="0"
              className="w-20 rounded-lg border border-action/40 px-2 py-1 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
            />
            <label className="flex items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={swapLocked}
                onChange={e => setSwapLocked(e.target.checked)}
                className="h-4 w-4 rounded border-line-strong text-action focus:ring-action-focus"
              />
              <span title={t('festival.teams.noSwapsTitle')}>{t('festival.teams.noSwaps')}</span>
            </label>
            <button onClick={handleSave} disabled={saving}
              className="text-xs font-medium text-action hover:text-ink disabled:opacity-50">
              {saving ? '…' : t('common.save')}
            </button>
            <button onClick={cancelEdit}
              className="text-xs font-medium text-ink-muted hover:text-ink-secondary">
              {t('common.cancel')}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-sm text-ink">{team.name}</span>
            <span className="text-xs text-ink-muted">{team.capacity > 0 ? t('festival.teams.spots', { count: team.capacity }) : t('festival.teams.unlimited')}</span>
            {team.swap_locked && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sunken text-ink-secondary" title={t('festival.teams.noSwapsTitle')}>
                {t('festival.teams.noSwapsBadge')}
              </span>
            )}
          </div>
        )}
        {error && <p className="text-xs text-danger mt-0.5">{error}</p>}
      </div>
      {isAdmin && !editing && (
        <div className="flex items-center gap-3 shrink-0">
          <button onClick={() => setEditing(true)}
            className="text-xs font-medium text-action hover:text-ink transition-colors">
            {t('common.edit')}
          </button>
          <button onClick={() => onDelete(team)}
            className="text-xs font-medium text-danger hover:text-danger transition-colors">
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
        className="text-xs text-ink-muted hover:text-action transition-colors mt-0.5"
      >
        {triggerLabel} ›
      </button>
    )
  }

  return (
    <div className="mt-2 ml-6 p-3 bg-sunken rounded-lg border border-line space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-ink-secondary uppercase tracking-wide">
          {t('festival.req.title', { name: team.name })}
        </p>
        <button onClick={() => setOpen(false)} className="text-sm text-ink-muted hover:text-ink-secondary leading-none">×</button>
      </div>

      {/* Saved requirements as pills */}
      {reqs === null && <p className="text-xs text-ink-muted">{t('common.loadingText')}</p>}

      {reqs !== null && (
        <div className="space-y-1.5">
          {reqs.length === 0 ? (
            <p className="text-xs text-ink-muted italic">{t('festival.req.empty')}</p>
          ) : (
            reqs.map(req => (
              <div key={req.id} className="flex items-center gap-2 bg-surface border border-line rounded-lg px-3 py-2">
                <div className="flex-1 min-w-0 text-xs text-ink">
                  <span className="font-medium">{req.question_text}</span>
                  <span className="text-ink-muted"> = </span>
                  <span className="text-action">{req.accepted.join(` ${t('festival.req.or')} `)}</span>
                </div>
                <button
                  onClick={() => handleDelete(req)}
                  disabled={removing === req.id}
                  className="text-xs text-danger hover:text-danger disabled:opacity-40 shrink-0 transition-colors"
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
        <p className="text-xs text-ink-muted">{t('festival.req.noGateable')}</p>
      ) : (
        <div className="pt-2 border-t border-line space-y-2">
          <p className="text-xs font-medium text-ink-secondary">{t('festival.req.add')}</p>
          <select
            value={questionId}
            onChange={e => { setQuestionId(e.target.value ? Number(e.target.value) : ''); setAccepted([]) }}
            className="w-full rounded-lg border border-line-strong px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-action-focus bg-surface"
          >
            <option value="">{t('festival.req.selectQuestion')}</option>
            {gated.map(q => (
              <option key={q.id} value={q.id}>{q.text}</option>
            ))}
          </select>

          {choices.length > 0 && (
            <>
              <p className="text-xs text-ink-muted">{t('festival.req.mustAnswer')}</p>
              <div className="flex flex-wrap gap-2">
                {choices.map(c => (
                  <label
                    key={c}
                    className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors select-none
                      ${accepted.includes(c)
                        ? 'border-action/60 bg-action/10 text-action'
                        : 'border-line bg-surface text-ink-secondary hover:border-line-strong'}`}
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

          {error && <p className="text-xs text-danger">{error}</p>}

          <button
            onClick={handleAdd}
            disabled={saving || !questionId || accepted.length === 0}
            className="w-full rounded-lg bg-action text-action-on text-xs font-medium py-2 hover:bg-action-hover disabled:opacity-40 transition-colors"
          >
            {saving ? t('account.saving') : t('festival.req.save')}
          </button>
        </div>
      )}
    </div>
  )
}

function TeamsSection({ festivalId, teams, questions, isAdmin, onTeamsChange, onUndo }: {
  festivalId: number
  teams: FestivalTeam[]
  questions: FormQuestion[]
  isAdmin: boolean
  onTeamsChange: (teams: FestivalTeam[]) => void
  onUndo: () => Promise<void>
}) {
  const { t } = useTranslation()
  const toast = useToast()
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

  async function handleMove(team: FestivalTeam, direction: -1 | 1) {
    const idx = teams.findIndex(x => x.id === team.id)
    const newIdx = idx + direction
    if (newIdx < 0 || newIdx >= teams.length) return
    const reordered = arrayMove(teams, idx, newIdx)
    onTeamsChange(reordered)
    try {
      const updated = await api.reorderTeams(festivalId, reordered.map(x => x.id))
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
        toast({ message: t('festival.teams.toastDeleted', { name: team.name }), tone: 'danger', actionLabel: t('festival.undo.undo'), onAction: onUndo })
        setConfirm(null)
      },
    })
  }

  return (
    <div className="space-y-6">
      <div className="bg-surface border border-line rounded-sm p-5">
        {teams.length === 0 ? (
          <p className="text-sm text-ink-muted mb-4">{t('festival.teams.empty')}</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={teams.map(t => t.id)} strategy={verticalListSortingStrategy}>
              {teams.map((team, idx) => (
                <div key={team.id} className="border-b border-line-subtle last:border-0 pb-2 mb-1">
                  <SortableTeamRow
                    team={team}
                    isAdmin={isAdmin}
                    isFirst={idx === 0}
                    isLast={idx === teams.length - 1}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onMoveUp={() => handleMove(team, -1)}
                    onMoveDown={() => handleMove(team, 1)}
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
          <div className="pt-4 mt-2 border-t border-line-subtle space-y-2">
            <div className="flex items-start gap-2">
              <input
                value={newName}
                onChange={e => { setNewName(e.target.value); setAddError('') }}
                onKeyDown={e => { if (e.key === 'Enter') handleAdd() }}
                placeholder={t('festival.teams.newTeamName')}
                className="flex-1 rounded-sm border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
              />
              <input
                type="number"
                min="0"
                value={newCapacity || ''}
                onChange={e => setNewCapacity(Math.max(0, Number(e.target.value)))}
                placeholder="0"
                title={t('festival.teams.capacityTitle')}
                className="w-20 rounded-sm border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus shrink-0"
              />
              <button
                onClick={handleAdd}
                disabled={!newName.trim() || adding}
                className="rounded-sm bg-action text-action-on px-4 py-2 text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-50 shrink-0"
              >
                {adding ? '…' : t('festival.teams.add')}
              </button>
            </div>
            <p className="text-xs text-ink-muted">{t('festival.teams.capacityHint')}</p>
          </div>
        )}
        {addError && <p className="text-xs text-danger mt-1.5">{addError}</p>}
      </div>

      <p className="text-xs text-ink-muted">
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
    <div className={`border rounded-sm p-4 transition-colors ${rule.enabled ? 'border-action/40 bg-action/5' : 'border-line'}`}>
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={rule.enabled}
          disabled={saving}
          onChange={e => save(e.target.checked, value)}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-line-strong text-action focus:ring-action-focus"
        />
        <span>
          <span className="block text-sm font-medium text-ink">{rule.label}</span>
          <span className="block text-xs text-ink-secondary mt-0.5">{rule.help}</span>
        </span>
      </label>

      {/* Inputs stay editable while off, so a rule can be tuned before switching it on. */}
      <div className="mt-3 pl-8 flex flex-wrap items-center gap-3">
        {Object.entries(rule.inputs).map(([name, spec]) => (
          <label key={name} className="flex items-center gap-2 text-xs text-ink-secondary">
            {spec.label}
            <input
              type="number"
              min={spec.min}
              value={value[name] ?? spec.min}
              disabled={saving}
              onChange={e => setValue({ ...value, [name]: Number(e.target.value) })}
              onBlur={() => { if (value[name] !== rule.value[name]) save(rule.enabled, value) }}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
              className="w-20 rounded-lg border border-line-strong px-2 py-1.5 text-sm text-ink focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
            />
          </label>
        ))}
        {!rule.enabled && <span className="text-xs text-ink-muted">{t('festival.rules.offKept')}</span>}
      </div>

      {error && <p className="mt-2 pl-8 text-xs text-danger">{error}</p>}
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

  if (error) return <p className="text-sm text-danger">{error}</p>
  if (!rules) return <SkeletonRows count={4} />

  return (
    <div className="space-y-4">
      <p className="rounded-md border border-warning/30 bg-warning-bg px-4 py-3 text-body-sm text-warning">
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
        className={`${base} border-line-strong text-ink-secondary hover:bg-sunken`}
      >
        ↶<span className="hidden sm:inline ml-1.5">{t('festival.undo.undo')}</span>
      </button>
      <button
        onClick={() => apply('redo')}
        disabled={!canRedo}
        title={state?.redo_label ? t('festival.undo.redoTitle', { label: state.redo_label }) : t('festival.undo.nothingRedo')}
        className={`${base} border-line-strong text-ink-secondary hover:bg-sunken`}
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

  if (error && !detail) return <p className="text-sm text-danger">{error}</p>
  if (!detail) return <p className="text-ink-muted text-sm">{t('common.loadingText')}</p>

  const app = detail.current_application

  return (
    <div className="space-y-4">
      {detail.is_banned && (
        <p className="text-xs text-danger bg-danger-bg rounded-sm px-3 py-2">
          {detail.ban_reason ? t('festival.vol.bannedReason', { reason: detail.ban_reason }) : t('festival.vol.banned')}
        </p>
      )}

      <div className="space-y-4">
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-ink-secondary uppercase tracking-wide">{t('festival.vol.history')}</h4>
          <p className="text-xs text-ink-secondary">
            {t('festival.vol.applications', { count: detail.applied_count })}
          </p>
          {detail.accepted_editions.length === 0 ? (
            <p className="text-xs text-ink-muted">{t('festival.vol.noEarlier')}</p>
          ) : (
            <p className="text-xs text-ink-secondary">{t('festival.vol.acceptedOn', { list: detail.accepted_editions.join(' · ') })}</p>
          )}
        </div>

        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-ink-secondary uppercase tracking-wide">{t('festival.vol.thisEdition')}</h4>
          {!app ? (
            <p className="text-xs text-ink-muted">{t('festival.vol.didNotApply')}</p>
          ) : (
            <>
              <p className="text-xs text-ink-secondary flex items-center gap-1.5 flex-wrap">
                <StatusPill status={app.status as Status} label={statusLabel(app.status)} />
                <span className="text-ink-muted">{t('festival.vol.appliedShort', { date: new Date(app.applied_at).toLocaleDateString(i18n.language) })}</span>
              </p>
              {app.team_choices.length > 0 && (
                <p className="text-xs text-ink-secondary">
                  {app.team_choices.map(c => `${c.order + 1}. ${c.team_name}`).join(' · ')}
                </p>
              )}
              {app.teammate_preference && (
                <p className="text-xs text-ink-secondary">{t('festival.vol.wantsWith', { name: app.teammate_preference })}</p>
              )}
            </>
          )}
        </div>
      </div>

      {app && app.answers.length > 0 && (
        <details className="space-y-1">
          <summary className="text-xs font-semibold text-ink-secondary uppercase tracking-wide cursor-pointer">
            {t('festival.vol.formAnswers', { count: app.answers.length })}
          </summary>
          {app.answers.map(a => (
            <p key={a.question_id} className="text-xs text-ink-secondary">
              <span className="text-ink-muted">{a.question_text}: </span>{a.answer || '—'}
            </p>
          ))}
        </details>
      )}

      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold text-ink-secondary uppercase tracking-wide">{t('festival.vol.scheduleTitle')}</h4>
        {error && <p className="text-sm text-danger">{error}</p>}

        {/* Why a schedule is missing is worth saying out loud — a blank block reads as a bug. */}
        {!app && <p className="text-xs text-ink-muted">{t('festival.vol.noApplySchedule')}</p>}
        {app && app.status !== 'ACCEPTED' && (
          <p className="text-xs text-ink-muted">
            {t('festival.vol.notAccepted', { status: statusLabel(app.status).toLowerCase() })}
          </p>
        )}
        {app && app.status === 'ACCEPTED' && detail.shifts.length === 0 && (
          <p className="text-xs text-ink-muted">{t('festival.vol.acceptedNoShift')}</p>
        )}

        {detail.shifts.map(s => (
          <div key={s.assignment_id} className="rounded-sm border border-line">
            <div className="flex items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-ink truncate">{s.title || s.team_name || t('common.shift')}</span>
                <span className="block text-[11px] text-ink-muted tabular-nums">
                  {formatDay(toISODate(new Date(s.start)))} · {formatTime(s.start)}–{formatTime(s.end)}
                  {s.location ? ` · ${s.location}` : ''}
                </span>
              </span>
              {canSwap && (
                <button
                  onClick={() => startMove(s)}
                  disabled={busy}
                  className="shrink-0 min-h-11 px-3 rounded-sm border border-line-strong text-xs text-ink-secondary active:bg-sunken disabled:opacity-40"
                >
                  ⇄ {t('festival.vol.swap')}
                </button>
              )}
            </div>
            {moving?.assignment_id === s.assignment_id && allShifts && (
              <div className="border-t border-line-subtle bg-action/10 px-3 py-2">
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

  if (error) return <p className="text-sm text-danger">{error}</p>
  if (!roster) return <SkeletonRows />
  if (roster.length === 0) {
    return <EmptyState title={t('festival.vol.empty')} />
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
      <p className="text-sm text-ink-secondary">
        {t('festival.vol.summary', { count: roster.length, returning })}
      </p>

      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder={t('festival.vol.search')}
        className="w-full rounded-sm border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
      />

      <div className="hidden lg:block border border-line rounded-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-sunken border-b border-line">
              <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.vol.col.volunteer')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.vol.col.editionsDone')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.vol.col.thisEdition')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {shown.map(v => {
              const open = openId === v.user_id
              return (
              <tr
                key={v.user_id}
                onClick={() => { setOpenId(v.user_id); setPanelOpen(true) }}
                className={`cursor-pointer transition-colors ${open ? 'bg-action/10' : v.is_banned ? 'bg-danger-bg/40' : ''}`}
              >
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-ink">{v.first_name} {v.last_name}</p>
                    {v.is_banned && <Badge tone="danger">{t('festival.appDetail.banned')}</Badge>}
                  </div>
                  <p className="text-xs text-ink-muted">
                    {v.email}{v.location ? ` · ${v.location}` : ''}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {v.accepted_count === 0 ? (
                    <span className="text-xs text-ink-muted">{t('festival.vol.firstTime')}</span>
                  ) : (
                    <Badge tone="success">{v.accepted_count}×</Badge>
                  )}
                </td>
                <td className="px-4 py-3">
                  {v.current_status ? (
                    <StatusPill status={v.current_status as Status} label={statusLabel(v.current_status)} />
                  ) : (
                    <span className="text-xs text-ink-muted">{t('festival.vol.didNotApply')}</span>
                  )}
                </td>
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="lg:hidden flex flex-col gap-2">
        {shown.map(v => (
          <button
            key={v.user_id}
            onClick={() => { setOpenId(v.user_id); setPanelOpen(true) }}
            className={`rounded-md border border-line p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus ${
              openId === v.user_id ? 'bg-action/10' : v.is_banned ? 'bg-danger-bg/40' : 'bg-surface'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="font-medium text-ink truncate">{v.first_name} {v.last_name}</p>
                  {v.is_banned && <Badge tone="danger" className="!text-xs">{t('festival.appDetail.banned')}</Badge>}
                  {v.accepted_count > 0 && <Badge tone="success" className="!text-xs">{v.accepted_count}×</Badge>}
                </div>
                <p className="text-xs text-ink-muted mt-0.5 truncate">{v.email}{v.location ? ` · ${v.location}` : ''}</p>
              </div>
              <div className="shrink-0">
                {v.current_status ? (
                  <StatusPill status={v.current_status as Status} label={statusLabel(v.current_status)} />
                ) : (
                  <span className="text-xs text-ink-muted">{t('festival.vol.didNotApply')}</span>
                )}
              </div>
            </div>
          </button>
        ))}
      </div>

      {shown.length === 0 && <p className="text-ink-muted text-sm">{t('festival.vol.noMatch')}</p>}
      </div>

      <PanelShell open={panelOpen} onClose={() => { setPanelOpen(false); setOpenId(null) }}>
        {!selected ? (
          <p className="text-sm text-ink-muted">{t('festival.vol.pickVolunteer')}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-ink">{selected.first_name} {selected.last_name}</h2>
                {selected.is_banned && <Badge tone="danger">{t('festival.appDetail.banned')}</Badge>}
              </div>
              <p className="text-xs text-ink-muted">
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
    return <EmptyState title={t('festival.bans.empty')} />
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-secondary">{t('festival.bans.count', { count: bans.length })}</p>
      <div className="hidden lg:block border border-line rounded-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-sunken border-b border-line">
              <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.bans.col.user')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted">{t('festival.bans.col.reason')}</th>
              <th className="text-left px-4 py-2.5 text-xs font-medium text-ink-muted hidden sm:table-cell">{t('festival.bans.col.banned')}</th>
              <th className="px-4 py-2.5 w-20" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {bans.map(ban => (
              <tr key={ban.id} className="hover:bg-sunken transition-colors">
                <td className="px-4 py-3">
                  <p className="font-medium text-ink">{ban.first_name} {ban.last_name}</p>
                </td>
                <td className="px-4 py-3 text-sm text-ink-secondary max-w-xs">
                  <p className="truncate" title={ban.reason}>{ban.reason}</p>
                </td>
                <td className="px-4 py-3 text-xs text-ink-muted hidden sm:table-cell">{fmt(ban.created_at)}</td>
                <td className="px-4 py-3 text-right">
                  <Button variant="secondary" size="lg" onClick={() => handleUnban(ban)}>{t('festival.review.unban')}</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="lg:hidden flex flex-col gap-2">
        {bans.map(ban => (
          <div key={ban.id} className="rounded-md border border-line bg-surface p-3">
            <p className="font-medium text-ink">{ban.first_name} {ban.last_name}</p>
            <p className="text-xs text-ink-secondary mt-0.5">{ban.reason}</p>
            <p className="text-xs text-ink-muted mt-0.5">{fmt(ban.created_at)}</p>
            <Button variant="secondary" size="lg" className="w-full mt-2.5" onClick={() => handleUnban(ban)}>
              {t('festival.review.unban')}
            </Button>
          </div>
        ))}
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

  /** The Undo action a destructive-action toast carries — same global undo stack as the header controls. */
  async function performUndo() {
    try {
      const result = await api.undo(festival!.id)
      handleHistoryApplied(t('festival.undo.undid', { label: result.label }))
    } catch (err: any) {
      handleHistoryApplied(err?.detail ?? t('festival.undo.err'))
    }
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
      <div className="min-h-screen bg-canvas p-8">
        <SkeletonRows count={5} />
      </div>
    )
  }

  if (!festival || !currentUser) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <p className="text-ink-secondary text-sm">{t('festival.notFound')}</p>
      </div>
    )
  }

  const navItems: ConsoleNavItem[] = NAV_ITEMS.filter(item => !item.organizerOnly || isOrganizer).map(item => ({
    id: item.id,
    label: t(`festival.nav.${item.id}`) + (item.future ? ` (${t('festival.nav.soon')})` : ''),
    icon: item.icon,
    future: item.future,
    badge: item.id === 'applications' && apps.length > 0
      ? { count: apps.length }
      : item.id === 'teams'
      ? { count: festivalTeams.length }
      : item.id === 'bans' && bans.length > 0
      ? { count: bans.length, tone: 'danger' as const }
      : undefined,
  }))

  return (
    <ConsoleShell
      backHref="/dashboard"
      backLabel={t('common.dashboard')}
      switcher={<FestivalSwitcher currentId={festival.id} currentName={festival.name} />}
      sectionLabel={t(`festival.nav.${section}`)}
      navItems={navItems}
      primaryTouchIds={PRIMARY_TOUCH_IDS}
      section={section}
      onSectionChange={id => setSection(id as Section)}
      undoRedo={isAdmin ? <UndoControls festivalId={festival.id} onApplied={handleHistoryApplied} /> : undefined}
    >
      {historyNote && (
        <div className="bg-info-bg border border-info/30 rounded-md px-4 py-2 mb-4 flex items-center justify-between gap-4">
          <p className="text-xs text-info">{historyNote}</p>
          <button
            onClick={() => setHistoryNote('')}
            className="text-xs text-info hover:text-ink transition-colors shrink-0"
          >
            {t('festival.dismiss')}
          </button>
        </div>
      )}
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
                onTransitioned={handleTransitioned}
                onUndo={performUndo}
              />
            )}
            {section === 'teams' && (
              <TeamsSection
                festivalId={festival.id}
                teams={festivalTeams}
                questions={festivalForm?.questions ?? []}
                isAdmin={isAdmin}
                onTeamsChange={setFestivalTeams}
                onUndo={performUndo}
              />
            )}
            {section === 'form' && (
              <FormSection
                festivalId={festival.id}
                festivalStatus={festival.status}
                isAdmin={isAdmin}
                form={festivalForm}
                onUndo={performUndo}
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
                onUndo={performUndo}
              />
            )}
      </div>
    </ConsoleShell>
  )
}
