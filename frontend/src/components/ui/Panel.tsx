import PanelShell from '../PanelShell'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  footer?: React.ReactNode
}

/** Detail view for the current selection — shift, applicant, volunteer, auto-assign (D §3 row 11). */
export default function Panel({ open, onClose, title, children, footer }: Props) {
  return (
    <PanelShell open={open} onClose={onClose}>
      <p className="text-display-sm font-display font-semibold text-ink">{title}</p>
      <div className="mt-3">{children}</div>
      {footer ? <div className="sticky bottom-0 -mx-5 mt-4 flex gap-2 border-t border-line bg-surface px-5 pt-3">{footer}</div> : null}
    </PanelShell>
  )
}
