import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import type { Assignable, Assignment, Festival, FestivalTeam, Shift } from '../../lib/api'
import {
  busiestVolunteers,
  choiceRank,
  coverageByTeam,
  durationHours,
  formatDay,
  formatTime,
  rankLabel,
  shiftLabel,
  shiftsForApplication,
  toISODate,
  unassignedVolunteers,
  volunteerWarnings,
  workloadByApplication,
} from './utils'

export type ShiftForm = {
  date: string
  startTime: string
  endTime: string
  teamId: number | null
  title: string
  capacity: number
  location: string
  notes: string
  repeatUntil: string
}

export function emptyForm(date: string, teamId: number | null = null): ShiftForm {
  return { date, startTime: '09:00', endTime: '13:00', teamId, title: '', capacity: 1, location: '', notes: '', repeatUntil: '' }
}

export function formFromShift(s: Shift): ShiftForm {
  const start = new Date(s.start)
  const end = new Date(s.end)
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return {
    date: toISODate(start),
    startTime: hhmm(start),
    endTime: hhmm(end),
    teamId: s.team_id,
    title: s.title,
    capacity: s.capacity,
    location: s.location,
    notes: s.notes,
    repeatUntil: '',
  }
}

const FIELD = 'w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500'

// ── shift editor ──────────────────────────────────────────────────────────────

function ShiftEditor({ initial, teams, isNew, windowEnd, onSave, onCancel }: {
  initial: ShiftForm
  teams: FestivalTeam[]
  isNew: boolean
  windowEnd: string
  onSave: (f: ShiftForm) => Promise<void>
  onCancel: () => void
}) {
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { setForm(initial); setError('') }, [initial])

  const overnight = form.endTime <= form.startTime

  async function handleSave() {
    setSaving(true); setError('')
    try {
      await onSave(form)
    } catch (err: any) {
      setError(err?.detail ?? 'Failed to save shift')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-gray-900">{isNew ? 'New shift' : 'Edit shift'}</h3>

      <label className="block">
        <span className="text-xs text-gray-500">Day</span>
        <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className={FIELD} />
      </label>

      <div className="flex gap-3">
        <label className="flex-1">
          <span className="text-xs text-gray-500">Start</span>
          <input type="time" value={form.startTime} onChange={e => setForm({ ...form, startTime: e.target.value })} className={FIELD} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-gray-500">End</span>
          <input type="time" value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} className={FIELD} />
        </label>
      </div>
      {overnight && <p className="text-xs text-amber-600">Ends the next morning.</p>}

      <label className="block">
        <span className="text-xs text-gray-500">Team</span>
        <select
          value={form.teamId ?? ''}
          onChange={e => setForm({ ...form, teamId: e.target.value ? Number(e.target.value) : null })}
          className={FIELD}
        >
          <option value="">No team (cross-team)</option>
          {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>

      <label className="block">
        <span className="text-xs text-gray-500">Title (optional)</span>
        <input
          value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })}
          placeholder={teams.find(t => t.id === form.teamId)?.name ?? 'Shift'}
          className={FIELD}
        />
      </label>

      <div className="flex gap-3">
        <label className="w-24">
          <span className="text-xs text-gray-500">Slots</span>
          <input type="number" min="1" value={form.capacity} onChange={e => setForm({ ...form, capacity: Math.max(1, Number(e.target.value)) })} className={FIELD} />
        </label>
        <label className="flex-1">
          <span className="text-xs text-gray-500">Location</span>
          <input value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} className={FIELD} />
        </label>
      </div>

      <label className="block">
        <span className="text-xs text-gray-500">Notes</span>
        <textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className={FIELD} />
      </label>

      {isNew && (
        <label className="block">
          <span className="text-xs text-gray-500">Repeat daily until</span>
          <input type="date" min={form.date} max={windowEnd} value={form.repeatUntil} onChange={e => setForm({ ...form, repeatUntil: e.target.value })} className={FIELD} />
        </label>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button onClick={onCancel} disabled={saving} className="flex-1 rounded-xl border border-gray-300 text-gray-700 py-2 text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40">
          Cancel
        </button>
        <button onClick={handleSave} disabled={saving} className="flex-1 rounded-xl bg-indigo-600 text-white py-2 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-40">
          {saving ? '…' : 'Save'}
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
  const own = shiftsForApplication(allShifts, applicationId)
  const hours = own.reduce((n, s) => n + durationHours(s), 0)

  return (
    <div className="bg-gray-50 rounded-xl px-3 py-2 space-y-1">
      <p className="text-[11px] text-gray-500">
        {own.length} shift{own.length === 1 ? '' : 's'} · {Math.round(hours)}h total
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

// ── Move / swap picker ────────────────────────────────────────────────────────

function MovePicker({ assignment, current, allShifts, busy, onMove, onCancel }: {
  assignment: Assignment
  current: Shift
  allShifts: Shift[]
  busy: boolean
  onMove: (targetId: number, swapWith?: number) => void
  onCancel: () => void
}) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<number | null>(null)

  const targets = allShifts
    .filter(s => s.id !== current.id)
    .filter(s => `${shiftLabel(s)} ${formatDay(toISODate(new Date(s.start)))}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.start.localeCompare(b.start))

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-gray-700">
          Move {assignment.first_name} {assignment.last_name} to…
        </p>
        <button onClick={onCancel} className="text-xs text-gray-400 hover:text-gray-700 shrink-0">
          Cancel
        </button>
      </div>

      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Filter shifts"
        className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      <div className="max-h-72 overflow-y-auto space-y-1">
        {targets.length === 0 && <p className="text-xs text-gray-400 py-2">No other shift matches.</p>}
        {targets.map(target => {
          const full = target.assignments.length >= target.capacity
          const open = expanded === target.id
          return (
            <div key={target.id} className="rounded-xl border border-gray-200 overflow-hidden">
              <button
                // A full target cannot simply take one more, so it opens its
                // roster instead: the admin says who steps out.
                onClick={() => (full ? setExpanded(open ? null : target.id) : onMove(target.id))}
                disabled={busy}
                className="w-full text-left px-3 py-2 min-h-11 hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                <span className="block text-sm text-gray-900 truncate">{shiftLabel(target)}</span>
                <span className="block text-[11px] text-gray-400">
                  {formatDay(toISODate(new Date(target.start)))} · {formatTime(target.start)}–{formatTime(target.end)}
                  {' · '}
                  <span className={full ? 'text-amber-700' : ''}>
                    {target.assignments.length}/{target.capacity}{full ? ' — full, pick someone to swap' : ''}
                  </span>
                </span>
              </button>
              {open && (
                <div className="border-t border-gray-100 bg-gray-50 px-3 py-1.5 space-y-1">
                  {target.assignments.map(occupant => (
                    <button
                      key={occupant.id}
                      onClick={() => onMove(target.id, occupant.application_id)}
                      disabled={busy}
                      className="w-full text-left text-xs text-gray-700 hover:text-indigo-700 transition-colors min-h-11 disabled:opacity-50"
                    >
                      ⇄ Swap with {occupant.first_name} {occupant.last_name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Summary({ shifts, assignable, teams }: {
  shifts: Shift[]
  assignable: Assignable[]
  teams: FestivalTeam[]
}) {
  const coverage = coverageByTeam(shifts, teams)
  const idle = unassignedVolunteers(shifts, assignable)
  const busiest = busiestVolunteers(shifts)

  return (
    <div className="space-y-5">
      <p className="text-sm text-gray-400">Pick a shift to assign volunteers.</p>

      {coverage.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Coverage by team</h3>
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
            {idle.length} accepted volunteer{idle.length === 1 ? '' : 's'} with no shift
          </h3>
          <p className="text-xs text-gray-600">{idle.map(v => `${v.first_name} ${v.last_name}`).join(', ')}</p>
        </div>
      )}

      {busiest.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Busiest</h3>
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
  const [query, setQuery] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [moving, setMoving] = useState<Assignment | null>(null)
  const [error, setError] = useState('')

  useEffect(() => { setPicking(false); setQuery(''); setError('') }, [shift?.id])

  const windowEnd = festival.ops_end_date ?? festival.end_date

  if (editing) {
    return (
      <PanelShell open={open} onClose={onClose}>
        <ShiftEditor
          initial={editing.form}
          teams={teams}
          isNew={editing.isNew}
          windowEnd={windowEnd}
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
      setError(err?.detail ?? 'Something went wrong')
      return false
    } finally {
      setBusy(false)
    }
  }

  function load(applicationId: number) {
    const w = workload.get(applicationId) ?? { day: 0, total: 0 }
    return `${w.day} this day · ${w.total} total`
  }

  return (
    <PanelShell open={open} onClose={onClose}>
      <div className="space-y-4">
        <button
          onClick={onBackToOverview}
          className="text-xs text-indigo-600 hover:text-indigo-800 transition-colors"
        >
          ← Festival overview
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
                Edit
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
              assignment={moving}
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
                    title="Highlight this volunteer's shifts"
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
                        title="Move to another shift"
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
              <span className="text-sm text-gray-400">empty slot</span>
            </button>
          ))}
        </div>

        {isAdmin && picking && freeSlots > 0 && (
          <div className="space-y-2 border-t border-gray-100 pt-3">
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search accepted volunteers"
              className={FIELD}
            />
            <ul className="space-y-1 max-h-72 overflow-y-auto">
              {candidates.length === 0 && (
                <li className="text-sm text-gray-400 px-1 py-2">No accepted volunteer left to add.</li>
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

/** Bottom sheet on small screens, sticky column from lg up — CSS only, one markup. */
function PanelShell({ children, open, onClose }: { children: React.ReactNode; open: boolean; onClose: () => void }) {
  return (
    <aside
      className={`fixed inset-x-0 bottom-0 z-40 max-h-[75vh] overflow-y-auto bg-white border-t border-gray-200 rounded-t-2xl shadow-2xl p-5 lg:static lg:z-auto lg:w-96 lg:shrink-0 lg:max-h-[calc(100vh-9rem)] lg:rounded-2xl lg:border lg:shadow-none lg:sticky lg:top-0 ${
        open ? '' : 'hidden lg:block'
      }`}
    >
      <button
        onClick={onClose}
        className="lg:hidden absolute top-3 right-4 text-gray-400 hover:text-gray-700 text-lg leading-none"
        aria-label="Close"
      >
        ✕
      </button>
      {children}
    </aside>
  )
}
