import TimeGutter from './TimeGutter'
import FillMeter from './FillMeter'
import { teamColor } from '../../lib/teamColor'

type Props = {
  start: string
  end: string
  teamName: string
  teamIndex: number
  filled: number
  total: number
  density: 'dense' | 'touch'
  selected?: boolean
  subtitle?: string
  onClick?: () => void
}

/** Same data, two densities — the time gutter never disappears (D §3 row 9). */
export default function ShiftRow({ start, end, teamName, teamIndex, filled, total, density, selected, subtitle, onClick }: Props) {
  const color = teamColor(teamIndex)
  const Tag = onClick ? 'button' : 'div'

  if (density === 'touch') {
    return (
      <Tag
        onClick={onClick}
        className={`flex h-(--size-row-touch) w-full items-center gap-3 rounded-md border border-line bg-surface px-[13px] text-left
          focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus
          ${selected ? 'ring-(length:--size-bar) ring-action ring-inset' : ''}
          ${total > filled ? 'border-l-(length:--size-bar)' : 'border-l border-l-line'}`}
        style={{ borderLeftColor: total > filled ? color : undefined }}
      >
        <TimeGutter start={start} end={end} stacked />
        <span className="min-w-0 flex-grow">
          <span className="block truncate text-body-lg font-semibold text-ink">{teamName}</span>
          {subtitle ? <span className="block truncate text-body-sm text-ink-muted">{subtitle}</span> : null}
        </span>
        <FillMeter filled={filled} total={total} size="md" />
      </Tag>
    )
  }

  return (
    <Tag
      onClick={onClick}
      className={`flex h-(--size-row-dense) w-full items-center gap-3 rounded-sm px-3 text-left
        focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus
        ${selected ? 'ring-(length:--size-bar) ring-action ring-inset' : 'hover:bg-sunken'}`}
    >
      <TimeGutter start={start} end={end} />
      <span className="h-6 w-(--size-bar) shrink-0 rounded-full" style={{ background: color }} />
      <span className="min-w-0 flex-grow truncate text-body-md font-medium text-ink">{teamName}</span>
      <FillMeter filled={filled} total={total} size="sm" />
    </Tag>
  )
}
