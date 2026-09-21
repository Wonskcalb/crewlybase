import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IonPage, IonHeader, IonToolbar, IonContent, IonTabBar, IonTabButton, IonIcon } from '@ionic/react'
import { compassOutline, documentTextOutline, calendarOutline, briefcaseOutline } from 'ionicons/icons'
import UserMenu from './UserMenu'

export type AppTab = 'discover' | 'applications' | 'schedule' | 'organizer'

const STORAGE_KEY = 'lastTab'

/** Reads the persisted tab, falling back to Organise for an organizer with no other role (D §4). */
export function useAppTab(isOrganizer: boolean): [AppTab, (t: AppTab) => void] {
  const [tab, setTabState] = useState<AppTab>(() => {
    const stored = localStorage.getItem(STORAGE_KEY) as AppTab | null
    if (stored) return stored
    return isOrganizer ? 'organizer' : 'discover'
  })
  const setTab = (t: AppTab) => {
    setTabState(t)
    localStorage.setItem(STORAGE_KEY, t)
  }
  return [tab, setTab]
}

/**
 * Volunteer surfaces shell (D §4): a top bar with text tabs on pointer, a
 * bottom tab bar on touch. Layout-only responsive split, same CSS-only
 * exception PanelShell already uses — no useViewport needed here.
 */
export default function AppShell({ tab, onTabChange, children }: {
  tab: AppTab
  onTabChange: (t: AppTab) => void
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  const tabs: { id: AppTab; label: string; icon: string }[] = [
    { id: 'discover', label: t('dashboard.tabs.discover'), icon: compassOutline },
    { id: 'applications', label: t('dashboard.tabs.applications'), icon: documentTextOutline },
    { id: 'schedule', label: t('dashboard.tabs.schedule'), icon: calendarOutline },
    { id: 'organizer', label: t('dashboard.tabs.organizer'), icon: briefcaseOutline },
  ]

  return (
    <IonPage>
      <IonHeader className="ion-no-border border-b border-line">
        <IonToolbar className="px-6">
          <div className="flex items-center justify-between">
            <span className="font-display text-display-sm font-bold text-ink">Crewlybase</span>
            <nav className="hidden items-center gap-1 lg:flex">
              {tabs.map(tb => (
                <button
                  key={tb.id}
                  onClick={() => onTabChange(tb.id)}
                  className={`rounded-sm px-3 py-2 text-body-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus ${
                    tab === tb.id ? 'text-action' : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </nav>
            <UserMenu />
          </div>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <main className="mx-auto max-w-2xl px-4 py-8">
          {children}
        </main>
      </IonContent>

      <IonTabBar slot="bottom" className="ion-no-border border-t border-line lg:hidden">
        {tabs.map(tb => (
          <IonTabButton
            key={tb.id}
            tab={tb.id}
            selected={tab === tb.id}
            onClick={() => onTabChange(tb.id)}
            aria-label={tb.label}
            className={tab === tb.id ? 'shadow-[inset_0_var(--size-bar)_0_0_var(--c-action)]' : ''}
          >
            <IonIcon icon={tb.icon} aria-hidden />
          </IonTabButton>
        ))}
      </IonTabBar>
    </IonPage>
  )
}
