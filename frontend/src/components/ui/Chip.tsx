type Props = {
  selected?: boolean
  onClick?: () => void
  children: React.ReactNode
  className?: string
}

/** Filter chip (toggle, `onClick` set) or static tag (no `onClick`) — same shape, D §3 row 6. */
export default function Chip({ selected, onClick, children, className = '' }: Props) {
  const tone = selected ? 'bg-contrast text-ink-on-contrast' : 'bg-transparent text-ink border border-line-strong'
  const base = `inline-flex min-h-(--size-touch) items-center rounded-full px-[13px] text-body-sm ${tone} ${className}`

  if (!onClick) return <span className={base}>{children}</span>

  return (
    <button
      type="button"
      aria-pressed={!!selected}
      onClick={onClick}
      className={`${base} focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus`}
    >
      {children}
    </button>
  )
}
