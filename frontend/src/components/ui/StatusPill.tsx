export type Status = 'DRAFT' | 'OPEN' | 'REVIEWING' | 'CLOSED' | 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'BANNED' | 'OFFERED' | 'WITHDRAWN'

const TONE: Record<Status, string> = {
  DRAFT: 'bg-neutral-bg text-neutral',
  OPEN: 'bg-success-bg text-success',
  REVIEWING: 'bg-warning-bg text-warning',
  CLOSED: 'bg-neutral-bg text-neutral',
  PENDING: 'bg-warning-bg text-warning',
  ACCEPTED: 'bg-success-bg text-success',
  REJECTED: 'bg-danger-bg text-danger',
  BANNED: 'bg-danger-bg text-danger',
  OFFERED: 'bg-info-bg text-info',
  WITHDRAWN: 'bg-neutral-bg text-neutral',
}

/** Status = pill + uppercase label + colour — never colour alone (B §4). `label` lets the caller pass a translated string; the raw status still drives the tone. */
export default function StatusPill({ status, label, className = '' }: { status: Status; label?: string; className?: string }) {
  return (
    <span className={`inline-block rounded-xs px-[9px] py-[5px] font-mono text-mono-sm uppercase tracking-[0.08em] ${TONE[status]} ${className}`}>
      {label ?? status}
    </span>
  )
}
