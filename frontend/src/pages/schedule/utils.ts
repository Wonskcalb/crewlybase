import i18n from '../../i18n'
import type { Assignable, FestivalTeam, Shift } from '../../lib/api'

// ── dates ─────────────────────────────────────────────────────────────────────

export function toISODate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Every day from `start` to `end` inclusive, as YYYY-MM-DD. */
export function daysBetween(start: string, end: string): string[] {
  const out: string[] = []
  const cursor = new Date(`${start}T00:00`)
  const last = new Date(`${end}T00:00`)
  while (cursor <= last) {
    out.push(toISODate(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return out
}

// Locale follows the chosen UI language, so day/month names are French in FR.
export function formatDay(iso: string) {
  return new Intl.DateTimeFormat(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(`${iso}T00:00`))
}

export function formatShortDay(iso: string) {
  return new Intl.DateTimeFormat(i18n.language, { weekday: 'short', day: 'numeric' })
    .format(new Date(`${iso}T00:00`))
}

export function formatTime(iso: string | Date) {
  return new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' })
    .format(typeof iso === 'string' ? new Date(iso) : iso)
}

// ── slot splitting ────────────────────────────────────────────────────────────

/** One generated shift, in wall clock. `dayOffset` is 1 once past midnight. */
export type Slot = { start: string; end: string; dayOffset: number; minutes: number }

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

function toClock(total: number) {
  const m = total % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/**
 * Preview of the shifts a window produces — mirrors `_slots` in the backend,
 * which is what actually creates them. The last slot absorbs the remainder
 * rather than leaving a runt: 16:00→19:15 by 1h gives 16–17, 17–18, 18–19:15.
 * An end at or before the start means the window runs into the next morning.
 */
export function slotsInWindow(startTime: string, endTime: string, slotMinutes: number): Slot[] {
  const from = toMinutes(startTime)
  let span = toMinutes(endTime) - from
  if (span <= 0) span += 1440

  const step = slotMinutes > 0 ? slotMinutes : span
  const at = (a: number, b: number) => ({
    start: toClock(from + a),
    end: toClock(from + b),
    dayOffset: Math.floor((from + a) / 1440),
    minutes: b - a,
  })

  const out: Slot[] = []
  let cursor = 0
  while (span - cursor >= 2 * step) {
    out.push(at(cursor, cursor + step))
    cursor += step
  }
  out.push(at(cursor, span))
  return out
}

export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h}h` : h === 0 ? `${m}min` : `${h}h${String(m).padStart(2, '0')}`
}

/** Hours since local midnight — fractional, so 09:30 is 9.5. */
export function hoursFromMidnight(d: Date) {
  return d.getHours() + d.getMinutes() / 60
}

export function shiftLabel(s: Shift) {
  return s.title || s.team_name || i18n.t('common.shift')
}

// ── fill level ────────────────────────────────────────────────────────────────

export type Fill = 'empty' | 'partial' | 'full'

export function fillLevel(s: Shift): Fill {
  if (s.assignments.length === 0) return 'empty'
  return s.assignments.length >= s.capacity ? 'full' : 'partial'
}

/** Saturated on purpose — the pale variants were unreadable at a glance. */
export const FILL_BADGE: Record<Fill, string> = {
  empty: 'bg-red-500 text-white',
  partial: 'bg-amber-500 text-white',
  full: 'bg-emerald-600 text-white',
}

export const FILL_BORDER: Record<Fill, string> = {
  empty: 'border-red-500',
  partial: 'border-amber-500',
  full: 'border-emerald-600',
}

export const FILL_BLOCK: Record<Fill, string> = {
  empty: 'bg-red-50 border-red-500',
  partial: 'bg-amber-50 border-amber-500',
  full: 'bg-emerald-50 border-emerald-600',
}

export function fillLabel(f: Fill): string {
  return i18n.t(`schedule.fill.${f}`)
}

// ── gaps ──────────────────────────────────────────────────────────────────────

export type Gap = { teamName: string; start: Date; end: Date }

/**
 * Uncovered stretches between consecutive shifts of the same team, within one day.
 * Computed per team — a "gap" across mixed teams would be meaningless.
 */
export function findGaps(dayShifts: Shift[]): Gap[] {
  const byTeam = new Map<string, Shift[]>()
  for (const s of dayShifts) {
    const key = s.team_name ?? '—'
    byTeam.set(key, [...(byTeam.get(key) ?? []), s])
  }

  const gaps: Gap[] = []
  for (const [teamName, teamShifts] of byTeam) {
    const sorted = [...teamShifts].sort((a, b) => a.start.localeCompare(b.start))
    let covered = new Date(sorted[0].end)
    for (const s of sorted.slice(1)) {
      const start = new Date(s.start)
      if (start > covered) gaps.push({ teamName, start: new Date(covered), end: start })
      const end = new Date(s.end)
      if (end > covered) covered = end
    }
  }
  return gaps.sort((a, b) => a.start.getTime() - b.start.getTime())
}

// ── volunteer workload ────────────────────────────────────────────────────────

export type Workload = { day: number; total: number }

/**
 * How many shifts each volunteer already has — that day and across the festival.
 * Derived from the shifts already in memory; no extra request.
 */
export function workloadByApplication(shifts: Shift[], day: string): Map<number, Workload> {
  const out = new Map<number, Workload>()
  for (const s of shifts) {
    const sameDay = toISODate(new Date(s.start)) === day
    for (const a of s.assignments) {
      const current = out.get(a.application_id) ?? { day: 0, total: 0 }
      out.set(a.application_id, {
        day: current.day + (sameDay ? 1 : 0),
        total: current.total + 1,
      })
    }
  }
  return out
}

// ── team preference rank ──────────────────────────────────────────────────────

/** 1-based rank of a shift's team in a volunteer's ordered choices; null if unpicked. */
export function choiceRank(candidate: Assignable, teamId: number | null): number | null {
  if (teamId === null) return null
  const i = candidate.team_ids.indexOf(teamId)
  return i === -1 ? null : i + 1
}

export function rankLabel(rank: number | null): string {
  if (rank === null) return i18n.t('schedule.rankNull')
  return i18n.t('schedule.rankChoice', { count: rank, ordinal: true })
}

/**
 * Badge text for how many earlier editions of the series an applicant already did.
 * Null at 0: a first-timer has nothing to show.
 */
// ponytail: capped at 5 — past that the exact number is noise at list-scan speed,
// and the application detail view already names every edition.
export function priorEditionsLabel(count: number): string | null {
  if (count < 1) return null
  return count >= 5 ? 'x5+' : `x${count}`
}

// ── per-volunteer views ───────────────────────────────────────────────────────

export function shiftsForApplication(shifts: Shift[], applicationId: number): Shift[] {
  return shifts
    .filter(s => s.assignments.some(a => a.application_id === applicationId))
    .sort((a, b) => a.start.localeCompare(b.start))
}

export function durationHours(s: Shift) {
  return (new Date(s.end).getTime() - new Date(s.start).getTime()) / 3_600_000
}

const MANY_SHIFTS_PER_DAY = 3
const LONG_DAY_HOURS = 10

/** Things worth flagging before putting this volunteer on this shift. */
export function volunteerWarnings(
  allShifts: Shift[],
  applicationId: number,
  shift: Shift,
  rank: number | null,
): string[] {
  const day = toISODate(new Date(shift.start))
  const sameDay = shiftsForApplication(allShifts, applicationId).filter(
    s => toISODate(new Date(s.start)) === day,
  )
  const hours = sameDay.reduce((n, s) => n + durationHours(s), 0)

  const out: string[] = []
  if (sameDay.length >= MANY_SHIFTS_PER_DAY) out.push(i18n.t('schedule.warnShifts', { count: sameDay.length }))
  if (hours >= LONG_DAY_HOURS) out.push(i18n.t('schedule.warnHours', { hours: Math.round(hours) }))
  if (shift.team_id !== null && rank === null) out.push(i18n.t('schedule.warnNotPicked'))
  return out
}

// ── festival-wide summary ─────────────────────────────────────────────────────

export function coverageByTeam(shifts: Shift[], teams: FestivalTeam[]) {
  return [...teams, { id: -1, name: 'Cross-team' } as FestivalTeam]
    .map(t => {
      const own = shifts.filter(s => (s.team_id ?? -1) === t.id)
      return {
        id: t.id,
        name: t.name,
        slots: own.reduce((n, s) => n + s.capacity, 0),
        filled: own.reduce((n, s) => n + s.assignments.length, 0),
      }
    })
    .filter(t => t.slots > 0)
}

/** Accepted volunteers with no shift at all — the cheapest oversight to catch. */
export function unassignedVolunteers(shifts: Shift[], assignable: Assignable[]): Assignable[] {
  const assigned = new Set(shifts.flatMap(s => s.assignments.map(a => a.application_id)))
  return assignable.filter(a => !assigned.has(a.application_id))
}

export function busiestVolunteers(shifts: Shift[], limit = 5) {
  const counts = new Map<number, { name: string; shifts: number; hours: number }>()
  for (const s of shifts) {
    for (const a of s.assignments) {
      const current = counts.get(a.application_id) ?? {
        name: `${a.first_name} ${a.last_name}`,
        shifts: 0,
        hours: 0,
      }
      counts.set(a.application_id, {
        ...current,
        shifts: current.shifts + 1,
        hours: current.hours + durationHours(s),
      })
    }
  }
  return [...counts.entries()]
    .map(([application_id, v]) => ({ application_id, ...v }))
    .sort((a, b) => b.hours - a.hours)
    .slice(0, limit)
}


// ── calendar geometry ─────────────────────────────────────────────────────────

/** Where a shift sits within one local day, in fractional hours. Null if absent that day. */
export function daySegment(shift: Shift, day: string): { from: number; to: number; clipped: boolean } | null {
  const dayStart = new Date(`${day}T00:00`)
  const dayEnd = new Date(dayStart)
  dayEnd.setDate(dayEnd.getDate() + 1)

  const start = new Date(shift.start)
  const end = new Date(shift.end)
  if (end <= dayStart || start >= dayEnd) return null

  return {
    from: start <= dayStart ? 0 : hoursFromMidnight(start),
    to: end >= dayEnd ? 24 : hoursFromMidnight(end),
    clipped: start < dayStart || end > dayEnd,
  }
}

export type Placed = { shift: Shift; from: number; to: number; clipped: boolean; lane: number; lanes: number }

/** Side-by-side placement for overlapping blocks, Google-Calendar style. */
export function layout(items: { shift: Shift; from: number; to: number; clipped: boolean }[]): Placed[] {
  const sorted = [...items].sort((a, b) => a.from - b.from || a.to - b.to)
  const laneEnds: number[] = []
  const placed = sorted.map(item => {
    let lane = laneEnds.findIndex(end => end <= item.from)
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(item.to) }
    else laneEnds[lane] = item.to
    return { ...item, lane, lanes: 1 }
  })
  // Width is driven by the busiest moment each block lives through.
  for (const p of placed) {
    const overlapping = placed.filter(o => o.from < p.to && o.to > p.from)
    const lanes = Math.max(...overlapping.map(o => o.lane)) + 1
    for (const o of overlapping) o.lanes = Math.max(o.lanes, lanes)
  }
  return placed
}
