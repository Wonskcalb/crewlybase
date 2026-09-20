type Props = {
  name: string
  subtitle?: string
  initials: string
  density: 'dense' | 'touch'
  selected?: boolean
  banned?: boolean
  trailing?: React.ReactNode
  onClick?: () => void
}

/** One row serves Applications, Volunteers, Bans, assignment slots and the unassigned list (D §3 row 10). */
export default function PersonRow({ name, subtitle, initials, density, selected, banned, trailing, onClick }: Props) {
  const Tag = onClick ? 'button' : 'div'
  const height = density === 'touch' ? 'h-(--size-row-touch)' : 'h-(--size-row-dense)'

  return (
    <Tag
      onClick={onClick}
      className={`flex ${height} w-full items-center gap-[10px] rounded-md border px-[10px] text-left
        focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus
        ${banned ? 'border-danger/40 bg-danger-bg' : 'border-line'}
        ${selected ? 'ring-(length:--size-bar) ring-action ring-inset' : ''}`}
    >
      <span className="flex size-[30px] shrink-0 items-center justify-center rounded-sm bg-sunken font-mono text-mono-sm text-ink-secondary">
        {initials}
      </span>
      <span className="min-w-0 flex-grow">
        <span className="block truncate text-body-md font-semibold text-ink">{name}</span>
        {subtitle ? <span className="block truncate text-body-sm text-ink-muted">{subtitle}</span> : null}
      </span>
      {trailing}
    </Tag>
  )
}
