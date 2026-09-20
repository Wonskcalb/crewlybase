import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import i18n from '../i18n'
import { setLanguage } from '../i18n/setLanguage'
import Button from '../components/ui/Button'
import StatusPill from '../components/ui/StatusPill'
import FillMeter from '../components/ui/FillMeter'
import TimeGutter from '../components/ui/TimeGutter'
import Badge from '../components/ui/Badge'

// ── Language switch ──────────────────────────────────────────────────────────

function LangSwitch() {
  const current = i18n.language.startsWith('fr') ? 'fr' : 'en'
  return (
    <div className="flex shrink-0 overflow-hidden rounded-sm border border-line-strong font-mono text-mono-sm">
      {(['en', 'fr'] as const).map(l => (
        <button
          key={l}
          onClick={() => setLanguage(l)}
          className={`px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus ${
            current === l ? 'bg-contrast text-ink-on-contrast' : 'text-ink-secondary hover:bg-sunken'
          }`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

// ── Proof panel — a live call sheet with a solver preview ───────────────────

function ProofPanel() {
  const { t } = useTranslation()
  const rows = [
    { start: '12:00', end: '18:00', name: 'Scène', teamColor: 'var(--c-team-1)', filled: 3, total: 3 },
    { start: '12:00', end: '18:00', name: 'Bar', teamColor: 'var(--c-team-2)', filled: 2, total: 3 },
    { start: '18:00', end: '00:00', name: 'Sécurité', teamColor: 'var(--c-team-3)', filled: 0, total: 3 },
  ]
  return (
    <div className="hidden overflow-hidden rounded-md border border-line bg-surface lg:block">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="text-body-md font-semibold text-ink">Pixel Festival 2025</span>
          <StatusPill status="REVIEWING" label={t('dashboard.status.REVIEWING', 'REVIEWING')} />
        </div>
        <span className="font-mono text-mono-md text-ink-muted">54/54 {t('landing.proof.seats')}</span>
      </div>

      <div className="border-b border-line bg-sunken px-5 py-2.5 font-mono text-label uppercase tracking-[0.1em] text-ink-secondary">
        {t('landing.proof.day')}
      </div>

      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line-subtle px-5 py-3.5">
          <TimeGutter start={r.start} end={r.end} />
          <span className="h-[30px] w-(--size-bar) shrink-0 rounded-full" style={{ background: r.teamColor }} />
          <span className="flex-grow text-body-md font-medium text-ink">{r.name}</span>
          <FillMeter filled={r.filled} total={r.total} size="md" />
        </div>
      ))}

      <div className="border-b border-line bg-sunken px-5 py-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="font-mono text-label uppercase tracking-[0.1em] text-ink-secondary">{t('landing.proof.autoAssign')}</span>
          <span className="text-body-sm text-ink-muted">{t('landing.proof.nothingWritten')}</span>
        </div>
        <div className="flex flex-wrap items-baseline gap-4">
          <span className="font-mono text-mono-lg font-semibold text-success">54 {t('schedule.auto.filled')}</span>
          <span className="font-mono text-mono-lg font-semibold text-ink-muted">0 {t('schedule.auto.unfilled')}</span>
          <span className="text-body-sm text-ink-secondary">{t('schedule.auto.fairness', { mean: 6.5, p90: 12 })}</span>
        </div>
        <div className="mt-3.5 flex gap-2">
          <Button variant="primary" size="md" disabled>{t('schedule.auto.apply', { count: 54 })}</Button>
          <Button variant="secondary" size="md" disabled>{t('schedule.auto.rePreview')}</Button>
        </div>
      </div>

      <div className="flex items-center gap-2.5 px-5 py-3.5 text-body-sm text-ink-secondary">
        <span className="text-ink-muted">↩</span>
        {t('landing.proof.reversible')}
      </div>
    </div>
  )
}

function ProofCardMobile() {
  const { t } = useTranslation()
  return (
    <div className="overflow-hidden rounded-md border border-line bg-surface lg:hidden">
      <div className="flex items-center justify-between border-b border-line bg-sunken px-3.5 py-2.5">
        <span className="font-mono text-label uppercase tracking-[0.1em] text-ink-secondary">{t('landing.proof.yourShifts')}</span>
        <span className="font-mono text-mono-sm text-ink-muted">8h</span>
      </div>
      <div className="flex items-center gap-3 border-b border-line-subtle px-3.5 py-3">
        <TimeGutter start="16:00" end="00:00" />
        <span className="h-[26px] w-(--size-bar) shrink-0 rounded-full" style={{ background: 'var(--c-team-2)' }} />
        <span className="flex-grow text-body-md font-medium text-ink">{t('landing.proof.barTeam')}</span>
      </div>
      <div className="flex items-center gap-3 px-3.5 py-3">
        <TimeGutter start="12:00" end="18:00" />
        <span className="h-[26px] w-(--size-bar) shrink-0 rounded-full" style={{ background: 'var(--c-team-1)' }} />
        <span className="flex-grow text-body-md font-medium text-ink">{t('landing.proof.stageTeam')}</span>
        <Badge tone="warning">{t('landing.proof.offered')}</Badge>
      </div>
    </div>
  )
}

// ── Numbered steps ───────────────────────────────────────────────────────────

function Step({ n, title, body }: { n: string; title: string; body: string }) {
  return (
    <div className="flex items-start gap-3 lg:flex-col lg:border-t-2 lg:border-ink lg:pt-4">
      <span className="shrink-0 pt-0.5 font-mono text-mono-md text-action lg:pt-0">{n}</span>
      <div>
        <p className="text-body-lg font-semibold text-ink lg:font-display lg:text-display-sm">{title}</p>
        <p className="mt-1 text-body-md leading-relaxed text-ink-secondary lg:mt-2">{body}</p>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Landing() {
  const { t } = useTranslation()

  return (
    <div className="min-h-screen bg-canvas pb-28 lg:pb-0">
      <header className="flex h-14 items-center justify-between border-b border-line px-5 lg:h-[72px] lg:px-16">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-display-sm font-extrabold text-ink" style={{ fontVariationSettings: "'wdth' 86" }}>
            Crewlybase
          </span>
          <span className="hidden font-mono text-mono-sm uppercase tracking-[0.12em] text-ink-muted lg:inline">
            {t('landing.eyebrowShort')}
          </span>
        </div>
        <div className="flex items-center gap-3 lg:gap-6">
          <a href="#how" className="hidden text-body-sm text-ink-secondary hover:text-ink lg:inline">{t('landing.nav.how')}</a>
          <a href="#volunteers" className="hidden text-body-sm text-ink-secondary hover:text-ink lg:inline">{t('landing.nav.volunteers')}</a>
          <LangSwitch />
          <Link to="/login" className="text-body-sm font-medium text-ink hover:text-ink-secondary">{t('common.logIn')}</Link>
          <Link to="/register" className="hidden lg:block">
            <Button variant="primary" size="md">{t('common.signUp')}</Button>
          </Link>
        </div>
      </header>

      <div className="flex flex-col gap-6 px-5 pt-7 lg:flex-row lg:items-start lg:gap-18 lg:px-16 lg:pt-18">
        <div className="lg:w-[620px] lg:shrink-0">
          <p className="mb-3.5 font-mono text-mono-sm uppercase tracking-[0.14em] text-action lg:mb-5 lg:text-mono-md">
            {t('landing.eyebrow')}
          </p>
          <h1 className="font-display text-[42px] font-extrabold leading-[0.98] tracking-[-0.035em] text-ink lg:text-display-xl lg:leading-[0.96]" style={{ fontVariationSettings: "'wdth' 78" }}>
            {t('landing.headlineLine1')}<br />{t('landing.headlineLine2')}
          </h1>
          <p className="mt-4 max-w-[500px] text-body-lg leading-relaxed text-ink-secondary lg:mt-7 lg:text-[19px]">
            {t('landing.sub')}
          </p>

          <div className="mt-6 hidden gap-3 lg:mt-9 lg:flex">
            <Link to="/register"><Button variant="primary" size="lg">{t('landing.ctaOrganizer')}</Button></Link>
            <Link to="/register"><Button variant="secondary" size="lg">{t('landing.ctaVolunteer')}</Button></Link>
          </div>

          <div className="mt-11 hidden gap-10 border-t border-line pt-6 lg:flex">
            <div>
              <p className="font-mono text-display-sm font-semibold text-ink">54</p>
              <p className="mt-0.5 text-body-sm text-ink-muted">{t('landing.proof.stat1')}</p>
            </div>
            <div>
              <p className="font-mono text-display-sm font-semibold text-ink">31</p>
              <p className="mt-0.5 text-body-sm text-ink-muted">{t('landing.proof.stat2')}</p>
            </div>
            <div>
              <p className="font-mono text-display-sm font-semibold text-ink">EN/FR</p>
              <p className="mt-0.5 text-body-sm text-ink-muted">{t('landing.proof.stat3')}</p>
            </div>
          </div>
        </div>

        <div className="lg:flex-grow">
          <ProofPanel />
          <ProofCardMobile />
        </div>
      </div>

      {/* Steps — desktop: 3 organizer-facing. Mobile: 2 volunteer-facing (D §5.1). */}
      <div id="how" className="mt-9 hidden grid-cols-3 gap-12 px-16 py-18 lg:mt-0 lg:grid">
        <Step n="01" title={t('landing.steps.org1Title')} body={t('landing.steps.org1Body')} />
        <Step n="02" title={t('landing.steps.org2Title')} body={t('landing.steps.org2Body')} />
        <Step n="03" title={t('landing.steps.org3Title')} body={t('landing.steps.org3Body')} />
      </div>
      <div className="mt-6 flex flex-col gap-4 px-5 lg:hidden">
        <Step n="01" title={t('landing.steps.vol1Title')} body={t('landing.steps.vol1Body')} />
        <Step n="02" title={t('landing.steps.vol2Title')} body={t('landing.steps.vol2Body')} />
      </div>

      <footer id="volunteers" className="hidden items-center justify-between border-t border-line px-16 py-7 lg:flex">
        <span className="text-body-sm text-ink-muted">{t('landing.tagline')}</span>
        <div className="flex gap-5">
          <a href="#legal" className="text-body-sm text-ink-secondary hover:text-ink">{t('landing.legal')}</a>
          <a href="#contact" className="text-body-sm text-ink-secondary hover:text-ink">{t('landing.contact')}</a>
          <Link to="/join-admin" className="text-body-sm text-ink-secondary hover:text-ink">{t('landing.joinWithCode')}</Link>
        </div>
      </footer>

      {/* Mobile: both CTAs pinned above the fold's end. */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2.5 border-t border-line bg-canvas px-5 pb-6 pt-4 lg:hidden">
        <Link to="/register"><Button variant="primary" size="lg" fullWidth>{t('landing.ctaAccount')}</Button></Link>
        <Link to="/register"><Button variant="secondary" size="lg" fullWidth>{t('landing.ctaOrganizeMobile')}</Button></Link>
      </div>
    </div>
  )
}
