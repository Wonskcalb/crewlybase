import { useEffect } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  footer?: React.ReactNode
  size?: 'sm' | 'lg'
}

const SIZE = { sm: 'lg:max-w-sm', lg: 'lg:max-w-lg' } as const

/**
 * Centred dialog on pointer, full-height bottom sheet on touch — one markup,
 * responsive by CSS only (the same documented exception as PanelShell's
 * sheet/column, D §1). ESC and backdrop both close.
 */
export default function Dialog({ open, onClose, title, children, footer, size = 'sm' }: Props) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-[#000]/50 lg:items-center lg:justify-center">
      <button aria-hidden tabIndex={-1} className="absolute inset-0" onClick={onClose} />
      <div
        role="dialog"
        aria-modal
        aria-label={title}
        className={`relative flex max-h-[90vh] w-full flex-col overflow-y-auto rounded-t-lg bg-surface p-5
          shadow-[var(--shadow-overlay)] lg:rounded-md ${SIZE[size]}`}
      >
        <p className="text-display-sm font-display font-semibold text-ink">{title}</p>
        <div className="mt-3 flex-grow">{children}</div>
        {footer ? <div className="mt-4 flex gap-2">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
