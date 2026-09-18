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

const FIELD = 'w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500'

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
            className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
              on ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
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
  const box = 'w-14 rounded-xl border border-gray-300 px-2 py-2 text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-500'
  return (
    <div className="space-y-1.5">
      <span className="text-xs text-gray-500">{t('schedule.panel.splitInto')}</span>
      <div className="flex items-center gap-1.5">
        <input
          type="number" min="0" max="24" className={box}
          value={Math.floor(minutes / 60)}
          onChange={e => onChange(Math.max(0, Number(e.target.value)) * 60 + (minutes % 60))}
        />
        <span className="text-xs text-gray-500">h</span>
        <input
          type="number" min="0" max="59" step="5" className={box}
          value={minutes % 60}
          onChange={e => onChange(Math.floor(minutes / 60) * 60 + Math.min(59, Math.max(0, Number(e.target.value))))}
        />
        <span className="text-xs text-gray-500">min</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_LENGTHS.map(m => (
          <button
            key={m}
            type="button"
            onClick={() => onChange(m)}
            className={`px-2 py-1 rounded-full text-[11px] font-medium transition-colors ${
              minutes === m ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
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
    <div className="bg-gray-50 rounded-xl px-3 py-2 space-y-1">
      <p className="text-xs font-semibold text-gray-700">
        {t('schedule.panel.previewCount', { count: total })}
        {form.days.length > 1 && (
          <span className="font-normal text-gray-500"> · {t('schedule.panel.daysTimes', { days: form.days.length, slots: slots.length })}</span>
        )}
      </p>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-600 tabular-nums">
        {slots.map((s, i) => (
          <span key={i}>
            {s.start}
            {s.dayOffset > 0 && <sup className="text-gray-400">+1</sup>}
          </span>
        ))}
      </div>
      {tail.minutes !== nominal && (
        <p className="text-[11px] text-amber-700">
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
      <h3 className="text-sm font-semibold text-gray-900">{isNew ? t('schedule.panel.newTitle') : t('schedule.panel.editTitle')}</h3>

      <label className="block">
        <span className="text-xs text-gray-500">{t('schedule.panel.team')}</span>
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
        <span className="text-xs text-gray-500">{isNew ? t('schedule.panel.days') : t('schedule.panel.day')}</span>
        <DayChips days={windowDays} selected={form.days} onPick={pickDay} />
      </div>

      <div className="flex gap-3">
        <label className="flex-1">
          <span className="text-xs text-gray-500">{isNew ? t('schedule.panel.coversFrom') : t('schedule.panel.start')}</span>
          <input type="time" value={form.startTime} onChange={e => setForm({ ...form, startTime: e.target.value })} className={FIELD} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-gray-500">{isNew ? t('schedule.panel.coversTo') : t('schedule.panel.end')}</span>
          <input type="time" value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} className={FIELD} />
        </label>
      </div>
      {overnight && <p className="text-xs text-amber-600">{t('schedule.panel.overnight')}</p>}

      {isNew && <SlotLength minutes={form.slotMinutes} onChange={m => setForm({ ...form, slotMinutes: m })} />}

      <label className="block">
        <span className="text-xs text-gray-500">{t('schedule.panel.titleOptional')}</span>
        <input
          value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })}
          placeholder={teams.find(tm => tm.id === form.teamId)?.name ?? t('common.shift')}
          className={FIELD}
        />
      </label>

      <div className="flex gap-3">
        <label className="w-24">
          <span className="text-xs text-gray-500">{isNew ? t('schedule.panel.slotsEach') : t('schedule.panel.slots')}</span>
          <input type="number" min="1" value={form.capacity} onChange={e => setForm({ ...form, capacity: Math.max(1, Number(e.target.value)) })} className={FIELD} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-gray-500">{t('schedule.panel.location')}</span>
          <input value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} className={FIELD} />
        </label>
      </div>

      <label className="block">
        <span className="text-xs text-gray-500">{t('schedule.panel.notes')}</span>
        <textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className={FIELD} />
      </label>

      {isNew && <Preview form={form} />}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button onClick={onCancel} disabled={saving} className="flex-1 rounded-xl border border-gray-300 text-gray-700 py-2 text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40">
          {t('common.cancel')}
        </button>
        <button onClick={handleSave} disabled={saving} className="flex-1 rounded-xl bg-indigo-600 text-white py-2 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-40">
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
    <div className="bg-gray-50 rounded-xl px-3 py-2 space-y-1">
      <p className="text-[11px] text-gray-500">
        {t('schedule.panel.memberTotal', { count: own.length, hours: Math.round(hours) })}
      </p>
      {own.map(s => (
        <p
          key={s.id}
          className={`text-[11px] tabular-nums ${s.id === currentShiftId ? 'text-indigo-700 font-medium' : 'text-gray-600'}`}
        >
          {formatDay(toISODate(new Date(s.start)))} · {formatTime(s.start)}–{formatTime(s.end)}
          {s.team_name && <span className="text-gray-400"> · {s.team_name}</span>}
        </p>
      ))}
    </div>
  )
}

// ── empty state: festival-wide summary ────────────────────────────────────────

function Summary({ shifts, assignable, teams }: {
  shifts: Shift[]
  assignable: Assignable[]
  teams: FestivalTeam[]
}) {
  const { t } = useTranslation()
  const coverage = coverageByTeam(shifts, teams)
  const idle = unassignedVolunteers(shifts, assignable)
  const busiest = busiestVolunteers(shifts)

  return (
    <div className="space-y-5">
      <p className="text-sm text-gray-400">{t('schedule.panel.pickShift')}</p>

      {coverage.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('schedule.panel.coverageByTeam')}</h3>
          {coverage.map(t => {
            const pct = t.slots === 0 ? 0 : Math.round((t.filled / t.slots) * 100)
            return (
              <div key={t.id}>
                <div className="flex justify-between text-xs text-gray-600">
                  <span className="truncate">{t.name}</span>
                  <span className="tabular-nums shrink-0">{t.filled}/{t.slots}</span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${pct === 100 ? 'bg-emerald-600' : pct === 0 ? 'bg-red-500' : 'bg-amber-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {idle.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-red-600 uppercase tracking-wide">
            {t('schedule.panel.idle', { count: idle.length })}
          </h3>
          <p className="text-xs text-gray-600">{idle.map(v => `${v.first_name} ${v.last_name}`).join(', ')}</p>
        </div>
      )}

      {busiest.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('schedule.panel.busiest')}</h3>
          {busiest.map(v => (
            <p key={v.application_id} className="flex justify-between text-xs text-gray-600">
              <span className="truncate">{v.name}</span>
              <span className="tabular-nums shrink-0 text-gray-400">{v.shifts} · {Math.round(v.hours)}h</span>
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
        <Summary shifts={allShifts} assignable={assignable} teams={teams} />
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
          className="text-xs text-indigo-600 hover:text-indigo-800 transition-colors"
        >
          ← {t('schedule.panel.backOverview')}
        </button>

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900 truncate">{shiftLabel(shift)}</h2>
            <p className="text-xs text-gray-500">
              {formatDay(day)} · {formatTime(shift.start)}–{formatTime(shift.end)}
              {shift.team_name && ` · ${shift.team_name}`}
            </p>
            {shift.location && <p className="text-xs text-gray-400">{shift.location}</p>}
          </div>
          {isAdmin && (
            <div className="flex gap-1 shrink-0">
              <button
                onClick={() => onEdit({ form: formFromShift(shift), isNew: false })}
                className="px-2 py-1 text-xs text-gray-500 hover:text-indigo-600 transition-colors"
              >
                {t('common.edit')}
              </button>
              <button onClick={() => onDelete(shift)} className="px-2 py-1 text-xs text-gray-400 hover:text-red-600 transition-colors">
                ✕
              </button>
            </div>
          )}
        </div>

        {shift.notes && <p className="text-xs text-gray-600 bg-gray-50 rounded-xl px-3 py-2">{shift.notes}</p>}

        {error && <p className="text-sm text-red-600">{error}</p>}

        {moving && (
          <div className="border border-indigo-200 bg-indigo-50/40 rounded-xl p-3">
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
              <div key={a.application_id} className="rounded-xl border border-gray-200 overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
                  <button
                    onClick={() => onHighlight(open ? null : a.application_id)}
                    className="flex-1 min-w-0 text-left"
                    title={t('schedule.panel.highlightTitle')}
                  >
                    <span className="block text-sm text-gray-900 truncate">{a.first_name} {a.last_name}</span>
                    <span className="block text-[11px] text-gray-400">{load(a.application_id)}</span>
                  </button>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${rank === null ? 'bg-gray-100 text-gray-400' : 'bg-indigo-100 text-indigo-700'}`}>
                    {rankLabel(rank)}
                  </span>
                  {isAdmin && (
                    <>
                      <button
                        onClick={() => { setMoving(a); setError('') }}
                        disabled={busy}
                        title={t('schedule.panel.moveTitle')}
                        className="text-xs text-gray-400 hover:text-indigo-600 transition-colors shrink-0"
                      >
                        ⇄
                      </button>
                      <button
                        onClick={() => run(() => api.unassignFromShift(shift.id, a.application_id))}
                        disabled={busy}
                        className="text-xs text-gray-400 hover:text-red-600 transition-colors shrink-0"
                      >
                        ✕
                      </button>
                    </>
                  )}
                </div>
                {warnings.length > 0 && (
                  <p className="px-3 pb-1.5 text-[11px] text-amber-700">⚠ {warnings.join(' · ')}</p>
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
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-gray-300 text-left hover:border-indigo-400 hover:bg-indigo-50/50 transition-colors disabled:hover:border-gray-300 disabled:hover:bg-transparent"
            >
              <span className="w-1.5 h-1.5 rounded-full border border-gray-300 shrink-0" />
              <span className="text-sm text-gray-400">{t('schedule.panel.emptySlot')}</span>
            </button>
          ))}
        </div>

        {isAdmin && picking && freeSlots > 0 && (
          <div className="space-y-2 border-t border-gray-100 pt-3">
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('schedule.panel.searchVolunteers')}
              className={FIELD}
            />
            <ul className="space-y-1 max-h-72 overflow-y-auto">
              {candidates.length === 0 && (
                <li className="text-sm text-gray-400 px-1 py-2">{t('schedule.panel.noVolunteerLeft')}</li>
              )}
              {candidates.map(c => {
                const warnings = volunteerWarnings(allShifts, c.application_id, shift, c.rank)
                return (
                  <li key={c.application_id}>
                    <button
                      onClick={() => run(() => api.assignToShift(shift.id, c.application_id))}
                      disabled={busy}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left hover:bg-indigo-50 transition-colors disabled:opacity-40"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm text-gray-900 truncate">{c.first_name} {c.last_name}</span>
                        <span className="block text-[11px] text-gray-400">{load(c.application_id)}</span>
                        {warnings.length > 0 && <span className="block text-[11px] text-amber-700">⚠ {warnings.join(' · ')}</span>}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
                          c.rank === null ? 'bg-gray-100 text-gray-400' : c.rank === 1 ? 'bg-indigo-600 text-white' : 'bg-indigo-100 text-indigo-700'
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
