import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import type { Assignable, AutoAssignPlan, Festival, FestivalTeam, Shift } from '../../lib/api'
import ConfirmModal from '../../components/ConfirmModal'
import ScheduleCalendar from './ScheduleCalendar'
import ShiftPanel, { emptyForm, type ShiftForm } from './ShiftPanel'
import ShiftRow from '../../components/ui/ShiftRow'
import Button from '../../components/ui/Button'
import Dialog from '../../components/ui/Dialog'
import Chip from '../../components/ui/Chip'
import { useToast } from '../../components/ui/Toast'
import EmptyState from '../../components/ui/EmptyState'
import SkeletonRows from '../../components/ui/SkeletonRows'
import {
  fillLabel,
  type Fill,
  daysBetween,
  fillLevel,
  findGaps,
  formatDay,
  formatTime,
  shiftLabel,
  toISODate,
} from './utils'

/** Combine a local date + time into a UTC ISO string; roll to next day if end <= start. */
function combine(date: string, time: string, rollOver = false) {
  const d = new Date(`${date}T${time}`)
  if (rollOver) d.setDate(d.getDate() + 1)
  return d.toISOString()
}

// ── ops window editor ─────────────────────────────────────────────────────────

function OpsWindowEditor({ festival, onChange }: {
  festival: Festival
  onChange: (f: Festival) => void
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [start, setStart] = useState(festival.ops_start_date ?? festival.start_date)
  const [end, setEnd] = useState(festival.ops_end_date ?? festival.end_date)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const custom = !!(festival.ops_start_date || festival.ops_end_date)

  async function save(nextStart: string | null, nextEnd: string | null) {
    setSaving(true); setError('')
    try {
      const w = await api.setOpsWindow(festival.id, nextStart, nextEnd)
      onChange({ ...festival, ops_start_date: w.ops_start_date, ops_end_date: w.ops_end_date })
      setStart(w.window_start); setEnd(w.window_end)
      setEditing(false)
    } catch (err: any) {
      setError(err?.detail ?? t('schedule.ops.errSave'))
    } finally {
      setSaving(false)
    }
  }

  const field = 'rounded-sm border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus'

  if (!editing) {
    return (
      <div className="bg-surface border border-line rounded-sm p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-ink-secondary">{t('schedule.ops.title')}</p>
          <p className="text-sm font-medium text-ink">
            {formatDay(festival.ops_start_date ?? festival.start_date)} → {formatDay(festival.ops_end_date ?? festival.end_date)}
          </p>
          {!custom && <p className="text-xs text-ink-muted mt-0.5">{t('schedule.ops.sameAsFestival')}</p>}
        </div>
        <button onClick={() => setEditing(true)} className="text-sm text-action hover:text-ink font-medium shrink-0">
          {t('common.edit')}
        </button>
      </div>
    )
  }

  return (
    <div className="bg-surface border border-line rounded-sm p-4 space-y-3">
      <p className="text-xs text-ink-secondary">{t('schedule.ops.editHint')}</p>
      <div className="flex flex-wrap gap-3">
        <label className="flex-1 min-w-32">
          <span className="text-xs text-ink-secondary">{t('schedule.ops.from')}</span>
          <input type="date" value={start} onChange={e => setStart(e.target.value)} className={`${field} w-full`} />
        </label>
        <label className="flex-1 min-w-32">
          <span className="text-xs text-ink-secondary">{t('schedule.ops.to')}</span>
          <input type="date" value={end} onChange={e => setEnd(e.target.value)} className={`${field} w-full`} />
        </label>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => save(start, end)} disabled={saving} className="rounded-sm bg-action text-action-on px-4 py-2 text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-50">
          {saving ? '…' : t('common.save')}
        </button>
        <button onClick={() => setEditing(false)} disabled={saving} className="rounded-sm border border-line-strong text-ink px-4 py-2 text-sm font-medium hover:bg-sunken transition-colors">
          {t('common.cancel')}
        </button>
        {custom && (
          <button onClick={() => save(null, null)} disabled={saving} className="rounded-sm text-ink-secondary px-3 py-2 text-sm hover:text-ink transition-colors">
            {t('schedule.ops.reset')}
          </button>
        )}
      </div>
    </div>
  )
}

// ── auto-assign panel ─────────────────────────────────────────────────────────

function AutoAssignPanel({ festivalId, onApplied }: {
  festivalId: number
  onApplied: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [plan, setPlan] = useState<AutoAssignPlan | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')

  async function preview() {
    setPreviewing(true); setError(''); setPlan(null)
    try {
      setPlan(await api.autoAssignPreview(festivalId))
    } catch (e: any) {
      setError(e?.detail ?? t('schedule.auto.errPreview'))
    } finally {
      setPreviewing(false)
    }
  }

  async function apply() {
    if (!plan) return
    setApplying(true); setError('')
    try {
      await api.autoAssignApply(festivalId, { input_fingerprint: plan.input_fingerprint })
      setOpen(false); setPlan(null)
      onApplied()
    } catch (e: any) {
      if (e?.status === 409) {
        setError(t('schedule.auto.errStale'))
        setPlan(null)
      } else {
        setError(e?.detail ?? t('schedule.auto.errApply'))
      }
    } finally {
      setApplying(false)
    }
  }

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>{t('schedule.auto.title')}</Button>
      <Dialog
        open={open}
        onClose={() => { setOpen(false); setPlan(null); setError('') }}
        title={t('schedule.auto.title')}
        size="lg"
        footer={
          <>
            <Button variant="secondary" className="flex-1" onClick={preview} disabled={previewing || applying}>
              {previewing ? t('schedule.auto.computing') : plan ? t('schedule.auto.rePreview') : t('schedule.auto.preview')}
            </Button>
            {plan && (
              <Button variant="primary" className="flex-1" onClick={apply} disabled={applying}>
                {applying ? t('schedule.auto.applying') : t('schedule.auto.apply', { count: plan.filled })}
              </Button>
            )}
          </>
        }
      >
        {error && <p className="text-body-sm text-danger mb-3">{error}</p>}

        {!plan && <p className="text-body-sm text-ink-secondary">{t('schedule.auto.intro')}</p>}

        {plan && (
          <div className="space-y-3">
            <div className="flex gap-5">
              <span className="font-mono text-mono-lg font-semibold text-success">{plan.filled}<span className="ml-1.5 font-sans text-body-sm font-normal text-ink-secondary">{t('schedule.auto.filled')}</span></span>
              <span className="font-mono text-mono-lg font-semibold text-danger">{plan.unfilled}<span className="ml-1.5 font-sans text-body-sm font-normal text-ink-secondary">{t('schedule.auto.unfilled')}</span></span>
              <span className="font-mono text-mono-lg font-semibold text-ink">{plan.fairness.mean_hours}<span className="ml-1.5 font-sans text-body-sm font-normal text-ink-secondary">{t('schedule.auto.fairness', { mean: plan.fairness.mean_hours, p90: plan.fairness.p90_hours })}</span></span>
            </div>
            <p className="text-body-sm text-ink-muted">{t('schedule.auto.ofSeats', { count: plan.seats })}</p>

            {plan.warnings.length > 0 && (
              <div className="bg-warning-bg border border-warning/40 rounded-md p-3 space-y-1">
                {plan.warnings.map((w, i) => (
                  <p key={i} className="text-body-sm text-warning">⚠ {w}</p>
                ))}
              </div>
            )}

            {plan.unfilled_seats.length > 0 && (
              <details className="text-body-sm text-ink-secondary">
                <summary className="cursor-pointer hover:text-ink font-medium">
                  {t('schedule.auto.unfilledShifts', { count: plan.unfilled_seats.length })}
                </summary>
                <ul className="mt-1 space-y-0.5 pl-2">
                  {plan.unfilled_seats.map(u => (
                    <li key={u.shift_id}>
                      {t('schedule.auto.seatMissing', { id: u.shift_id, missing: u.seats_missing })}{' '}
                      {Object.entries(u.blocked).map(([code, n]) => `${n}×${code}`).join(', ')}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {plan.repairs.length > 0 && (
              <p className="text-body-sm text-ink-secondary">{t('schedule.auto.repairs', { count: plan.repairs.length })}</p>
            )}

            <p className="text-body-sm text-ink-muted">{t('schedule.auto.reversible')}</p>
          </div>
        )}
      </Dialog>
    </>
  )
}

// ── section ───────────────────────────────────────────────────────────────────

type View = 'list' | 'day' | 'week'

export default function ScheduleSection({ festival, teams, isAdmin, onFestivalChange, onUndo }: {
  festival: Festival
  teams: FestivalTeam[]
  isAdmin: boolean
  onFestivalChange: (f: Festival) => void
  onUndo: () => Promise<void>
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [shifts, setShifts] = useState<Shift[]>([])
  const [assignable, setAssignable] = useState<Assignable[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>('list')
  const [teamFilter, setTeamFilter] = useState<number | null>(null)
  const [fillFilter, setFillFilter] = useState<Fill | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [editing, setEditing] = useState<{ form: ShiftForm; isNew: boolean } | null>(null)
  const [deleting, setDeleting] = useState<Shift | null>(null)
  const [highlighted, setHighlighted] = useState<number | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [clearConfirm, setClearConfirm] = useState(false)

  const windowStart = festival.ops_start_date ?? festival.start_date
  const windowEnd = festival.ops_end_date ?? festival.end_date
  const days = daysBetween(windowStart, windowEnd)
  const [focusDay, setFocusDay] = useState(days[0])

  const [loadError, setLoadError] = useState('')

  function loadShifts() {
    setLoading(true); setLoadError('')
    Promise.all([api.listShifts(festival.id), api.listAssignable(festival.id)])
      .then(([s, a]) => { setShifts(s); setAssignable(a) })
      .catch(() => setLoadError(t('schedule.errLoad')))
      .finally(() => setLoading(false))
  }
  useEffect(loadShifts, [festival.id])

  const selected = shifts.find(s => s.id === selectedId) ?? null

  const visible = shifts
    .filter(s => teamFilter === null || s.team_id === teamFilter)
    .filter(s => fillFilter === null || fillLevel(s) === fillFilter)

  const byDay = new Map<string, Shift[]>()
  for (const s of visible) {
    const key = toISODate(new Date(s.start))
    byDay.set(key, [...(byDay.get(key) ?? []), s])
  }

  const totals = visible.reduce(
    (acc, s) => ({
      slots: acc.slots + s.capacity,
      filled: acc.filled + s.assignments.length,
      short: acc.short + (s.assignments.length < s.capacity ? 1 : 0),
    }),
    { slots: 0, filled: 0, short: 0 },
  )

  function openShift(s: Shift) {
    setSelectedId(s.id)
    setEditing(null)
    setPanelOpen(true)
  }

  function startCreate(day: string) {
    setSelectedId(null)
    setEditing({ form: emptyForm(day, teamFilter), isNew: true })
    setPanelOpen(true)
  }

  async function handleSaveForm(form: ShiftForm) {
    // The earliest day anchors the window; the rest repeat it.
    const [anchor, ...extra] = [...form.days].sort()
    const rollOver = form.endTime <= form.startTime
    const payload = {
      team_id: form.teamId,
      title: form.title,
      start: combine(anchor, form.startTime),
      end: combine(anchor, form.endTime, rollOver),
      capacity: form.capacity,
      location: form.location,
      notes: form.notes,
    }
    if (editing && !editing.isNew && selected) {
      const updated = await api.updateShift(selected.id, payload)
      setShifts(shifts.map(s => (s.id === updated.id ? updated : s)))
      setSelectedId(updated.id)
    } else {
      const created = await api.createShift(festival.id, {
        ...payload,
        extra_days: extra,
        slot_minutes: form.slotMinutes || null,
      })
      setShifts([...shifts, ...created].sort((a, b) => a.start.localeCompare(b.start)))
      setSelectedId(created.length === 1 ? created[0].id : null)
    }
    setEditing(null)
  }

  function toggleDay(day: string) {
    const next = new Set(collapsed)
    if (next.has(day)) next.delete(day)
    else next.add(day)
    setCollapsed(next)
  }

  if (loading) return <SkeletonRows />
  if (loadError) return <EmptyState title={loadError} actions={<Button variant="secondary" onClick={loadShifts}>{t('common.retry')}</Button>} />

  return (
    <div className="flex gap-6 items-start">
      <div className="flex-1 min-w-0 space-y-4">
        {isAdmin && <OpsWindowEditor festival={festival} onChange={onFestivalChange} />}

        {isAdmin && (
          <AutoAssignPanel
            festivalId={festival.id}
            onApplied={async () => {
              const [s, a] = await Promise.all([api.listShifts(festival.id), api.listAssignable(festival.id)])
              setShifts(s); setAssignable(a)
            }}
          />
        )}

        {shifts.length === 0 ? (
          <EmptyState
            title={t('schedule.emptyTitle')}
            reason={isAdmin ? t('schedule.emptyReason', { count: assignable.length }) : undefined}
            actions={isAdmin ? <Button variant="primary" onClick={() => startCreate(days[0])}>{t('schedule.addShift')}</Button> : undefined}
          />
        ) : (
        <>
        <div className="bg-surface border border-line rounded-md px-4 py-3.5 flex flex-wrap items-center gap-6">
          <div className="flex-grow min-w-[220px]">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span className="font-mono text-mono-lg font-semibold text-ink">{totals.filled}/{totals.slots}</span>
              <span className="text-body-sm text-ink-secondary">{t('schedule.slotsFilled')}</span>
              {totals.short > 0 && <span className="text-body-sm font-semibold text-danger">· {t('schedule.short', { count: totals.short })}</span>}
              {isAdmin && (
                <button onClick={() => setClearConfirm(true)} className="text-body-sm text-ink-muted hover:text-danger transition-colors ml-auto">
                  {t('schedule.clearAssignments')}
                </button>
              )}
            </div>
            {/* One segment per day in the ops window — empty/partial/full by that day's fill ratio. */}
            <div className="flex gap-0.5 mt-2.5">
              {days.map(d => {
                const dayShiftsAll = byDay.get(d) ?? []
                const dCap = dayShiftsAll.reduce((n, s) => n + s.capacity, 0)
                const dFilled = dayShiftsAll.reduce((n, s) => n + s.assignments.length, 0)
                const tone = dCap === 0 ? 'bg-line' : dFilled >= dCap ? 'bg-success' : dFilled === 0 ? 'bg-danger' : 'bg-warning'
                return <span key={d} className={`h-2 flex-1 rounded-xs ${tone}`} title={formatDay(d)} />
              })}
            </div>
          </div>
          <div className="flex border border-line-strong rounded-sm overflow-hidden shrink-0">
            {(['list', 'day', 'week'] as View[]).map((v, i) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`px-3.5 py-2 text-body-sm transition-colors focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus focus-visible:ring-inset ${i > 0 ? 'border-l border-line' : ''} ${
                  view === v ? 'bg-contrast text-ink-on-contrast' : 'text-ink-secondary hover:bg-sunken'
                }`}
              >
                {t(`schedule.view.${v}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          {teams.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap">
              <span className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted mr-0.5 shrink-0">{t('schedule.filterTeam')}</span>
              <Chip size="sm" selected={teamFilter === null} onClick={() => setTeamFilter(null)}>{t('schedule.allTeams')}</Chip>
              {teams.map(tm => (
                <Chip key={tm.id} size="sm" selected={teamFilter === tm.id} onClick={() => setTeamFilter(tm.id)}>{tm.name}</Chip>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap">
            <span className="font-mono text-label uppercase tracking-[0.12em] text-ink-muted mr-0.5 shrink-0">{t('schedule.filterFill')}</span>
            <Chip size="sm" selected={fillFilter === null} onClick={() => setFillFilter(null)}>{t('schedule.anyFill')}</Chip>
            {(['empty', 'partial', 'full'] as Fill[]).map(f => (
              <Chip key={f} size="sm" selected={fillFilter === f} onClick={() => setFillFilter(fillFilter === f ? null : f)}>
                {fillLabel(f)}
              </Chip>
            ))}
          </div>
        </div>

        {highlighted !== null && (
          <button
            onClick={() => setHighlighted(null)}
            className="text-xs text-action hover:text-ink transition-colors"
          >
            {t('schedule.clearHighlight')}
          </button>
        )}

        {view === 'day' && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {days.map(d => {
              const dayShiftsAll = byDay.get(d) ?? []
              const dCap = dayShiftsAll.reduce((n, s) => n + s.capacity, 0)
              const dFilled = dayShiftsAll.reduce((n, s) => n + s.assignments.length, 0)
              const pct = dCap === 0 ? 0 : Math.round((dFilled / dCap) * 100)
              const active = focusDay === d
              return (
                <button
                  key={d}
                  onClick={() => setFocusDay(d)}
                  className={`w-[60px] shrink-0 rounded-sm px-2 py-1.5 text-mono-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus ${
                    active ? 'bg-contrast text-ink-on-contrast' : 'bg-surface border border-line text-ink-secondary hover:bg-sunken'
                  }`}
                >
                  {formatDay(d)}
                  <span className={`mt-1 block h-0.5 rounded-full ${active ? 'bg-ink-on-contrast/30' : 'bg-line'}`}>
                    <span className={`block h-full rounded-full ${pct >= 100 ? 'bg-success' : pct === 0 ? 'bg-danger' : 'bg-warning'}`} style={{ width: `${pct}%` }} />
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {view !== 'list' ? (
          <ScheduleCalendar
            view={view}
            day={focusDay}
            days={days}
            shifts={visible}
            teams={teams}
            selectedId={selectedId}
            highlighted={highlighted}
            onOpen={openShift}
          />
        ) : (
          <div className="space-y-2">
            {days.map(day => {
              const dayShifts = (byDay.get(day) ?? []).sort((a, b) => a.start.localeCompare(b.start))
              const isOpen = !collapsed.has(day)
              const outsidePublic = day < festival.start_date || day > festival.end_date
              const gaps = findGaps(dayShifts)
              return (
                <div key={day} className="bg-surface border border-line rounded-sm overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-3">
                    <button onClick={() => toggleDay(day)} className="flex items-center gap-2 text-left flex-1 min-w-0">
                      <span className={`text-ink-muted text-xs transition-transform ${isOpen ? 'rotate-90' : ''}`}>▶</span>
                      <span className="text-sm font-medium text-ink">{formatDay(day)}</span>
                      {outsidePublic && (
                        <span className="text-[10px] uppercase tracking-wide bg-warning-bg text-warning px-1.5 py-0.5 rounded-full shrink-0">
                          {t('schedule.offFestival')}
                        </span>
                      )}
                      <span className="text-xs text-ink-muted">{t('schedule.dayShifts', { count: dayShifts.length })}</span>
                    </button>
                    {isAdmin && (
                      <button
                        onClick={() => startCreate(day)}
                        className="w-8 h-8 rounded-full bg-action/10 text-action text-lg leading-none hover:bg-action/10 transition-colors shrink-0"
                        title={t('schedule.addShift')}
                      >
                        +
                      </button>
                    )}
                  </div>

                  {isOpen && gaps.length > 0 && (
                    <div className="border-t border-line-subtle bg-warning-bg px-4 py-2 space-y-0.5">
                      {gaps.map((g, i) => (
                        <p key={i} className="text-xs text-warning">
                          <span className="font-medium">{g.teamName}</span> {t('schedule.uncovered', { from: formatTime(g.start), to: formatTime(g.end) })}
                        </p>
                      ))}
                    </div>
                  )}

                  {isOpen && dayShifts.length > 0 && (
                    <ul className="border-t border-line-subtle divide-y divide-line-subtle">
                      {dayShifts.map(s => {
                        const hasHighlighted =
                          highlighted !== null && s.assignments.some(a => a.application_id === highlighted)
                        const teamIdx = teams.findIndex(tm => tm.id === s.team_id)
                        return (
                          <li
                            key={s.id}
                            className={hasHighlighted && s.id !== selectedId ? 'bg-info-bg' : ''}
                          >
                            <ShiftRow
                              start={formatTime(s.start)}
                              end={formatTime(s.end)}
                              teamName={shiftLabel(s) + (s.location ? ` · ${s.location}` : '')}
                              teamIndex={teamIdx === -1 ? 0 : teamIdx}
                              filled={s.assignments.length}
                              total={s.capacity}
                              density="dense"
                              selected={s.id === selectedId}
                              onClick={() => openShift(s)}
                            />
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        )}
        </>
        )}
      </div>

      <ShiftPanel
        shift={selected}
        editing={editing}
        open={panelOpen}
        allShifts={shifts}
        assignable={assignable}
        teams={teams}
        festival={festival}
        isAdmin={isAdmin}
        highlighted={highlighted}
        onHighlight={setHighlighted}
        onShiftsChange={updated => setShifts(shifts.map(s => updated.find(u => u.id === s.id) ?? s))}
        onEdit={setEditing}
        onSaveForm={handleSaveForm}
        onDelete={setDeleting}
        onBackToOverview={() => { setSelectedId(null); setEditing(null) }}
        onClose={() => { setPanelOpen(false); setSelectedId(null); setEditing(null) }}
      />

      {deleting && (
        <ConfirmModal
          title={t('schedule.deleteTitle')}
          message={t('schedule.deleteMsg', { label: shiftLabel(deleting), day: formatDay(toISODate(new Date(deleting.start))) })}
          confirmLabel={t('common.delete')}
          onConfirm={async () => {
            await api.deleteShift(deleting.id)
            setShifts(shifts.filter(s => s.id !== deleting.id))
            if (selectedId === deleting.id) setSelectedId(null)
            toast({ message: t('schedule.toastShiftDeleted'), tone: 'danger', actionLabel: t('festival.undo.undo'), onAction: onUndo })
            setDeleting(null)
          }}
          onCancel={() => setDeleting(null)}
        />
      )}

      {clearConfirm && (
        <ConfirmModal
          title={t('schedule.clearTitle')}
          message={t('schedule.clearMsg')}
          confirmLabel={t('schedule.clearAssignments')}
          onConfirm={async () => {
            await api.clearAssignments(festival.id)
            const [s, a] = await Promise.all([api.listShifts(festival.id), api.listAssignable(festival.id)])
            setShifts(s); setAssignable(a)
            toast({ message: t('schedule.toastCleared'), tone: 'danger', actionLabel: t('festival.undo.undo'), onAction: onUndo })
            setClearConfirm(false)
          }}
          onCancel={() => setClearConfirm(false)}
        />
      )}
    </div>
  )
}
