import type { FestivalTeam, Shift } from '../../lib/api'
import {
  FILL_BLOCK,
  fillLevel,
  formatShortDay,
  formatTime,
  hoursFromMidnight,
  shiftLabel,
} from './utils'

const PX_PER_HOUR = 56
const NO_TEAM = -1

/** Where a shift sits within one local day, in fractional hours. Null if absent that day. */
function daySegment(shift: Shift, day: string): { from: number; to: number; clipped: boolean } | null {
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

type Placed = { shift: Shift; from: number; to: number; clipped: boolean; lane: number; lanes: number }

/** Side-by-side placement for overlapping blocks, Google-Calendar style. */
function layout(items: { shift: Shift; from: number; to: number; clipped: boolean }[]): Placed[] {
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

function hourRange(segments: { from: number; to: number }[]): [number, number] {
  if (segments.length === 0) return [8, 20]
  const min = Math.floor(Math.min(...segments.map(s => s.from)))
  const max = Math.ceil(Math.max(...segments.map(s => s.to)))
  return [Math.max(0, min), Math.min(24, Math.max(max, min + 4))]
}

function Block({ placed, offset, selected, dimmed, onClick }: {
  placed: Placed
  offset: number
  selected: boolean
  dimmed: boolean
  onClick: () => void
}) {
  const { shift, from, to, clipped, lane, lanes } = placed
  const fill = fillLevel(shift)
  const short = to - from < 1.25
  return (
    <button
      onClick={onClick}
      style={{
        top: `${(from - offset) * PX_PER_HOUR}px`,
        height: `${(to - from) * PX_PER_HOUR - 2}px`,
        left: `${(lane / lanes) * 100}%`,
        width: `${100 / lanes}%`,
      }}
      className={`absolute px-1.5 py-0.5 rounded-lg border-l-4 text-left overflow-hidden hover:brightness-95 transition-all ${FILL_BLOCK[fill]} ${
        selected ? 'ring-2 ring-indigo-600 ring-offset-1 z-10' : ''
      } ${dimmed ? 'opacity-30' : ''}`}
    >
      <span className={`block font-medium text-gray-900 truncate ${short ? 'text-[10px]' : 'text-xs'}`}>
        {shiftLabel(shift)}
      </span>
      {!short && (
        <span className="block text-[10px] text-gray-500 truncate">
          {formatTime(shift.start)}–{formatTime(shift.end)}{clipped && ' (+1)'}
        </span>
      )}
      <span className="block text-[10px] font-semibold text-gray-700 tabular-nums">
        {shift.assignments.length}/{shift.capacity}
      </span>
    </button>
  )
}

function HourGutter({ from, to }: { from: number; to: number }) {
  return (
    <div className="w-12 shrink-0 relative" style={{ height: `${(to - from) * PX_PER_HOUR}px` }}>
      {Array.from({ length: to - from }, (_, i) => (
        <div
          key={i}
          className="absolute right-1 text-[10px] text-gray-400 tabular-nums -translate-y-1/2"
          style={{ top: `${i * PX_PER_HOUR}px` }}
        >
          {String(from + i).padStart(2, '0')}:00
        </div>
      ))}
    </div>
  )
}

function Column({ label, sublabel, placed, from, to, selectedId, highlighted, onOpen }: {
  label: string
  sublabel?: string
  placed: Placed[]
  from: number
  to: number
  selectedId: number | null
  highlighted: number | null
  onOpen: (s: Shift) => void
}) {
  return (
    <div className="flex-1 min-w-32 border-l border-gray-100">
      <div className="h-10 px-2 py-1 border-b border-gray-200 sticky top-0 bg-white z-10 flex flex-col justify-center">
        <p className="text-xs font-medium text-gray-900 truncate leading-tight">{label}</p>
        {sublabel && <p className="text-[10px] text-gray-400 leading-tight">{sublabel}</p>}
      </div>
      <div className="relative" style={{ height: `${(to - from) * PX_PER_HOUR}px` }}>
        {Array.from({ length: to - from }, (_, i) => (
          <div key={i} className="absolute inset-x-0 border-t border-gray-100" style={{ top: `${i * PX_PER_HOUR}px` }} />
        ))}
        {placed.map(p => (
          <Block
            key={p.shift.id}
            placed={p}
            offset={from}
            selected={p.shift.id === selectedId}
            dimmed={highlighted !== null && !p.shift.assignments.some(a => a.application_id === highlighted)}
            onClick={() => onOpen(p.shift)}
          />
        ))}
      </div>
    </div>
  )
}

export default function ScheduleCalendar({ view, day, days, shifts, teams, selectedId, highlighted, onOpen }: {
  view: 'day' | 'week'
  day: string
  days: string[]
  shifts: Shift[]
  teams: FestivalTeam[]
  selectedId: number | null
  highlighted: number | null
  onOpen: (s: Shift) => void
}) {
  // ── one day, one column per team ──
  if (view === 'day') {
    const segments = shifts
      .map(s => ({ shift: s, seg: daySegment(s, day) }))
      .filter((x): x is { shift: Shift; seg: NonNullable<ReturnType<typeof daySegment>> } => x.seg !== null)

    const [from, to] = hourRange(segments.map(x => x.seg))
    const usedTeamIds = new Set(segments.map(x => x.shift.team_id ?? NO_TEAM))
    const columns = [
      ...teams.filter(t => usedTeamIds.has(t.id)).map(t => ({ id: t.id, name: t.name })),
      ...(usedTeamIds.has(NO_TEAM) ? [{ id: NO_TEAM, name: 'Cross-team' }] : []),
    ]

    if (columns.length === 0) {
      return <p className="text-sm text-gray-400 bg-white border border-gray-200 rounded-xl p-6 text-center">No shift on this day.</p>
    }

    return (
      <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
        <div className="flex min-w-max">
          <div className="w-12 shrink-0">
            <div className="h-10 border-b border-gray-200" />
            <HourGutter from={from} to={to} />
          </div>
          {columns.map(col => {
            const items = segments
              .filter(x => (x.shift.team_id ?? NO_TEAM) === col.id)
              .map(x => ({ shift: x.shift, ...x.seg }))
            const slots = items.reduce((n, i) => n + i.shift.capacity, 0)
            const filled = items.reduce((n, i) => n + i.shift.assignments.length, 0)
            return (
              <Column
                key={col.id}
                label={col.name}
                sublabel={`${filled}/${slots} slots`}
                placed={layout(items)}
                from={from}
                to={to}
                selectedId={selectedId}
                highlighted={highlighted}
                onOpen={onOpen}
              />
            )
          })}
        </div>
      </div>
    )
  }

  // ── several days, one column per day ──
  const perDay = days.map(d => ({
    day: d,
    items: shifts
      .map(s => ({ shift: s, seg: daySegment(s, d) }))
      .filter((x): x is { shift: Shift; seg: NonNullable<ReturnType<typeof daySegment>> } => x.seg !== null)
      .map(x => ({ shift: x.shift, ...x.seg })),
  }))

  const [from, to] = hourRange(perDay.flatMap(d => d.items))

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
      <div className="flex min-w-max">
        <div className="w-12 shrink-0">
          <div className="h-10 border-b border-gray-200" />
          <HourGutter from={from} to={to} />
        </div>
        {perDay.map(d => (
          <Column
            key={d.day}
            label={formatShortDay(d.day)}
            sublabel={`${d.items.length} shift${d.items.length === 1 ? '' : 's'}`}
            placed={layout(d.items)}
            from={from}
            to={to}
            selectedId={selectedId}
            highlighted={highlighted}
            onOpen={onOpen}
          />
        ))}
      </div>
    </div>
  )
}
