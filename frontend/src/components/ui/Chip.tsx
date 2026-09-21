type Props = {
  selected?: boolean
  onClick?: () => void
  children: React.ReactNode
  className?: string
  size?: 'md' | 'sm'
}

const SIZE = {
  md: 'min-h-(--size-touch) px-[13px] text-body-sm',
  sm: 'min-h-8 px-2.5 text-xs',
} as const

/** Filter chip (toggle, `onClick` set) or static tag (no `onClick`) — same shape, D §3 row 6. */
export default function Chip({ selected, onClick, children, className = '', size = 'md' }: Props) {
  const tone = selected ? 'bg-contrast text-ink-on-contrast' : 'bg-transparent text-ink border border-line-strong'
  const base = `inline-flex shrink-0 items-center rounded-full whitespace-nowrap ${SIZE[size]} ${tone} ${className}`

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
