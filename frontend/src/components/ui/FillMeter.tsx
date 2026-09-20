const LABEL_TONE = (filled: number, total: number) => {
  if (total === 0 || filled === 0) return 'text-danger'
  if (filled >= total) return 'text-success'
  return 'text-warning'
}

const SEG_WIDTH = { sm: 'w-3.5', md: 'w-[18px]', lg: 'w-6' } as const

/** The fill meter — one segment per seat, always beside the filled/total figure (B §2). */
export default function FillMeter({ filled, total, size = 'md', className = '' }: { filled: number; total: number; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const segments = Array.from({ length: total }, (_, i) => i < filled)
  return (
    <span className={`inline-flex items-center gap-[10px] ${className}`}>
      <span className="flex gap-[3px]">
        {segments.map((on, i) => (
          <span key={i} className={`h-(--size-meter-seg) ${SEG_WIDTH[size]} rounded-xs ${on ? 'bg-filled' : 'bg-empty'}`} />
        ))}
      </span>
      <span className={`font-mono text-mono-sm font-semibold ${LABEL_TONE(filled, total)}`}>{filled}/{total}</span>
    </span>
  )
}
