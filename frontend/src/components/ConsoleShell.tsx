import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IonPage, IonHeader, IonToolbar, IonContent, IonTabBar, IonTabButton, IonIcon, IonBadge } from '@ionic/react'
import { ellipsisHorizontal } from 'ionicons/icons'
import UserMenu from './UserMenu'
import Dialog from './ui/Dialog'

export type ConsoleNavItem = {
  id: string
  label: string
  /** An ionicons import — only the touch tab bar uses it, the rail stays textual. */
  icon?: string
  /** Counter shown in the rail, the More sheet, and on the tab icon. */
  badge?: { count: number; tone?: 'neutral' | 'danger' }
  future?: boolean
}

const BADGE_TONE = {
  neutral: 'bg-neutral-bg text-neutral',
  danger: 'bg-danger-bg text-danger',
} as const

/** IonBadge's own `--background`/`--color` are set by Ionic's unlayered component
 *  CSS, which beats Tailwind's `@layer utilities` — so these have to be inline. */
const BADGE_VARS = {
  neutral: { '--background': 'var(--c-neutral-bg)', '--color': 'var(--c-neutral)' },
  danger: { '--background': 'var(--c-danger-bg)', '--color': 'var(--c-danger)' },
} as const

function tone(item: ConsoleNavItem) {
  return item.badge?.tone ?? 'neutral'
}

/** Rail / sheet counter — the tab bar uses IonBadge instead, which Ionic pins to the icon. */
function Badge({ item }: { item: ConsoleNavItem }) {
  if (!item.badge) return null
  return (
    <span className={`rounded-full px-1.5 py-0.5 text-mono-sm ${BADGE_TONE[tone(item)]}`}>{item.badge.count}</span>
  )
}

type Props = {
  backHref: string
  backLabel: string
  switcher: React.ReactNode
  sectionLabel: string
  navItems: ConsoleNavItem[]
  /** ids shown in the touch tab bar, in rail order — the rest live under More. */
  primaryTouchIds: string[]
  section: string
  onSectionChange: (id: string) => void
  /** Pointer-only toolbar (Undo/Redo) — touch gets the same control inside More instead. */
  undoRedo?: React.ReactNode
  children: React.ReactNode
}

/**
 * Console layout shell (D §3/§4): 56px header + 232px rail + main on pointer;
 * header + bottom tab bar + a full-screen "More" sheet on touch. Extracted
 * out of FestivalAdmin so every console section renders through one shell.
 */
export default function ConsoleShell({
  backHref, backLabel, switcher, sectionLabel, navItems, primaryTouchIds, section, onSectionChange, undoRedo, children,
}: Props) {
  const { t } = useTranslation()
  const [moreOpen, setMoreOpen] = useState(false)

  const primary = primaryTouchIds
    .map(id => navItems.find(n => n.id === id))
    .filter((n): n is ConsoleNavItem => !!n)
  const overflowItems = navItems.filter(n => !primaryTouchIds.includes(n.id))

  function selectSection(id: string) {
    onSectionChange(id)
    setMoreOpen(false)
  }

  return (
    <IonPage>
      {/* ── Header ── */}
      <IonHeader className="ion-no-border border-b border-line">
        {/* IonToolbar's shadow-DOM grid stacks unslotted children instead of
            rowing them — a single wrapper div sidesteps that entirely. */}
        <IonToolbar className="px-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2 text-body-sm">
              <Link to={backHref} className="hidden shrink-0 rounded-sm text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus lg:inline">
                {backLabel}
              </Link>
              <span className="hidden text-ink-muted lg:inline">/</span>
              <Link to={backHref} className="shrink-0 rounded-sm text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus lg:hidden" aria-label={backLabel}>
                ←
              </Link>
              <span className="hidden min-w-0 lg:inline">{switcher}</span>
              <span className="hidden text-ink-muted lg:inline">/</span>
              <h1 className="shrink-0 truncate font-semibold text-ink">{sectionLabel}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {undoRedo ? <span className="hidden lg:flex">{undoRedo}</span> : null}
              <UserMenu />
            </div>
          </div>
        </IonToolbar>
      </IonHeader>

      {/* IonContent must stay a direct child of IonPage — Ionic detects the
          header's height off that adjacency to offset scroll content. The
          desktop rail lives inside it instead (sticky), rather than as an
          outer flex sibling, so that adjacency doesn't break. */}
      <IonContent>
        <div className="flex min-h-full">
          <aside className="hidden w-(--size-rail) shrink-0 flex-col self-start sticky top-0 border-r border-line bg-surface py-4 lg:flex">
            <nav className="flex flex-col gap-0.5 px-2">
              {navItems.map(item => (
                <button
                  key={item.id}
                  onClick={() => !item.future && onSectionChange(item.id)}
                  disabled={item.future}
                  className={`flex items-center justify-between rounded-sm px-3 py-2 text-left text-body-sm transition-colors focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus ${
                    item.future
                      ? 'cursor-not-allowed text-ink-muted'
                      : section === item.id
                      ? 'bg-canvas font-medium text-ink shadow-[inset_var(--size-bar)_0_0_0_var(--c-action)]'
                      : 'text-ink-secondary hover:bg-canvas'
                  }`}
                >
                  <span>{item.label}</span>
                  <Badge item={item} />
                </button>
              ))}
            </nav>
          </aside>

          <main className="min-w-0 flex-1 p-8">{children}</main>
        </div>
      </IonContent>

      {/* ── Tab bar (touch) ── */}
      <IonTabBar slot="bottom" className="ion-no-border border-t border-line lg:hidden">
        {primary.map(item => (
          <IonTabButton
            key={item.id}
            tab={item.id}
            selected={section === item.id}
            onClick={() => selectSection(item.id)}
            aria-label={item.label}
            className={section === item.id ? 'shadow-[inset_0_var(--size-bar)_0_0_var(--c-action)]' : ''}
          >
            <IonIcon icon={item.icon} aria-hidden />
            {item.badge ? (
              <IonBadge style={BADGE_VARS[tone(item)] as React.CSSProperties}>{item.badge.count}</IonBadge>
            ) : null}
          </IonTabButton>
        ))}
        <IonTabButton
          tab="more"
          selected={overflowItems.some(i => i.id === section)}
          onClick={() => setMoreOpen(true)}
          aria-label={t('festival.nav.more')}
          className={overflowItems.some(i => i.id === section) ? 'shadow-[inset_0_var(--size-bar)_0_0_var(--c-action)]' : ''}
        >
          <IonIcon icon={ellipsisHorizontal} aria-hidden />
        </IonTabButton>
      </IonTabBar>

      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title={t('festival.nav.more')} size="lg">
        <div className="flex flex-col gap-1">
          {overflowItems.map(item => (
            <button
              key={item.id}
              onClick={() => !item.future && selectSection(item.id)}
              disabled={item.future}
              className={`flex h-(--size-row-touch) items-center justify-between rounded-sm px-3 text-left text-body-lg transition-colors focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus ${
                item.future ? 'text-ink-muted' : section === item.id ? 'bg-sunken font-medium text-ink' : 'text-ink hover:bg-sunken'
              }`}
            >
              <span>{item.label}</span>
              <Badge item={item} />
            </button>
          ))}
        </div>
        {undoRedo ? (
          <div className="mt-4 border-t border-line pt-4">
            <p className="mb-2 font-mono text-label uppercase tracking-[0.12em] text-ink-muted">{t('festival.undo.history')}</p>
            {undoRedo}
          </div>
        ) : null}
      </Dialog>
    </IonPage>
  )
}
