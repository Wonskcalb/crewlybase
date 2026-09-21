import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IonModal } from '@ionic/react'

/** True below Tailwind's `lg` breakpoint (1024px) — matches every `lg:` class here. */
function useIsMobile() {
  const [mobile, setMobile] = useState(() => !window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = () => setMobile(!mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return mobile
}

/** Native swipe-to-dismiss sheet on touch, sticky column from lg up. */
export default function PanelShell({ children, open, onClose }: {
  children: React.ReactNode
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const isMobile = useIsMobile()

  if (isMobile) {
    return (
      <IonModal
        isOpen={open}
        onDidDismiss={onClose}
        breakpoints={[0, 0.5, 0.75, 1]}
        initialBreakpoint={0.75}
        className="[--border-radius:var(--radius-lg)]"
      >
        <div className="bg-surface p-5 pb-[env(safe-area-inset-bottom)] min-h-full">
          <button
            onClick={onClose}
            aria-label={t('common.close')}
            className="absolute right-4 top-3 rounded-sm text-lg leading-none text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus"
          >
            ✕
          </button>
          {children}
        </div>
      </IonModal>
    )
  }

  return (
    <aside className="static w-(--size-panel) shrink-0 max-h-[calc(100vh-9rem)] overflow-y-auto rounded-md border border-line bg-surface p-5 shadow-none sticky top-0">
      {children}
    </aside>
  )
}
