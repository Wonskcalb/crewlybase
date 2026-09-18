import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import type { Assignable, AutoAssignPlan, Festival, FestivalTeam, Shift } from '../../lib/api'
import ConfirmModal from '../../components/ConfirmModal'
import ScheduleCalendar from './ScheduleCalendar'
import ShiftPanel, { emptyForm, type ShiftForm } from './ShiftPanel'
import {
  FILL_BADGE,
  FILL_BORDER,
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

  const field = 'rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500'

  if (!editing) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-gray-500">{t('schedule.ops.title')}</p>
          <p className="text-sm font-medium text-gray-900">
            {formatDay(festival.ops_start_date ?? festival.start_date)} → {formatDay(festival.ops_end_date ?? festival.end_date)}
          </p>
          {!custom && <p className="text-xs text-gray-400 mt-0.5">{t('schedule.ops.sameAsFestival')}</p>}
        </div>
        <button onClick={() => setEditing(true)} className="text-sm text-indigo-600 hover:text-indigo-800 font-medium shrink-0">
          {t('common.edit')}
        </button>
      </div>
    )
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
      <p className="text-xs text-gray-500">{t('schedule.ops.editHint')}</p>
      <div className="flex flex-wrap gap-3">
        <label className="flex-1 min-w-32">
          <span className="text-xs text-gray-500">{t('schedule.ops.from')}</span>
          <input type="date" value={start} onChange={e => setStart(e.target.value)} className={`${field} w-full`} />
        </label>
        <label className="flex-1 min-w-32">
          <span className="text-xs text-gray-500">{t('schedule.ops.to')}</span>
          <input type="date" value={end} onChange={e => setEnd(e.target.value)} className={`${field} w-full`} />
        </label>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => save(start, end)} disabled={saving} className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50">
          {saving ? '…' : t('common.save')}
        </button>
        <button onClick={() => setEditing(false)} disabled={saving} className="rounded-xl border border-gray-300 text-gray-700 px-4 py-2 text-sm font-medium hover:bg-gray-50 transition-colors">
          {t('common.cancel')}
        </button>
        {custom && (
          <button onClick={() => save(null, null)} disabled={saving} className="rounded-xl text-gray-500 px-3 py-2 text-sm hover:text-gray-700 transition-colors">
            {t('schedule.ops.reset')}
          </button>
        )}
      </div>
    </div>
  )
}

// ── filter pills ──────────────────────────────────────────────────────────────

function Pill({ active, onClick, children, tone = 'indigo' }: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  tone?: 'indigo' | Fill
}) {
  const activeClass = tone === 'indigo' ? 'bg-indigo-600 text-white' : FILL_BADGE[tone]
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
        active ? activeClass : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
      }`}
    >
      {children}
    </button>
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

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700 transition-colors"
      >
        {t('schedule.auto.title')}
      </button>
    )
  }

  return (
    <div className="bg-white border border-indigo-200 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-gray-900">{t('schedule.auto.title')}</p>
        <button onClick={() => { setOpen(false); setPlan(null); setError('') }} className="text-gray-400 hover:text-gray-600 text-xs">✕ {t('schedule.auto.close')}</button>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {!plan && (
        <p className="text-xs text-gray-500">
          {t('schedule.auto.intro')}
        </p>
      )}

      {plan && (
        <div className="space-y-2">
          <div className="flex gap-4 text-sm">
            <span><span className="font-semibold text-green-700">{plan.filled}</span> {t('schedule.auto.filled')}</span>
            <span><span className="font-semibold text-red-600">{plan.unfilled}</span> {t('schedule.auto.unfilled')}</span>
            <span className="text-gray-400">{t('schedule.auto.ofSeats', { count: plan.seats })}</span>
          </div>

          {plan.warnings.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 space-y-0.5">
              {plan.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-800">⚠ {w}</p>
              ))}
            </div>
          )}

          {plan.unfilled_seats.length > 0 && (
            <details className="text-xs text-gray-600">
              <summary className="cursor-pointer hover:text-gray-900 font-medium">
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
            <p className="text-xs text-gray-500">{t('schedule.auto.repairs', { count: plan.repairs.length })}</p>
          )}

          <p className="text-xs text-gray-400">
            {t('schedule.auto.fairness', { mean: plan.fairness.mean_hours, p90: plan.fairness.p90_hours })}
          </p>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        <button
          onClick={preview}
          disabled={previewing || applying}
          className="rounded-xl border border-indigo-300 text-indigo-700 px-3 py-1.5 text-sm font-medium hover:bg-indigo-50 transition-colors disabled:opacity-50"
        >
          {previewing ? t('schedule.auto.computing') : plan ? t('schedule.auto.rePreview') : t('schedule.auto.preview')}
        </button>
        {plan && (
          <button
            onClick={apply}
            disabled={applying}
            className="rounded-xl bg-indigo-600 text-white px-3 py-1.5 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50"
          >
            {applying ? t('schedule.auto.applying') : t('schedule.auto.apply', { count: plan.filled })}
          </button>
        )}
      </div>
    </div>
  )
}

// ── section ───────────────────────────────────────────────────────────────────

type View = 'list' | 'day' | 'week'

export default function ScheduleSection({ festival, teams, isAdmin, onFestivalChange }: {
  festival: Festival
  teams: FestivalTeam[]
  isAdmin: boolean
  onFestivalChange: (f: Festival) => void
}) {
  const { t } = useTranslation()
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

  useEffect(() => {
    Promise.all([api.listShifts(festival.id), api.listAssignable(festival.id)])
      .then(([s, a]) => { setShifts(s); setAssignable(a) })
      .finally(() => setLoading(false))
  }, [festival.id])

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

  if (loading) return <p className="text-sm text-gray-400">{t('schedule.loading')}</p>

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

        <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-700">
            <span className="font-semibold text-gray-900">{totals.filled}/{totals.slots}</span> {t('schedule.slotsFilled')}
            {totals.short > 0 && <span className="text-red-600"> · {t('schedule.short', { count: totals.short })}</span>}
          </p>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                onClick={() => setClearConfirm(true)}
                className="text-xs text-red-500 hover:text-red-700 transition-colors"
              >
                {t('schedule.clearAssignments')}
              </button>
            )}
            <div className="flex gap-1 bg-gray-100 rounded-full p-0.5">
              {(['list', 'day', 'week'] as View[]).map(v => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                    view === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {t(`schedule.view.${v}`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {teams.length > 0 && (
            <>
              <Pill active={teamFilter === null} onClick={() => setTeamFilter(null)}>{t('schedule.allTeams')}</Pill>
              {teams.map(t => (
                <Pill key={t.id} active={teamFilter === t.id} onClick={() => setTeamFilter(t.id)}>{t.name}</Pill>
              ))}
            </>
          )}
          <span className="w-px bg-gray-200 mx-1" />
          <Pill active={fillFilter === null} onClick={() => setFillFilter(null)}>{t('schedule.anyFill')}</Pill>
          {(['empty', 'partial', 'full'] as Fill[]).map(f => (
            <Pill key={f} tone={f} active={fillFilter === f} onClick={() => setFillFilter(fillFilter === f ? null : f)}>
              {fillLabel(f)}
            </Pill>
          ))}
        </div>

        {highlighted !== null && (
          <button
            onClick={() => setHighlighted(null)}
            className="text-xs text-indigo-600 hover:text-indigo-800 transition-colors"
          >
            {t('schedule.clearHighlight')}
          </button>
        )}

        {view === 'day' && (
          <div className="flex gap-1 overflow-x-auto pb-1">
            {days.map(d => (
              <button
                key={d}
                onClick={() => setFocusDay(d)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                  focusDay === d ? 'bg-gray-900 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {formatDay(d)}
              </button>
            ))}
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
                <div key={day} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-3">
                    <button onClick={() => toggleDay(day)} className="flex items-center gap-2 text-left flex-1 min-w-0">
                      <span className={`text-gray-400 text-xs transition-transform ${isOpen ? 'rotate-90' : ''}`}>▶</span>
                      <span className="text-sm font-medium text-gray-900">{formatDay(day)}</span>
                      {outsidePublic && (
                        <span className="text-[10px] uppercase tracking-wide bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full shrink-0">
                          {t('schedule.offFestival')}
                        </span>
                      )}
                      <span className="text-xs text-gray-400">{t('schedule.dayShifts', { count: dayShifts.length })}</span>
                    </button>
                    {isAdmin && (
                      <button
                        onClick={() => startCreate(day)}
                        className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 text-lg leading-none hover:bg-indigo-100 transition-colors shrink-0"
                        title={t('schedule.addShift')}
                      >
                        +
                      </button>
                    )}
                  </div>

                  {isOpen && gaps.length > 0 && (
                    <div className="border-t border-gray-100 bg-amber-50 px-4 py-2 space-y-0.5">
                      {gaps.map((g, i) => (
                        <p key={i} className="text-xs text-amber-800">
                          <span className="font-medium">{g.teamName}</span> {t('schedule.uncovered', { from: formatTime(g.start), to: formatTime(g.end) })}
                        </p>
                      ))}
                    </div>
                  )}

                  {isOpen && dayShifts.length > 0 && (
                    <ul className="border-t border-gray-100">
                      {dayShifts.map(s => {
                        const fill = fillLevel(s)
                        const hasHighlighted =
                          highlighted !== null && s.assignments.some(a => a.application_id === highlighted)
                        return (
                          <li key={s.id}>
                            <button
                              onClick={() => openShift(s)}
                              className={`w-full flex items-center gap-3 px-4 py-2.5 border-b border-gray-50 last:border-0 border-l-4 text-left transition-colors ${FILL_BORDER[fill]} ${
                                s.id === selectedId ? 'bg-indigo-50' : hasHighlighted ? 'bg-indigo-50/40' : 'hover:bg-gray-50'
                              }`}
                            >
                              <span className="text-sm text-gray-500 tabular-nums shrink-0">
                                {formatTime(s.start)}–{formatTime(s.end)}
                              </span>
                              <span className="text-sm text-gray-900 truncate flex-1">
                                {shiftLabel(s)}
                                {s.location && <span className="text-gray-400"> · {s.location}</span>}
                              </span>
                              {s.team_name && (
                                <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full shrink-0 hidden sm:inline">{s.team_name}</span>
                              )}
                              <span className={`text-xs font-semibold tabular-nums px-2 py-1 rounded-full shrink-0 ${FILL_BADGE[fill]}`}>
                                {s.assignments.length}/{s.capacity}
                              </span>
                            </button>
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
            setClearConfirm(false)
          }}
          onCancel={() => setClearConfirm(false)}
        />
      )}
    </div>
  )
}
