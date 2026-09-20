import { useTranslation } from 'react-i18next'

/** Bottom sheet on small screens, sticky column from lg up — CSS only, one markup. */
export default function PanelShell({ children, open, onClose }: {
  children: React.ReactNode
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <aside
      className={`fixed inset-x-0 bottom-0 z-40 max-h-[75vh] overflow-y-auto rounded-t-lg border-t border-line bg-surface p-5 shadow-[var(--shadow-overlay)] lg:static lg:z-auto lg:w-(--size-panel) lg:shrink-0 lg:max-h-[calc(100vh-9rem)] lg:rounded-md lg:border lg:shadow-none lg:sticky lg:top-0 ${
        open ? '' : 'hidden lg:block'
      }`}
    >
      <span aria-hidden className="mx-auto mb-3 block h-(--size-grabber-h) w-(--size-grabber-w) rounded-full bg-line-strong lg:hidden" />
      <button
        onClick={onClose}
        aria-label={t('common.close')}
        className="absolute right-4 top-3 rounded-sm text-lg leading-none text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus lg:hidden"
      >
        ✕
      </button>
      {children}
    </aside>
  )
}
