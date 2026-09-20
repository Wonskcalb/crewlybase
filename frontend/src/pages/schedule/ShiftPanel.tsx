import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../../lib/api'
import type { Assignable, Assignment, Festival, FestivalTeam, Shift } from '../../lib/api'
import PanelShell from '../../components/PanelShell'
import MovePicker from './MovePicker'
import {
  busiestVolunteers,
  choiceRank,
  coverageByTeam,
  daysBetween,
  durationHours,
  formatDay,
  formatDuration,
  formatShortDay,
  formatTime,
  rankLabel,
  shiftLabel,
  shiftsForApplication,
  slotsInWindow,
  toISODate,
  unassignedVolunteers,
  volunteerWarnings,
  workloadByApplication,
} from './utils'

export type ShiftForm = {
  /** One entry when editing; the generator fans the window out over all of them. */
  days: string[]
  startTime: string
  endTime: string
  /** 0 = don't split, one shift covering the whole window. */
  slotMinutes: number
  teamId: number | null
  title: string
  capacity: number
  location: string
  notes: string
}

export function emptyForm(date: string, teamId: number | null = null): ShiftForm {
  return { days: [date], startTime: '09:00', endTime: '13:00', slotMinutes: 0, teamId, title: '', capacity: 1, location: '', notes: '' }
}

export function formFromShift(s: Shift): ShiftForm {
  const start = new Date(s.start)
  const end = new Date(s.end)
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return {
    days: [toISODate(start)],
    startTime: hhmm(start),
    endTime: hhmm(end),
    slotMinutes: 0,
    teamId: s.team_id,
    title: s.title,
    capacity: s.capacity,
    location: s.location,
    notes: s.notes,
  }
}

const FIELD = 'w-full rounded-sm border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus'

// ── generator bits ────────────────────────────────────────────────────────────

function DayChips({ days, selected, onPick }: {
  days: string[]
  selected: string[]
  onPick: (day: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {days.map(d => {
        const on = selected.includes(d)
        return (
          <button
            key={d}
            type="button"
            onClick={() => onPick(d)}
            className={`px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors ${
              on ? 'bg-action text-action-on' : 'bg-surface border border-line text-ink-secondary hover:bg-sunken'
            }`}
          >
            {formatShortDay(d)}
          </button>
        )
      })}
    </div>
  )
}

const QUICK_LENGTHS = [60, 90, 120, 180, 240, 0]

function SlotLength({ minutes, onChange }: { minutes: number; onChange: (m: number) => void }) {
  const { t } = useTranslation()
  const box = 'w-14 rounded-sm border border-line-strong px-2 py-2 text-sm text-center focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus'
  return (
    <div className="space-y-1.5">
      <span className="text-xs text-ink-secondary">{t('schedule.panel.splitInto')}</span>
      <div className="flex items-center gap-1.5">
        <input
          type="number" min="0" max="24" className={box}
          value={Math.floor(minutes / 60)}
          onChange={e => onChange(Math.max(0, Number(e.target.value)) * 60 + (minutes % 60))}
        />
        <span className="text-xs text-ink-secondary">h</span>
        <input
          type="number" min="0" max="59" step="5" className={box}
          value={minutes % 60}
          onChange={e => onChange(Math.floor(minutes / 60) * 60 + Math.min(59, Math.max(0, Number(e.target.value))))}
        />
        <span className="text-xs text-ink-secondary">min</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_LENGTHS.map(m => (
          <button
            key={m}
            type="button"
            onClick={() => onChange(m)}
            className={`px-2 py-1 rounded-full text-[11px] font-medium transition-colors ${
              minutes === m ? 'bg-contrast text-ink-on-contrast' : 'bg-sunken text-ink-secondary hover:bg-sunken'
            }`}
          >
            {m === 0 ? t('schedule.panel.wholeWindow') : formatDuration(m)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Every day produces the same slots, so one row of times describes the matrix. */
function Preview({ form }: { form: ShiftForm }) {
  const { t } = useTranslation()
  const slots = slotsInWindow(form.startTime, form.endTime, form.slotMinutes)
  const nominal = form.slotMinutes > 0 ? form.slotMinutes : slots[0].minutes
  const tail = slots[slots.length - 1]
  const total = slots.length * form.days.length

  return (
    <div className="bg-sunken rounded-sm px-3 py-2 space-y-1">
      <p className="text-xs font-semibold text-ink">
        {t('schedule.panel.previewCount', { count: total })}
        {form.days.length > 1 && (
          <span className="font-normal text-ink-secondary"> · {t('schedule.panel.daysTimes', { days: form.days.length, slots: slots.length })}</span>
        )}
      </p>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-ink-secondary tabular-nums">
        {slots.map((s, i) => (
          <span key={i}>
            {s.start}
            {s.dayOffset > 0 && <sup className="text-ink-muted">+1</sup>}
          </span>
        ))}
      </div>
      {tail.minutes !== nominal && (
        <p className="text-[11px] text-warning">
          {t('schedule.panel.tailNote', { start: tail.start, end: tail.end, duration: formatDuration(tail.minutes) })}
        </p>
      )}
    </div>
  )
}

// ── shift editor ──────────────────────────────────────────────────────────────

function ShiftEditor({ initial, teams, isNew, windowDays, onSave, onCancel }: {
  initial: ShiftForm
  teams: FestivalTeam[]
  isNew: boolean
  windowDays: string[]
  onSave: (f: ShiftForm) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { setForm(initial); setError('') }, [initial])

  const overnight = form.endTime <= form.startTime
  const count = slotsInWindow(form.startTime, form.endTime, form.slotMinutes).length * form.days.length

  function pickDay(day: string) {
    // Editing moves the single day; creating toggles, never down to nothing.
    if (!isNew) return setForm({ ...form, days: [day] })
    const next = form.days.includes(day) ? form.days.filter(d => d !== day) : [...form.days, day]
    if (next.length > 0) setForm({ ...form, days: next.sort() })
  }

  async function handleSave() {
    setSaving(true); setError('')
    try {
      await onSave(form)
    } catch (err: any) {
      setError(err?.detail ?? t('schedule.panel.errSave'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-ink">{isNew ? t('schedule.panel.newTitle') : t('schedule.panel.editTitle')}</h3>

      <label className="block">
        <span className="text-xs text-ink-secondary">{t('schedule.panel.team')}</span>
        <select
          value={form.teamId ?? ''}
          onChange={e => setForm({ ...form, teamId: e.target.value ? Number(e.target.value) : null })}
          className={FIELD}
        >
          <option value="">{t('schedule.panel.noTeam')}</option>
          {teams.map(tm => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
        </select>
      </label>

      <div className="space-y-1.5">
        <span className="text-xs text-ink-secondary">{isNew ? t('schedule.panel.days') : t('schedule.panel.day')}</span>
        <DayChips days={windowDays} selected={form.days} onPick={pickDay} />
      </div>

      <div className="flex gap-3">
        <label className="flex-1">
          <span className="text-xs text-ink-secondary">{isNew ? t('schedule.panel.coversFrom') : t('schedule.panel.start')}</span>
          <input type="time" value={form.startTime} onChange={e => setForm({ ...form, startTime: e.target.value })} className={FIELD} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-ink-secondary">{isNew ? t('schedule.panel.coversTo') : t('schedule.panel.end')}</span>
          <input type="time" value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} className={FIELD} />
        </label>
      </div>
      {overnight && <p className="text-xs text-warning">{t('schedule.panel.overnight')}</p>}

      {isNew && <SlotLength minutes={form.slotMinutes} onChange={m => setForm({ ...form, slotMinutes: m })} />}

      <label className="block">
        <span className="text-xs text-ink-secondary">{t('schedule.panel.titleOptional')}</span>
        <input
          value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })}
          placeholder={teams.find(tm => tm.id === form.teamId)?.name ?? t('common.shift')}
          className={FIELD}
        />
      </label>

      <div className="flex gap-3">
        <label className="w-24">
          <span className="text-xs text-ink-secondary">{isNew ? t('schedule.panel.slotsEach') : t('schedule.panel.slots')}</span>
          <input type="number" min="1" value={form.capacity} onChange={e => setForm({ ...form, capacity: Math.max(1, Number(e.target.value)) })} className={FIELD} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-ink-secondary">{t('schedule.panel.location')}</span>
          <input value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} className={FIELD} />
        </label>
      </div>

      <label className="block">
        <span className="text-xs text-ink-secondary">{t('schedule.panel.notes')}</span>
        <textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className={FIELD} />
      </label>

      {isNew && <Preview form={form} />}

      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="flex gap-2">
        <button onClick={onCancel} disabled={saving} className="flex-1 rounded-sm border border-line-strong text-ink py-2 text-sm font-medium hover:bg-sunken transition-colors disabled:opacity-40">
          {t('common.cancel')}
        </button>
        <button onClick={handleSave} disabled={saving} className="flex-1 rounded-sm bg-action text-action-on py-2 text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-40">
          {saving ? '…' : isNew ? t('schedule.panel.create', { count }) : t('common.save')}
        </button>
      </div>
    </div>
  )
}

// ── one volunteer's full festival schedule ────────────────────────────────────

function MemberSchedule({ allShifts, applicationId, currentShiftId }: {
  allShifts: Shift[]
  applicationId: number
  currentShiftId: number
}) {
  const { t } = useTranslation()
  const own = shiftsForApplication(allShifts, applicationId)
  const hours = own.reduce((n, s) => n + durationHours(s), 0)

  return (
    <div className="bg-sunken rounded-sm px-3 py-2 space-y-1">
      <p className="text-[11px] text-ink-secondary">
        {t('schedule.panel.memberTotal', { count: own.length, hours: Math.round(hours) })}
      </p>
      {own.map(s => (
        <p
          key={s.id}
          className={`text-[11px] tabular-nums ${s.id === currentShiftId ? 'text-action font-medium' : 'text-ink-secondary'}`}
        >
          {formatDay(toISODate(new Date(s.start)))} · {formatTime(s.start)}–{formatTime(s.end)}
          {s.team_name && <span className="text-ink-muted"> · {s.team_name}</span>}
        </p>
      ))}
    </div>
  )
}

// ── empty state: festival-wide summary ────────────────────────────────────────

function IdleVolunteerRow({ v, allShifts, busy, onAssign }: {
  v: Assignable
  allShifts: Shift[]
  busy: boolean
  onAssign: (shiftId: number) => Promise<void>
}) {
  const { t } = useTranslation()
  const [picking, setPicking] = useState(false)
  const initials = `${v.first_name[0] ?? ''}${v.last_name[0] ?? ''}`
  const openShifts = allShifts
    .filter(s => s.assignments.length < s.capacity)
    .filter(s => v.team_ids.length === 0 || s.team_id === null || v.team_ids.includes(s.team_id))
    .sort((a, b) => a.start.localeCompare(b.start))

  return (
    <div className="rounded-sm border border-line">
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <span className="flex size-[26px] shrink-0 items-center justify-center rounded-sm bg-sunken font-mono text-mono-sm text-ink-secondary">{initials}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-ink">{v.first_name} {v.last_name}</span>
        <button
          onClick={() => setPicking(p => !p)}
          className="shrink-0 rounded-sm border border-line-strong px-2.5 py-1 text-xs font-semibold text-ink hover:bg-sunken transition-colors"
        >
          {t('schedule.panel.assign')}
        </button>
      </div>
      {picking && (
        <ul className="border-t border-line-subtle max-h-40 overflow-y-auto">
          {openShifts.length === 0 && <li className="px-3 py-2 text-xs text-ink-muted">{t('schedule.panel.noOpenShift')}</li>}
          {openShifts.map(s => (
            <li key={s.id}>
              <button
                disabled={busy}
                onClick={async () => { await onAssign(s.id); setPicking(false) }}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-sunken transition-colors disabled:opacity-40"
              >
                <span className="truncate">{shiftLabel(s)}{s.team_name ? ` · ${s.team_name}` : ''}</span>
                <span className="shrink-0 text-ink-muted tabular-nums">{formatDay(toISODate(new Date(s.start)))} · {formatTime(s.start)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Summary({ shifts, assignable, teams, busy, onAssign }: {
  shifts: Shift[]
  assignable: Assignable[]
  teams: FestivalTeam[]
  busy: boolean
  onAssign: (applicationId: number, shiftId: number) => Promise<void>
}) {
  const { t } = useTranslation()
  const coverage = coverageByTeam(shifts, teams)
  const idle = unassignedVolunteers(shifts, assignable)
  const busiest = busiestVolunteers(shifts)

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-muted">{t('schedule.panel.pickShift')}</p>

      {coverage.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-ink-secondary uppercase tracking-wide">{t('schedule.panel.coverageByTeam')}</h3>
          {coverage.map(c => {
            const pct = c.slots === 0 ? 0 : Math.round((c.filled / c.slots) * 100)
            return (
              <div key={c.id}>
                <div className="flex justify-between text-xs text-ink-secondary">
                  <span className="truncate">{c.name}</span>
                  <span className="tabular-nums shrink-0">{c.filled}/{c.slots}</span>
                </div>
                <div className="h-1.5 bg-sunken rounded-full overflow-hidden">
                  <div
                    className={`h-full ${pct === 100 ? 'bg-success' : pct === 0 ? 'bg-danger' : 'bg-warning'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {idle.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-danger uppercase tracking-wide">
            {t('schedule.panel.idle', { count: idle.length })}
          </h3>
          <div className="space-y-1.5">
            {idle.map(v => (
              <IdleVolunteerRow
                key={v.application_id}
                v={v}
                allShifts={shifts}
                busy={busy}
                onAssign={shiftId => onAssign(v.application_id, shiftId)}
              />
            ))}
          </div>
        </div>
      )}

      {busiest.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-ink-secondary uppercase tracking-wide">{t('schedule.panel.busiest')}</h3>
          {busiest.map(v => (
            <p key={v.application_id} className="flex justify-between text-xs text-ink-secondary">
              <span className="truncate">{v.name}</span>
              <span className="tabular-nums shrink-0 text-ink-muted">{v.shifts} · {Math.round(v.hours)}h</span>
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

// ── panel ─────────────────────────────────────────────────────────────────────

export default function ShiftPanel({
  shift, editing, open, allShifts, assignable, teams, festival, isAdmin,
  highlighted, onHighlight, onShiftsChange, onEdit, onSaveForm, onDelete, onClose,
  onBackToOverview,
}: {
  shift: Shift | null
  editing: { form: ShiftForm; isNew: boolean } | null
  open: boolean
  allShifts: Shift[]
  assignable: Assignable[]
  teams: FestivalTeam[]
  festival: Festival
  isAdmin: boolean
  highlighted: number | null
  onHighlight: (id: number | null) => void
  /** Takes a list: moving someone changes both the origin and the target. */
  onShiftsChange: (s: Shift[]) => void
  onEdit: (e: { form: ShiftForm; isNew: boolean } | null) => void
  onSaveForm: (f: ShiftForm) => Promise<void>
  onDelete: (s: Shift) => void
  onClose: () => void
  onBackToOverview: () => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [moving, setMoving] = useState<Assignment | null>(null)
  const [error, setError] = useState('')

  useEffect(() => { setPicking(false); setQuery(''); setError('') }, [shift?.id])

  const windowDays = daysBetween(
    festival.ops_start_date ?? festival.start_date,
    festival.ops_end_date ?? festival.end_date,
  )

  if (editing) {
    return (
      <PanelShell open={open} onClose={onClose}>
        <ShiftEditor
          initial={editing.form}
          teams={teams}
          isNew={editing.isNew}
          windowDays={windowDays}
          onSave={onSaveForm}
          onCancel={() => onEdit(null)}
        />
      </PanelShell>
    )
  }

  if (!shift) {
    return (
      <PanelShell open={open} onClose={onClose}>
        <Summary
          shifts={allShifts}
          assignable={assignable}
          teams={teams}
          busy={busy}
          onAssign={async (applicationId, shiftId) => { await run(() => api.assignToShift(shiftId, applicationId)) }}
        />
      </PanelShell>
    )
  }

  const day = toISODate(new Date(shift.start))
  const workload = workloadByApplication(allShifts, day)
  const assignedIds = new Set(shift.assignments.map(a => a.application_id))
  const freeSlots = Math.max(0, shift.capacity - shift.assignments.length)

  const candidates = assignable
    .filter(a => !assignedIds.has(a.application_id))
    .filter(a => `${a.first_name} ${a.last_name}`.toLowerCase().includes(query.toLowerCase()))
    .map(a => ({ ...a, rank: choiceRank(a, shift.team_id) }))
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.first_name.localeCompare(b.first_name))

  async function run(fn: () => Promise<Shift | Shift[]>) {
    setBusy(true); setError('')
    try {
      const result = await fn()
      onShiftsChange(Array.isArray(result) ? result : [result])
      return true
    } catch (err: any) {
      setError(err?.detail ?? t('common.somethingWentWrong'))
      return false
    } finally {
      setBusy(false)
    }
  }

  function load(applicationId: number) {
    const w = workload.get(applicationId) ?? { day: 0, total: 0 }
    return t('schedule.panel.load', { day: w.day, total: w.total })
  }

  return (
    <PanelShell open={open} onClose={onClose}>
      <div className="space-y-4">
        <button
          onClick={onBackToOverview}
          className="text-xs text-action hover:text-ink transition-colors"
        >
          ← {t('schedule.panel.backOverview')}
        </button>

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-ink truncate">{shiftLabel(shift)}</h2>
            <p className="text-xs text-ink-secondary">
              {formatDay(day)} · {formatTime(shift.start)}–{formatTime(shift.end)}
              {shift.team_name && ` · ${shift.team_name}`}
            </p>
            {shift.location && <p className="text-xs text-ink-muted">{shift.location}</p>}
          </div>
          {isAdmin && (
            <div className="flex gap-1 shrink-0">
              <button
                onClick={() => onEdit({ form: formFromShift(shift), isNew: false })}
                className="px-2 py-1 text-xs text-ink-secondary hover:text-action transition-colors"
              >
                {t('common.edit')}
              </button>
              <button onClick={() => onDelete(shift)} className="px-2 py-1 text-xs text-ink-muted hover:text-danger transition-colors">
                ✕
              </button>
            </div>
          )}
        </div>

        {shift.notes && <p className="text-xs text-ink-secondary bg-sunken rounded-sm px-3 py-2">{shift.notes}</p>}

        {error && <p className="text-sm text-danger">{error}</p>}

        {moving && (
          <div className="border border-info/30 bg-info-bg rounded-sm p-3">
            <MovePicker
              name={`${moving.first_name} ${moving.last_name}`}
              current={shift}
              allShifts={allShifts}
              busy={busy}
              onMove={async (targetId, swapWith) => {
                const ok = await run(() =>
                  api.moveAssignment(moving.id, {
                    target_shift_id: targetId,
                    ...(swapWith ? { swap_with_application_id: swapWith } : {}),
                  }),
                )
                if (ok) setMoving(null)
              }}
              onCancel={() => setMoving(null)}
            />
          </div>
        )}

        <div className="space-y-1.5">
          {shift.assignments.map(a => {
            const profile = assignable.find(c => c.application_id === a.application_id)
            const rank = profile ? choiceRank(profile, shift.team_id) : null
            const warnings = volunteerWarnings(allShifts, a.application_id, shift, rank)
            const open = highlighted === a.application_id
            return (
              <div key={a.application_id} className="rounded-sm border border-line overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" />
                  <button
                    onClick={() => onHighlight(open ? null : a.application_id)}
                    className="flex-1 min-w-0 text-left"
                    title={t('schedule.panel.highlightTitle')}
                  >
                    <span className="block text-sm text-ink truncate">{a.first_name} {a.last_name}</span>
                    <span className="block text-[11px] text-ink-muted">{load(a.application_id)}</span>
                  </button>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${rank === null ? 'bg-sunken text-ink-muted' : 'bg-action/10 text-action'}`}>
                    {rankLabel(rank)}
                  </span>
                  {isAdmin && (
                    <>
                      <button
                        onClick={() => { setMoving(a); setError('') }}
                        disabled={busy}
                        title={t('schedule.panel.moveTitle')}
                        className="text-xs text-ink-muted hover:text-action transition-colors shrink-0"
                      >
                        ⇄
                      </button>
                      <button
                        onClick={() => run(() => api.unassignFromShift(shift.id, a.application_id))}
                        disabled={busy}
                        className="text-xs text-ink-muted hover:text-danger transition-colors shrink-0"
                      >
                        ✕
                      </button>
                    </>
                  )}
                </div>
                {warnings.length > 0 && (
                  <p className="px-3 pb-1.5 text-[11px] text-warning">⚠ {warnings.join(' · ')}</p>
                )}
                {open && (
                  <div className="px-3 pb-2">
                    <MemberSchedule allShifts={allShifts} applicationId={a.application_id} currentShiftId={shift.id} />
                  </div>
                )}
              </div>
            )
          })}

          {Array.from({ length: freeSlots }, (_, i) => (
            <button
              key={`free-${i}`}
              onClick={() => isAdmin && setPicking(true)}
              disabled={!isAdmin}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-sm border border-dashed border-line-strong text-left hover:border-action/60 hover:bg-action/10 transition-colors disabled:hover:border-line-strong disabled:hover:bg-transparent"
            >
              <span className="w-1.5 h-1.5 rounded-full border border-line-strong shrink-0" />
              <span className="text-sm text-ink-muted">{t('schedule.panel.emptySlot')}</span>
            </button>
          ))}
        </div>

        {isAdmin && picking && freeSlots > 0 && (
          <div className="space-y-2 border-t border-line-subtle pt-3">
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('schedule.panel.searchVolunteers')}
              className={FIELD}
            />
            <ul className="space-y-1 max-h-72 overflow-y-auto">
              {candidates.length === 0 && (
                <li className="text-sm text-ink-muted px-1 py-2">{t('schedule.panel.noVolunteerLeft')}</li>
              )}
              {candidates.map(c => {
                const warnings = volunteerWarnings(allShifts, c.application_id, shift, c.rank)
                return (
                  <li key={c.application_id}>
                    <button
                      onClick={() => run(() => api.assignToShift(shift.id, c.application_id))}
                      disabled={busy}
                      className="w-full flex items-center justify-between gap-2 rounded-sm px-3 py-2 text-left hover:bg-action/10 transition-colors disabled:opacity-40"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm text-ink truncate">{c.first_name} {c.last_name}</span>
                        <span className="block text-[11px] text-ink-muted">{load(c.application_id)}</span>
                        {warnings.length > 0 && <span className="block text-[11px] text-warning">⚠ {warnings.join(' · ')}</span>}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
                          c.rank === null ? 'bg-sunken text-ink-muted' : c.rank === 1 ? 'bg-action text-action-on' : 'bg-action/10 text-action'
                        }`}
                      >
                        {rankLabel(c.rank)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </PanelShell>
  )
}
