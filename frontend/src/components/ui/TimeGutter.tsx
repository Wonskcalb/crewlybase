/** The mono time gutter — inline on pointer, stacked start-over-end on touch (B §2 signature element). */
export default function TimeGutter({ start, end, stacked, className = '' }: { start: string; end: string; stacked?: boolean; className?: string }) {
  if (stacked) {
    return (
      <span className={`inline-flex flex-col font-mono ${className}`}>
        <span className="text-body-sm font-medium text-ink">{start}</span>
        <span className="text-mono-sm text-ink-muted">{end}</span>
      </span>
    )
  }
  return (
    <span className={`inline-block w-(--size-gutter-time) font-mono text-mono-md text-ink-secondary ${className}`}>
      {start}–{end}
    </span>
  )
}
