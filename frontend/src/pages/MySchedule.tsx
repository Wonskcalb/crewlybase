import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { MyShift } from '../lib/api'
import { daysBetween, formatDay, formatTime, toISODate } from './schedule/utils'

function label(s: MyShift) {
  return s.title || s.team_name || 'Shift'
}

function hours(s: MyShift) {
  return (new Date(s.end).getTime() - new Date(s.start).getTime()) / 3_600_000
}

export default function MySchedule() {
  const [shifts, setShifts] = useState<MyShift[]>([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    api.myShifts().then(setShifts).finally(() => setLoading(false))
  }, [])

  async function exportIcs() {
    setExporting(true)
    try {
      const url = await api.myShiftsIcs()
      const a = document.createElement('a')
      a.href = url
      a.download = 'crewlybase.ics'
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  if (loading) return <p className="text-sm text-gray-400">Loading your schedule…</p>

  if (shifts.length === 0) {
    return (
      <p className="text-sm text-gray-400">
        No shifts yet. Once a festival assigns you, they show up here.
      </p>
    )
  }

  const byFestival = new Map<number, MyShift[]>()
  for (const s of shifts) {
    byFestival.set(s.festival_id, [...(byFestival.get(s.festival_id) ?? []), s])
  }

  const total = shifts.reduce((n, s) => n + hours(s), 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-600">
          <span className="font-semibold text-gray-900">{shifts.length}</span> shift
          {shifts.length === 1 ? '' : 's'} · {Math.round(total)}h across{' '}
          {byFestival.size} festival{byFestival.size === 1 ? '' : 's'}
        </p>
        <button
          onClick={exportIcs}
          disabled={exporting}
          className="rounded-xl border border-gray-300 text-gray-700 px-4 py-2 text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40"
        >
          {exporting ? '…' : 'Add to calendar'}
        </button>
      </div>

      {[...byFestival.values()].map(festivalShifts => {
        const first = festivalShifts[0]
        const days = daysBetween(
          toISODate(new Date(first.start)),
          toISODate(new Date(festivalShifts[festivalShifts.length - 1].start)),
        )
        return (
          <div key={first.festival_id} className="space-y-2">
            <h2 className="text-sm font-semibold text-gray-900">{first.festival_name}</h2>
            {days.map(day => {
              const dayShifts = festivalShifts.filter(
                s => toISODate(new Date(s.start)) === day,
              )
              if (dayShifts.length === 0) return null
              const dayHours = dayShifts.reduce((n, s) => n + hours(s), 0)
              return (
                <div key={day} className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2 bg-gray-50">
                    <span className="text-sm font-medium text-gray-900">{formatDay(day)}</span>
                    <span className="text-xs text-gray-500 tabular-nums">{Math.round(dayHours)}h</span>
                  </div>
                  <ul>
                    {dayShifts.map(s => (
                      <li key={s.id} className="flex items-start gap-3 px-4 py-2.5 border-t border-gray-100">
                        <span className="text-sm text-gray-500 tabular-nums shrink-0">
                          {formatTime(s.start)}–{formatTime(s.end)}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm text-gray-900">
                            {label(s)}
                            {s.team_name && s.title && (
                              <span className="text-gray-400"> · {s.team_name}</span>
                            )}
                          </span>
                          {s.location && <span className="block text-xs text-gray-400">{s.location}</span>}
                          {s.notes && <span className="block text-xs text-gray-500 mt-0.5">{s.notes}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
