import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import UserMenu from './UserMenu'
import Dialog from './ui/Dialog'

export type ConsoleNavItem = {
  id: string
  label: string
  badge?: React.ReactNode
  future?: boolean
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
    <div className="flex h-screen flex-col bg-canvas">
      {/* ── Header ── */}
      <header className="flex h-(--size-header) shrink-0 items-center justify-between gap-4 border-b border-line bg-surface px-6">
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
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* ── Rail (pointer) ── */}
        <aside className="hidden w-(--size-rail) shrink-0 flex-col border-r border-line bg-surface py-4 lg:flex">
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
                {item.badge}
              </button>
            ))}
          </nav>
        </aside>

        <main className="flex-1 overflow-y-auto p-8 pb-24 lg:pb-8">{children}</main>
      </div>

      {/* ── Tab bar (touch) ── */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex h-(--size-tabbar) border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {primary.map(item => (
          <button
            key={item.id}
            onClick={() => selectSection(item.id)}
            className={`flex flex-1 flex-col items-center justify-center gap-1 text-mono-sm focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus focus-visible:ring-inset ${
              section === item.id ? 'font-semibold text-ink shadow-[inset_0_var(--size-bar)_0_0_var(--c-action)]' : 'text-ink-muted'
            }`}
          >
            {item.label}
          </button>
        ))}
        <button
          onClick={() => setMoreOpen(true)}
          className={`flex flex-1 flex-col items-center justify-center gap-1 text-mono-sm focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus focus-visible:ring-inset ${
            overflowItems.some(i => i.id === section) ? 'font-semibold text-ink shadow-[inset_0_var(--size-bar)_0_0_var(--c-action)]' : 'text-ink-muted'
          }`}
        >
          {t('festival.nav.more')}
        </button>
      </nav>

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
              {item.badge}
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
    </div>
  )
}
