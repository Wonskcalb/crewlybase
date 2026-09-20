/** Icon-free by design (D §3 row 15): a statement, a reason, and one or two actions. */
export default function EmptyState({ title, reason, actions, className = '' }: { title: string; reason?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-start gap-3 rounded-md border border-line bg-surface px-6 py-8 ${className}`}>
      <div>
        <p className="text-display-sm font-display font-semibold text-ink">{title}</p>
        {reason ? <p className="mt-1.5 text-body-md text-ink-secondary">{reason}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  )
}
