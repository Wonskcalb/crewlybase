import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { Festival, FestivalTeam, Shift } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'

// ── date helpers ──────────────────────────────────────────────────────────────

function toISODate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Every day from `start` to `end` inclusive, as YYYY-MM-DD. */
function daysBetween(start: string, end: string): string[] {
  const out: string[] = []
  const cursor = new Date(`${start}T00:00`)
  const last = new Date(`${end}T00:00`)
  while (cursor <= last) {
    out.push(toISODate(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return out
}

const DAY_FMT = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const TIME_FMT = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

function formatDay(iso: string) {
  return DAY_FMT.format(new Date(`${iso}T00:00`))
}

function formatTime(iso: string) {
  return TIME_FMT.format(new Date(iso))
}

/** Combine a local date + time into a UTC ISO string; roll to next day if end <= start. */
function combine(date: string, time: string, rollOver = false) {
  const d = new Date(`${date}T${time}`)
  if (rollOver) d.setDate(d.getDate() + 1)
  return d.toISOString()
}

function shiftLabel(s: Shift) {
  return s.title || s.team_name || 'Shift'
}

// ── shift form ────────────────────────────────────────────────────────────────

type FormState = {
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

function emptyForm(date: string): FormState {
  return { date, startTime: '09:00', endTime: '13:00', teamId: null, title: '', capacity: 1, location: '', notes: '', repeatUntil: '' }
}

function formFromShift(s: Shift): FormState {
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

function ShiftModal({ initial, teams, isNew, windowEnd, onSave, onCancel }: {
  initial: FormState
  teams: FestivalTeam[]
  isNew: boolean
  windowEnd: string
  onSave: (f: FormState) => Promise<void>
  onCancel: () => void
}) {
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const overnight = form.endTime <= form.startTime

  async function handleSave() {
    setSaving(true); setError('')
    try {
      await onSave(form)
    } catch (err: any) {
      setError(err?.detail ?? 'Failed to save shift')
      setSaving(false)
    }
  }

  const field = 'w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500'

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <h2 className="text-lg font-bold text-gray-900">{isNew ? 'New shift' : 'Edit shift'}</h2>

        <div className="space-y-3">
          <label className="block">
            <span className="text-xs text-gray-500">Day</span>
            <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className={field} />
          </label>

          <div className="flex gap-3">
            <label className="flex-1">
              <span className="text-xs text-gray-500">Start</span>
              <input type="time" value={form.startTime} onChange={e => setForm({ ...form, startTime: e.target.value })} className={field} />
            </label>
            <label className="flex-1">
              <span className="text-xs text-gray-500">End</span>
              <input type="time" value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} className={field} />
            </label>
          </div>
          {overnight && <p className="text-xs text-amber-600">Ends the next morning.</p>}

          <label className="block">
            <span className="text-xs text-gray-500">Team</span>
            <select
              value={form.teamId ?? ''}
              onChange={e => setForm({ ...form, teamId: e.target.value ? Number(e.target.value) : null })}
              className={field}
            >
              <option value="">No team (cross-team)</option>
              {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-gray-500">Title (optional)</span>
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder={teams.find(t => t.id === form.teamId)?.name ?? 'Shift'} className={field} />
          </label>

          <div className="flex gap-3">
            <label className="w-24">
              <span className="text-xs text-gray-500">Slots</span>
              <input type="number" min="1" value={form.capacity} onChange={e => setForm({ ...form, capacity: Math.max(1, Number(e.target.value)) })} className={field} />
            </label>
            <label className="flex-1">
              <span className="text-xs text-gray-500">Location (optional)</span>
              <input value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} className={field} />
            </label>
          </div>

          <label className="block">
            <span className="text-xs text-gray-500">Notes (optional)</span>
            <textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className={field} />
          </label>

          {isNew && (
            <label className="block">
              <span className="text-xs text-gray-500">Repeat daily until (optional)</span>
              <input type="date" min={form.date} max={windowEnd} value={form.repeatUntil} onChange={e => setForm({ ...form, repeatUntil: e.target.value })} className={field} />
            </label>
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3 pt-1">
          <button onClick={onCancel} disabled={saving} className="flex-1 rounded-xl border border-gray-300 text-gray-700 py-2.5 text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40">
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving} className="flex-1 rounded-xl bg-indigo-600 text-white py-2.5 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-40">
            {saving ? '…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── ops window editor ─────────────────────────────────────────────────────────

function OpsWindowEditor({ festival, onChange }: {
  festival: Festival
  onChange: (f: Festival) => void
}) {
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
      setError(err?.detail ?? 'Failed to save window')
    } finally {
      setSaving(false)
    }
  }

  const field = 'rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500'

  if (!editing) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-gray-500">Working window</p>
          <p className="text-sm font-medium text-gray-900">
            {formatDay(festival.ops_start_date ?? festival.start_date)} → {formatDay(festival.ops_end_date ?? festival.end_date)}
          </p>
          {!custom && <p className="text-xs text-gray-400 mt-0.5">Same as the festival dates. Widen it for build-up / tear-down.</p>}
        </div>
        <button onClick={() => setEditing(true)} className="text-sm text-indigo-600 hover:text-indigo-800 font-medium shrink-0">
          Edit
        </button>
      </div>
    )
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
      <p className="text-xs text-gray-500">Working window — covers build-up and tear-down, not just the public dates.</p>
      <div className="flex flex-wrap gap-3">
        <label className="flex-1 min-w-32">
          <span className="text-xs text-gray-500">From</span>
          <input type="date" value={start} onChange={e => setStart(e.target.value)} className={`${field} w-full`} />
        </label>
        <label className="flex-1 min-w-32">
          <span className="text-xs text-gray-500">To</span>
          <input type="date" value={end} onChange={e => setEnd(e.target.value)} className={`${field} w-full`} />
        </label>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => save(start, end)} disabled={saving} className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50">
          {saving ? '…' : 'Save'}
        </button>
        <button onClick={() => setEditing(false)} disabled={saving} className="rounded-xl border border-gray-300 text-gray-700 px-4 py-2 text-sm font-medium hover:bg-gray-50 transition-colors">
          Cancel
        </button>
        {custom && (
          <button onClick={() => save(null, null)} disabled={saving} className="rounded-xl text-gray-500 px-3 py-2 text-sm hover:text-gray-700 transition-colors">
            Reset to festival dates
          </button>
        )}
      </div>
    </div>
  )
}

// ── section ───────────────────────────────────────────────────────────────────

export default function ScheduleSection({ festival, teams, isAdmin, onFestivalChange }: {
  festival: Festival
  teams: FestivalTeam[]
  isAdmin: boolean
  onFestivalChange: (f: Festival) => void
}) {
  const [shifts, setShifts] = useState<Shift[]>([])
  const [loading, setLoading] = useState(true)
  const [teamFilter, setTeamFilter] = useState<number | null>(null)
  const [editing, setEditing] = useState<{ form: FormState; shift: Shift | null } | null>(null)
  const [deleting, setDeleting] = useState<Shift | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  useEffect(() => {
    api.listShifts(festival.id).then(setShifts).finally(() => setLoading(false))
  }, [festival.id])

  const windowStart = festival.ops_start_date ?? festival.start_date
  const windowEnd = festival.ops_end_date ?? festival.end_date
  const days = daysBetween(windowStart, windowEnd)

  const visible = teamFilter === null ? shifts : shifts.filter(s => s.team_id === teamFilter)
  const byDay = new Map<string, Shift[]>()
  for (const s of visible) {
    const key = toISODate(new Date(s.start))
    byDay.set(key, [...(byDay.get(key) ?? []), s])
  }

  async function handleSave(form: FormState) {
    const rollOver = form.endTime <= form.startTime
    const payload = {
      team_id: form.teamId,
      title: form.title,
      start: combine(form.date, form.startTime),
      end: combine(form.date, form.endTime, rollOver),
      capacity: form.capacity,
      location: form.location,
      notes: form.notes,
    }
    if (editing?.shift) {
      const updated = await api.updateShift(editing.shift.id, payload)
      setShifts(shifts.map(s => (s.id === updated.id ? updated : s)))
    } else {
      const created = await api.createShift(festival.id, { ...payload, repeat_until: form.repeatUntil || null })
      setShifts([...shifts, ...created].sort((a, b) => a.start.localeCompare(b.start)))
    }
    setEditing(null)
  }

  function toggleDay(day: string) {
    const next = new Set(collapsed)
    next.has(day) ? next.delete(day) : next.add(day)
    setCollapsed(next)
  }

  if (loading) return <p className="text-sm text-gray-400">Loading schedule…</p>

  return (
    <div className="space-y-4">
      {isAdmin && <OpsWindowEditor festival={festival} onChange={onFestivalChange} />}

      {teams.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTeamFilter(null)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${teamFilter === null ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          >
            All teams
          </button>
          {teams.map(t => (
            <button
              key={t.id}
              onClick={() => setTeamFilter(t.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${teamFilter === t.id ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {days.map(day => {
          const dayShifts = (byDay.get(day) ?? []).sort((a, b) => a.start.localeCompare(b.start))
          const isOpen = !collapsed.has(day)
          const outsidePublic = day < festival.start_date || day > festival.end_date
          return (
            <div key={day} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-3">
                <button onClick={() => toggleDay(day)} className="flex items-center gap-2 text-left flex-1 min-w-0">
                  <span className={`text-gray-400 text-xs transition-transform ${isOpen ? 'rotate-90' : ''}`}>▶</span>
                  <span className="text-sm font-medium text-gray-900">{formatDay(day)}</span>
                  {outsidePublic && (
                    <span className="text-[10px] uppercase tracking-wide bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full shrink-0">
                      off-festival
                    </span>
                  )}
                  <span className="text-xs text-gray-400">{dayShifts.length || 'no'} shift{dayShifts.length === 1 ? '' : 's'}</span>
                </button>
                {isAdmin && (
                  <button
                    onClick={() => setEditing({ form: { ...emptyForm(day), teamId: teamFilter }, shift: null })}
                    className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 text-lg leading-none hover:bg-indigo-100 transition-colors shrink-0"
                    title="Add a shift"
                  >
                    +
                  </button>
                )}
              </div>

              {isOpen && dayShifts.length > 0 && (
                <ul className="border-t border-gray-100">
                  {dayShifts.map(s => (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-gray-50 last:border-0">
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
                      <span className="text-xs text-gray-400 shrink-0">{s.capacity} slot{s.capacity === 1 ? '' : 's'}</span>
                      {isAdmin && (
                        <div className="flex gap-1 shrink-0">
                          <button onClick={() => setEditing({ form: formFromShift(s), shift: s })} className="px-2 py-1 text-xs text-gray-500 hover:text-indigo-600 transition-colors">
                            Edit
                          </button>
                          <button onClick={() => setDeleting(s)} className="px-2 py-1 text-xs text-gray-400 hover:text-red-600 transition-colors">
                            ✕
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>

      <p className="text-xs text-gray-400">
        Shifts must fall inside the working window. Assigning volunteers comes next.
      </p>

      {editing && (
        <ShiftModal
          initial={editing.form}
          teams={teams}
          isNew={!editing.shift}
          windowEnd={windowEnd}
          onSave={handleSave}
          onCancel={() => setEditing(null)}
        />
      )}

      {deleting && (
        <ConfirmModal
          title="Delete shift"
          message={`Delete "${shiftLabel(deleting)}" on ${formatDay(toISODate(new Date(deleting.start)))}?`}
          confirmLabel="Delete"
          onConfirm={async () => {
            await api.deleteShift(deleting.id)
            setShifts(shifts.filter(s => s.id !== deleting.id))
            setDeleting(null)
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  )
}
