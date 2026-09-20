import { useTranslation } from 'react-i18next'
import type { FestivalTeam, Shift } from '../../lib/api'
import type { Placed } from './utils'
import {
  FILL_BLOCK,
  daySegment,
  fillLevel,
  layout,
  formatShortDay,
  formatTime,
  shiftLabel,
} from './utils'

const PX_PER_HOUR = 56
const NO_TEAM = -1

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
        selected ? 'ring-[length:var(--size-bar)] ring-action ring-offset-1 z-10' : ''
      } ${dimmed ? 'opacity-30' : ''}`}
    >
      <span className={`block font-medium text-ink truncate ${short ? 'text-[10px]' : 'text-xs'}`}>
        {shiftLabel(shift)}
      </span>
      {!short && (
        <span className="block text-[10px] text-ink-secondary truncate">
          {formatTime(shift.start)}–{formatTime(shift.end)}{clipped && ' (+1)'}
        </span>
      )}
      <span className="block text-[10px] font-semibold text-ink tabular-nums">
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
          className="absolute right-1 text-[10px] text-ink-muted tabular-nums -translate-y-1/2"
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
    <div className="flex-1 min-w-32 border-l border-line-subtle">
      <div className="h-10 px-2 py-1 border-b border-line sticky top-0 bg-surface z-10 flex flex-col justify-center">
        <p className="text-xs font-medium text-ink truncate leading-tight">{label}</p>
        {sublabel && <p className="text-[10px] text-ink-muted leading-tight">{sublabel}</p>}
      </div>
      <div className="relative" style={{ height: `${(to - from) * PX_PER_HOUR}px` }}>
        {Array.from({ length: to - from }, (_, i) => (
          <div key={i} className="absolute inset-x-0 border-t border-line-subtle" style={{ top: `${i * PX_PER_HOUR}px` }} />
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
  const { t } = useTranslation()
  // ── one day, one column per team ──
  if (view === 'day') {
    const segments = shifts
      .map(s => ({ shift: s, seg: daySegment(s, day) }))
      .filter((x): x is { shift: Shift; seg: NonNullable<ReturnType<typeof daySegment>> } => x.seg !== null)

    const [from, to] = hourRange(segments.map(x => x.seg))
    const usedTeamIds = new Set(segments.map(x => x.shift.team_id ?? NO_TEAM))
    const columns = [
      ...teams.filter(t => usedTeamIds.has(t.id)).map(t => ({ id: t.id, name: t.name })),
      ...(usedTeamIds.has(NO_TEAM) ? [{ id: NO_TEAM, name: t('schedule.crossTeam') }] : []),
    ]

    if (columns.length === 0) {
      return <p className="text-sm text-ink-muted bg-surface border border-line rounded-sm p-6 text-center">{t('schedule.noShiftDay')}</p>
    }

    return (
      <div className="bg-surface border border-line rounded-sm overflow-x-auto">
        <div className="flex min-w-max">
          <div className="w-12 shrink-0">
            <div className="h-10 border-b border-line" />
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
                sublabel={t('schedule.slots', { filled, slots })}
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
    <div className="bg-surface border border-line rounded-sm overflow-x-auto">
      <div className="flex min-w-max">
        <div className="w-12 shrink-0">
          <div className="h-10 border-b border-line" />
          <HourGutter from={from} to={to} />
        </div>
        {perDay.map(d => (
          <Column
            key={d.day}
            label={formatShortDay(d.day)}
            sublabel={t('schedule.shiftCount', { count: d.items.length })}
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
