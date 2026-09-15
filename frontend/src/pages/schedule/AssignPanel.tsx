import { useState } from 'react'
import { api } from '../../lib/api'
import type { Assignable, Shift } from '../../lib/api'
import {
  choiceRank,
  formatDay,
  formatTime,
  rankLabel,
  shiftLabel,
  toISODate,
  workloadByApplication,
} from './utils'

export default function AssignPanel({ shift, assignable, allShifts, onChange, onClose }: {
  shift: Shift
  assignable: Assignable[]
  allShifts: Shift[]
  onChange: (s: Shift) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const day = toISODate(new Date(shift.start))
  const workload = workloadByApplication(allShifts, day)
  const assignedIds = new Set(shift.assignments.map(a => a.application_id))
  const full = shift.assignments.length >= shift.capacity

  const candidates = assignable
    .filter(a => !assignedIds.has(a.application_id))
    .filter(a => `${a.first_name} ${a.last_name}`.toLowerCase().includes(query.toLowerCase()))
    .map(a => ({ ...a, rank: choiceRank(a, shift.team_id) }))
    // Best team-choice rank first, unpicked last.
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.first_name.localeCompare(b.first_name))

  async function run(fn: () => Promise<Shift>) {
    setBusy(true); setError('')
    try {
      onChange(await fn())
    } catch (err: any) {
      setError(err?.detail ?? 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  function loadLabel(applicationId: number) {
    const w = workload.get(applicationId) ?? { day: 0, total: 0 }
    return `${w.day} this day · ${w.total} total`
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] flex flex-col">
        <div>
          <h2 className="text-lg font-bold text-gray-900">{shiftLabel(shift)}</h2>
          <p className="text-sm text-gray-500">
            {formatDay(day)} · {formatTime(shift.start)}–{formatTime(shift.end)}
            {shift.team_name && ` · ${shift.team_name}`}
          </p>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs text-gray-500">Assigned {shift.assignments.length}/{shift.capacity}</p>
          {shift.assignments.length === 0 ? (
            <p className="text-sm text-gray-400">Nobody yet.</p>
          ) : (
            <ul className="space-y-1">
              {shift.assignments.map(a => (
                <li key={a.application_id} className="flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm text-gray-900 truncate">{a.first_name} {a.last_name}</span>
                    <span className="block text-[11px] text-gray-400">{loadLabel(a.application_id)}</span>
                  </span>
                  <button
                    onClick={() => run(() => api.unassignFromShift(shift.id, a.application_id))}
                    disabled={busy}
                    className="text-xs text-gray-400 hover:text-red-600 transition-colors shrink-0 px-2 py-1"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex-1 min-h-0 flex flex-col gap-2 border-t border-gray-100 pt-3">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={full ? 'Shift is full — raise its capacity' : 'Search accepted volunteers'}
            disabled={full}
            className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-gray-50"
          />
          <ul className="overflow-y-auto space-y-1">
            {candidates.length === 0 && (
              <li className="text-sm text-gray-400 px-1 py-2">No accepted volunteer left to add.</li>
            )}
            {candidates.map(c => (
              <li key={c.application_id}>
                <button
                  onClick={() => run(() => api.assignToShift(shift.id, c.application_id))}
                  disabled={busy || full}
                  className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left hover:bg-indigo-50 transition-colors disabled:opacity-40"
                >
                  <span className="min-w-0">
                    <span className="block text-sm text-gray-900 truncate">{c.first_name} {c.last_name}</span>
                    <span className="block text-[11px] text-gray-400">{loadLabel(c.application_id)}</span>
                  </span>
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
                      c.rank === null
                        ? 'bg-gray-100 text-gray-400'
                        : c.rank === 1
                        ? 'bg-indigo-600 text-white'
                        : 'bg-indigo-100 text-indigo-700'
                    }`}
                  >
                    {rankLabel(c.rank)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <button onClick={onClose} className="rounded-xl border border-gray-300 text-gray-700 py-2.5 text-sm font-medium hover:bg-gray-50 transition-colors">
          Done
        </button>
      </div>
    </div>
  )
}
