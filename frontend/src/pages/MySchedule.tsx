import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '../i18n'
import { api } from '../lib/api'
import type { MyShift, OpenSwap } from '../lib/api'
import { daysBetween, formatDay, formatTime, toISODate } from './schedule/utils'

function label(s: MyShift) {
  return s.title || s.team_name || i18n.t('mySchedule.shiftFallback')
}

function hours(s: MyShift) {
  return (new Date(s.end).getTime() - new Date(s.start).getTime()) / 3_600_000
}

// ── Swap board ────────────────────────────────────────────────────────────────

function SwapBoard({ festivalId, onTaken }: {
  festivalId: number
  onTaken: () => void
}) {
  const { t } = useTranslation()
  const [offers, setOffers] = useState<OpenSwap[] | null>(null)
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState('')

  // The list is already filtered server-side to shifts this volunteer could
  // actually take, so anything shown here is takeable.
  function load() {
    api.openSwaps(festivalId).then(setOffers).catch(() => setOffers([]))
  }
  useEffect(load, [festivalId])

  async function take(offer: OpenSwap) {
    setBusy(offer.assignment_id); setError('')
    try {
      await api.takeShift(offer.assignment_id)
      onTaken()
      load()
    } catch (err: any) {
      setError(err?.detail ?? t('mySchedule.errTake'))
      load()
    } finally {
      setBusy(0)
    }
  }

  if (!offers || offers.length === 0) return null

  return (
    <div className="border border-amber-200 bg-amber-50/50 rounded-xl overflow-hidden">
      <p className="px-4 py-2 text-xs font-semibold text-amber-900">
        {t('mySchedule.upForGrabs', { count: offers.length })}
      </p>
      <ul className="divide-y divide-amber-100">
        {offers.map(offer => (
          <li key={offer.assignment_id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-gray-900 truncate">
                {offer.title || offer.team_name || t('mySchedule.shiftFallback')}
              </span>
              <span className="block text-xs text-gray-500">
                {formatDay(toISODate(new Date(offer.start)))} · {formatTime(offer.start)}–{formatTime(offer.end)}
                {offer.location && ` · ${offer.location}`} · {t('mySchedule.heldBy', { name: offer.held_by })}
              </span>
            </span>
            <button
              onClick={() => take(offer)}
              disabled={busy === offer.assignment_id}
              className="shrink-0 min-h-11 rounded-xl bg-amber-600 text-white px-3 text-sm font-medium hover:bg-amber-700 transition-colors disabled:opacity-40"
            >
              {busy === offer.assignment_id ? '…' : t('mySchedule.takeIt')}
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="px-4 pb-2 text-xs text-red-600">{error}</p>}
    </div>
  )
}

export default function MySchedule() {
  const { t } = useTranslation()
  const [shifts, setShifts] = useState<MyShift[]>([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [offering, setOffering] = useState(0)
  const [error, setError] = useState('')

  function load() {
    return api.myShifts().then(setShifts)
  }
  useEffect(() => {
    load().finally(() => setLoading(false))
  }, [])

  async function toggleOffer(shift: MyShift) {
    setOffering(shift.assignment_id); setError('')
    try {
      const updated = await api.offerShift(shift.assignment_id, !shift.open_for_swap)
      setShifts(prev => prev.map(s => (s.assignment_id === updated.assignment_id ? updated : s)))
    } catch (err: any) {
      setError(err?.detail ?? t('mySchedule.errChange'))
    } finally {
      setOffering(0)
    }
  }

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

  if (loading) return <p className="text-sm text-gray-400">{t('mySchedule.loading')}</p>

  if (shifts.length === 0) {
    return (
      <p className="text-sm text-gray-400">
        {t('mySchedule.empty')}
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
          {t('mySchedule.summary', {
            shifts: t('mySchedule.shiftsCount', { count: shifts.length }),
            hours: Math.round(total),
            festivals: t('mySchedule.festivalsCount', { count: byFestival.size }),
          })}
        </p>
        <button
          onClick={exportIcs}
          disabled={exporting}
          className="rounded-xl border border-gray-300 text-gray-700 px-4 py-2 text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-40"
        >
          {exporting ? '…' : t('mySchedule.addToCalendar')}
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {[...byFestival.values()].map(festivalShifts => {
        const first = festivalShifts[0]
        const days = daysBetween(
          toISODate(new Date(first.start)),
          toISODate(new Date(festivalShifts[festivalShifts.length - 1].start)),
        )
        return (
          <div key={first.festival_id} className="space-y-2">
            <h2 className="text-sm font-semibold text-gray-900">{first.festival_name}</h2>
            <SwapBoard festivalId={first.festival_id} onTaken={load} />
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
                        {s.swappable && (
                          <button
                            onClick={() => toggleOffer(s)}
                            disabled={offering === s.assignment_id}
                            title={s.open_for_swap ? t('mySchedule.keepShift') : t('mySchedule.offerShift')}
                            className={`ml-auto shrink-0 min-h-11 px-2.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
                              s.open_for_swap
                                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border-gray-300 text-gray-500 hover:bg-gray-50'
                            }`}
                          >
                            {offering === s.assignment_id ? '…' : s.open_for_swap ? t('mySchedule.offered') : t('mySchedule.giveUp')}
                          </button>
                        )}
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
