import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'

import i18n from '../i18n'
import { api, getUser } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'
import AppShell, { useAppTab } from '../components/AppShell'
import MySchedule from './MySchedule'
import { useToast } from '../components/ui/Toast'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import SkeletonRows from '../components/ui/SkeletonRows'
import type { ApplicationTeamChoice, Festival, FestivalTeam, FormAnswer, FormQuestion, Series, SeriesEdition } from '../lib/api'

// ── Types ─────────────────────────────────────────────────────────────────────

type OpenFestival = {
  id: number; name: string; description: string
  start_date: string; end_date: string; location: string
}

type MyApplication = {
  id: number; applied_at: string; status: string
  festival: OpenFestival & { status: string }
  team_choices: ApplicationTeamChoice[]
  teammate_preference: string
  answers: FormAnswer[]
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (d: string) =>
  new Date(d).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })

// Backend status/enum codes → translation keys under dashboard.*
const statusLabel = (code: string) => i18n.t(`dashboard.status.${code}`, code)

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-neutral-bg text-neutral',
  OPEN: 'bg-success-bg text-success',
  CLOSED: 'bg-danger-bg text-danger',
}

const NEXT_STATUS: Record<string, string> = { DRAFT: 'OPEN', OPEN: 'REVIEWING', REVIEWING: 'CLOSED' }
const nextLabel = (status: string) => i18n.t(`dashboard.next.${status}`)
const transitionConfirm = (status: string) => i18n.t(`dashboard.transitionConfirm.${status}`)

// ── Shared card shell ─────────────────────────────────────────────────────────

function Card({ children }: { children: React.ReactNode }) {
  return <div className="border border-line rounded-md p-5 flex flex-col gap-3">{children}</div>
}

// ── Create modal ──────────────────────────────────────────────────────────────

function Field({ label, name, type = 'text', required, className = '', defaultValue }: {
  label: string; name: string; type?: string; required?: boolean; className?: string; defaultValue?: string
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-ink mb-1">{label}</label>
      <input
        name={name} type={type} required={required} defaultValue={defaultValue}
        className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
      />
    </div>
  )
}

function CreateFestivalModal({ onClose, onCreated }: {
  onClose: () => void; onCreated: (f: Festival) => void
}) {
  const { t } = useTranslation()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const backdropRef = useRef<HTMLDivElement>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const form = new FormData(e.currentTarget)
    try {
      const festival = await api.createFestival({
        name: form.get('name') as string,
        description: form.get('description') as string,
        location: form.get('location') as string,
        start_date: form.get('start_date') as string,
        end_date: form.get('end_date') as string,
      })
      onCreated(festival)
    } catch (err: any) {
      setError(err.detail ?? t('dashboard.createFestival.err'))
      setLoading(false)
    }
  }

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4"
      onClick={e => { if (e.target === backdropRef.current) onClose() }}
    >
      <div className="bg-surface rounded-md shadow-xl w-full max-w-md p-6 space-y-5">
        <h2 className="text-xl font-bold text-ink">{t('dashboard.createFestival.title')}</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={t('dashboard.fields.name')} name="name" required />
          <Field label={t('dashboard.fields.location')} name="location" required />
          <div className="flex gap-3">
            <Field label={t('dashboard.fields.startDate')} name="start_date" type="date" required className="flex-1" />
            <Field label={t('dashboard.fields.endDate')} name="end_date" type="date" required className="flex-1" />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink mb-1">{t('dashboard.fields.description')}</label>
            <textarea
              name="description" required rows={3}
              className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus resize-none"
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 rounded-sm border border-line-strong text-ink py-3 text-sm font-medium hover:bg-sunken transition-colors">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={loading}
              className="flex-1 rounded-sm bg-action text-action-on py-3 text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-50">
              {loading ? t('dashboard.creating') : t('dashboard.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Apply modal ───────────────────────────────────────────────────────────────

function QuestionField({ question, value, onChange }: {
  question: FormQuestion
  value: string
  onChange: (v: string) => void
}) {
  if (question.type === 'yes_no') {
    // Value stays the canonical "Yes"/"No" the backend expects; only the label is localized.
    return (
      <div className="flex gap-3">
        {['Yes', 'No'].map(opt => (
          <button key={opt} type="button" onClick={() => onChange(opt)}
            className={`flex-1 px-4 py-2.5 rounded-sm border text-sm font-medium transition-colors ${
              value === opt ? 'border-action bg-action/10 text-ink' : 'border-line text-ink-secondary hover:border-line-strong'
            }`}
          >
            {i18n.t(opt === 'Yes' ? 'common.yes' : 'common.no')}
          </button>
        ))}
      </div>
    )
  }
  if (question.type === 'select') {
    return (
      <div className="flex flex-col gap-2">
        {question.choices.map(choice => (
          <button key={choice} type="button" onClick={() => onChange(choice)}
            className={`px-4 py-2.5 rounded-sm border text-sm text-left font-medium transition-colors ${
              value === choice ? 'border-action bg-action/10 text-ink' : 'border-line text-ink-secondary hover:border-line-strong'
            }`}
          >
            {choice}
          </button>
        ))}
      </div>
    )
  }
  if (question.type === 'multi_select') {
    // ponytail: answer is a ", "-joined string so every display path stays unchanged.
    // A choice containing ", " would break round-tripping — switch to JSONField if that happens.
    const selected = value ? value.split(', ') : []
    return (
      <div className="flex flex-col gap-2">
        {question.choices.map(choice => {
          const on = selected.includes(choice)
          return (
            <button key={choice} type="button"
              onClick={() => onChange(
                (on ? selected.filter(c => c !== choice)
                    : question.choices.filter(c => c === choice || selected.includes(c))
                ).join(', ')
              )}
              className={`px-4 py-2.5 rounded-sm border text-sm text-left font-medium transition-colors ${
                on ? 'border-action bg-action/10 text-ink' : 'border-line text-ink-secondary hover:border-line-strong'
              }`}
            >
              {choice}
            </button>
          )
        })}
      </div>
    )
  }
  if (question.type === 'long_text') {
    return (
      <textarea
        value={value}
        onChange={e => onChange(e.target.value)}
        rows={3}
        className="w-full border border-line rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus resize-none"
      />
    )
  }
  return (
    <input
      type="text"
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full border border-line rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
    />
  )
}

function ApplyModal({ festivalId, festivalName, onClose, onSubmit }: {
  festivalId: number
  festivalName: string
  onClose: () => void
  onSubmit: (teamIds: number[], teammatePreference: string, answers: Record<number, string>) => Promise<void>
}) {
  const [teams, setTeams] = useState<FestivalTeam[]>([])
  const [questions, setQuestions] = useState<FormQuestion[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [teammate, setTeammate] = useState('')
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const { t } = useTranslation()

  useEffect(() => {
    api.getFestivalForm(festivalId)
      .then(data => { setTeams(data.teams); setQuestions(data.questions) })
      .catch(() => setError(t('dashboard.apply.errLoad')))
      .finally(() => setLoading(false))
  }, [festivalId, t])

  function toggleTeam(id: number) {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (selectedIds.length === 0) { setError(t('dashboard.apply.errNoTeam')); return }
    const missing = questions.filter(q => q.required && !answers[q.id]?.trim())
    if (missing.length > 0) { setError(t('dashboard.apply.errMissing', { list: missing.map(q => q.text).join(', ') })); return }
    setError('')
    setSubmitting(true)
    try {
      await onSubmit(selectedIds, teammate, answers)
    } catch (err: any) {
      setError(err.detail ?? t('dashboard.apply.errApply'))
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-4">
      <div className="bg-surface rounded-md shadow-xl w-full max-w-md max-h-[90dvh] flex flex-col">
        <div className="p-5 border-b border-line-subtle shrink-0">
          <h2 className="font-semibold text-ink">{t('dashboard.apply.title', { name: festivalName })}</h2>
        </div>
        {loading ? (
          <div className="p-5 text-sm text-ink-muted">{t('common.loadingText')}</div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-5 overflow-y-auto">
            <div>
              <p className="text-sm font-medium text-ink mb-2">
                {t('dashboard.apply.whichTeams')}{' '}
                <span className="text-ink-muted font-normal">{t('dashboard.apply.teamsHint')}</span>
              </p>
              <div className="flex flex-col gap-2">
                {teams.map(team => {
                  const idx = selectedIds.indexOf(team.id)
                  const selected = idx !== -1
                  return (
                    <button key={team.id} type="button" onClick={() => toggleTeam(team.id)}
                      className={`flex items-center gap-3 px-4 py-3 rounded-sm border text-left transition-colors ${
                        selected ? 'border-action bg-action/10' : 'border-line hover:border-line-strong'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded flex items-center justify-center text-xs font-bold shrink-0 ${
                        selected ? 'bg-action text-action-on' : 'bg-neutral-bg text-neutral'
                      }`}>
                        {selected ? idx + 1 : ''}
                      </span>
                      <span className={`text-sm font-medium ${selected ? 'text-ink' : 'text-ink'}`}>{team.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div>
              <label className="text-sm font-medium text-ink block mb-1">
                {t('dashboard.apply.teammate')} <span className="text-ink-muted font-normal">{t('common.optional')}</span>
              </label>
              <input type="text" value={teammate} onChange={e => setTeammate(e.target.value)}
                placeholder={t('dashboard.apply.teammatePlaceholder')} maxLength={500}
                className="w-full border border-line rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
              />
              <p className="text-xs text-ink-muted mt-1">{t('dashboard.apply.teammateHint')}</p>
            </div>
            {questions.length > 0 && (
              <div className="space-y-4">
                <p className="text-sm font-semibold text-ink border-t border-line-subtle pt-4">{t('dashboard.apply.questions')}</p>
                {questions.map(q => (
                  <div key={q.id}>
                    <label className="text-sm font-medium text-ink block mb-1.5">
                      {q.text}
                      {q.required && <span className="text-danger ml-1">*</span>}
                    </label>
                    <QuestionField
                      question={q}
                      value={answers[q.id] ?? ''}
                      onChange={v => setAnswers(prev => ({ ...prev, [q.id]: v }))}
                    />
                  </div>
                ))}
              </div>
            )}
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={onClose}
                className="flex-1 px-4 py-2.5 rounded-sm border border-line text-sm font-medium text-ink-secondary hover:bg-sunken transition-colors">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={submitting}
                className="flex-1 px-4 py-2.5 rounded-sm bg-action text-action-on text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-50">
                {submitting ? t('dashboard.apply.applying') : t('dashboard.apply.submit')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

// ── Tab: Discover ─────────────────────────────────────────────────────────────

function DiscoverTab({ onApplied }: { onApplied: (id: number) => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [festivals, setFestivals] = useState<OpenFestival[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  function load() {
    setLoading(true); setError('')
    api.openFestivals().then(setFestivals).catch(() => setError(t('dashboard.discover.errLoad'))).finally(() => setLoading(false))
  }
  useEffect(load, [])

  async function handleApply(id: number, teamIds: number[], teammate: string, answers: Record<number, string>) {
    await api.apply(id, { team_ids: teamIds, teammate_preference: teammate, answers })
    setFestivals(prev => prev.filter(f => f.id !== id))
    toast({ message: t('dashboard.applications.toastApplied'), tone: 'success' })
    onApplied(id)
  }

  if (loading) return <SkeletonRows count={2} />
  if (error) return <EmptyState title={error} actions={<Button variant="secondary" onClick={load}>{t('common.retry')}</Button>} />
  if (festivals.length === 0) return <p className="text-ink-muted text-sm">{t('dashboard.discover.empty')}</p>

  return (
    <div className="flex flex-col gap-4">
      {festivals.map(f => (
        <DiscoverCard key={f.id} festival={f} onApply={(teamIds, teammate, answers) => handleApply(f.id, teamIds, teammate, answers)} />
      ))}
    </div>
  )
}

function DiscoverCard({ festival, onApply }: {
  festival: OpenFestival
  onApply: (teamIds: number[], teammate: string, answers: Record<number, string>) => Promise<void>
}) {
  const { t } = useTranslation()
  const [showModal, setShowModal] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(teamIds: number[], teammate: string, answers: Record<number, string>) {
    setError('')
    await onApply(teamIds, teammate, answers)
    setShowModal(false)
  }

  return (
    <>
      <Card>
        <div>
          <h3 className="font-semibold text-ink">{festival.name}</h3>
          <p className="text-sm text-ink-secondary mt-0.5">{festival.location} · {fmt(festival.start_date)} – {fmt(festival.end_date)}</p>
        </div>
        <p className="text-sm text-ink-secondary">{festival.description}</p>
        <div className="flex items-center gap-3">
          <button onClick={() => { setError(''); setShowModal(true) }}
            className="px-4 py-2 rounded-sm bg-action text-action-on text-sm font-medium hover:bg-action-hover transition-colors">
            {t('dashboard.apply.submit')}
          </button>
          {error && <p className="text-sm text-danger">{error}</p>}
        </div>
      </Card>
      {showModal && (
        <ApplyModal
          festivalId={festival.id}
          festivalName={festival.name}
          onClose={() => setShowModal(false)}
          onSubmit={handleSubmit}
        />
      )}
    </>
  )
}

// ── Tab: My applications ──────────────────────────────────────────────────────

const APP_STATUS_STYLES: Record<string, string> = {
  PENDING:   'bg-warning-bg text-warning',
  ACCEPTED:  'bg-success-bg text-success',
  REJECTED:  'bg-danger-bg text-danger',
  WITHDRAWN: 'bg-neutral-bg text-neutral',
}

type SortKey = 'date_desc' | 'date_asc' | 'name' | 'status'

function sortApplications(apps: MyApplication[], key: SortKey): MyApplication[] {
  return [...apps].sort((a, b) => {
    if (key === 'date_desc') return new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime()
    if (key === 'date_asc')  return new Date(a.applied_at).getTime() - new Date(b.applied_at).getTime()
    if (key === 'name')      return a.festival.name.localeCompare(b.festival.name)
    if (key === 'status')    return a.status.localeCompare(b.status)
    return 0
  })
}

function ApplicationCard({ app, withdrawing, onWithdraw, onReapply }: {
  app: MyApplication
  withdrawing: boolean
  onWithdraw: () => void
  onReapply: () => void
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-ink">{app.festival.name}</h3>
          <p className="text-sm text-ink-secondary mt-0.5">
            {app.festival.location} · {fmt(app.festival.start_date)} – {fmt(app.festival.end_date)}
          </p>
        </div>
        <span className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${APP_STATUS_STYLES[app.status] ?? 'bg-neutral-bg text-neutral'}`}>
          {statusLabel(app.status)}
        </span>
      </div>
      <p className="text-sm text-ink-secondary">{app.festival.description}</p>
      {app.team_choices.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {app.team_choices.sort((a, b) => a.order - b.order).map(tc => (
            <span key={tc.team_id} className="text-xs px-2 py-0.5 rounded-full bg-action/10 text-action font-medium">
              {tc.order + 1}. {tc.team_name}
            </span>
          ))}
        </div>
      )}
      {app.answers.length > 0 && (
        <div>
          <button
            onClick={() => setExpanded(e => !e)}
            className="text-xs text-ink-muted hover:text-ink-secondary font-medium transition-colors flex items-center gap-1"
          >
            {expanded ? '▾' : '▸'} {t('dashboard.applications.answers', { count: app.answers.length })}
          </button>
          {expanded && (
            <dl className="mt-2 space-y-2 border-t border-line-subtle pt-2">
              {app.answers.map(a => (
                <div key={a.question_id}>
                  <dt className="text-xs font-medium text-ink-secondary">{a.question_text}</dt>
                  <dd className="text-sm text-ink mt-0.5">{a.answer || <em className="text-ink-muted">{t('dashboard.applications.noAnswer')}</em>}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
      <div className="flex items-center justify-between">
        <p className="text-xs text-ink-muted">{t('dashboard.applications.appliedOn', { date: fmt(app.applied_at) })}</p>
        <div className="flex gap-2">
          {app.status === 'PENDING' && (
            <button
              onClick={onWithdraw}
              disabled={withdrawing}
              className="text-xs text-ink-muted hover:text-danger font-medium transition-colors disabled:opacity-40"
            >
              {withdrawing ? t('dashboard.applications.withdrawing') : t('dashboard.applications.withdraw')}
            </button>
          )}
          {app.status === 'WITHDRAWN' && app.festival.status === 'OPEN' && (
            <button
              onClick={onReapply}
              className="text-xs text-action hover:text-ink font-medium transition-colors"
            >
              {t('dashboard.applications.reapply')}
            </button>
          )}
        </div>
      </div>
    </Card>
  )
}

function ApplicationsTab({ refreshKey, onReapplied }: { refreshKey: number; onReapplied: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [applications, setApplications] = useState<MyApplication[]>([])
  const [loading, setLoading] = useState(true)
  const [sort, setSort] = useState<SortKey>('date_desc')
  const [withdrawing, setWithdrawing] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<{ id: number; name: string } | null>(null)
  const [reapplyTarget, setReapplyTarget] = useState<{ festivalId: number; appId: number; name: string } | null>(null)
  const [loadError, setLoadError] = useState('')

  function load() {
    setLoading(true); setLoadError('')
    api.myApplications().then(setApplications).catch(() => setLoadError(t('dashboard.applications.errLoad'))).finally(() => setLoading(false))
  }
  useEffect(load, [refreshKey])

  async function handleWithdraw(id: number) {
    setWithdrawing(id)
    try {
      const updated = await api.withdrawApplication(id)
      setApplications(prev => prev.map(a => a.id === id ? { ...a, status: updated.status } : a))
      toast({ message: t('dashboard.applications.toastWithdrawn'), tone: 'neutral' })
    } finally {
      setWithdrawing(null)
      setConfirm(null)
    }
  }

  async function handleReapply(teamIds: number[], teammate: string, answers: Record<number, string>) {
    if (!reapplyTarget) return
    const { festivalId, appId } = reapplyTarget
    await api.apply(festivalId, { team_ids: teamIds, teammate_preference: teammate, answers })
    setApplications(prev => prev.map(a => a.id === appId ? { ...a, status: 'PENDING' } : a))
    toast({ message: t('dashboard.applications.toastApplied'), tone: 'success' })
    setReapplyTarget(null)
    onReapplied()
  }

  if (loading) return <SkeletonRows count={2} />
  if (loadError) return <EmptyState title={loadError} actions={<Button variant="secondary" onClick={load}>{t('common.retry')}</Button>} />
  if (applications.length === 0) return <p className="text-ink-muted text-sm">{t('dashboard.applications.empty')}</p>

  const sorted = sortApplications(applications, sort)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-ink-secondary">{t('dashboard.applications.count', { count: applications.length })}</p>
        <select
          value={sort}
          onChange={e => setSort(e.target.value as SortKey)}
          className="text-xs border border-line rounded-lg px-2 py-1.5 text-ink-secondary focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
        >
          <option value="date_desc">{t('dashboard.applications.sort.newest')}</option>
          <option value="date_asc">{t('dashboard.applications.sort.oldest')}</option>
          <option value="name">{t('dashboard.applications.sort.name')}</option>
          <option value="status">{t('dashboard.applications.sort.status')}</option>
        </select>
      </div>

      <div className="flex flex-col gap-3">
        {sorted.map(a => (
          <ApplicationCard
            key={a.id}
            app={a}
            withdrawing={withdrawing === a.id}
            onWithdraw={() => setConfirm({ id: a.id, name: a.festival.name })}
            onReapply={() => setReapplyTarget({ festivalId: a.festival.id, appId: a.id, name: a.festival.name })}
          />
        ))}
      </div>

      {confirm && (
        <ConfirmModal
          title={t('dashboard.applications.withdrawTitle')}
          message={t('dashboard.applications.withdrawMsg', { name: confirm.name })}
          confirmLabel={t('dashboard.applications.withdraw')}
          onConfirm={() => handleWithdraw(confirm.id)}
          onCancel={() => setConfirm(null)}
        />
      )}
      {reapplyTarget && (
        <ApplyModal
          festivalId={reapplyTarget.festivalId}
          festivalName={reapplyTarget.name}
          onClose={() => setReapplyTarget(null)}
          onSubmit={handleReapply}
        />
      )}
    </div>
  )
}

function CoAdminFestivalCard({ festival }: { festival: Festival }) {
  const { t } = useTranslation()
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-ink">{festival.name}</h3>
          <p className="text-sm text-ink-secondary mt-0.5">{festival.location} · {fmt(festival.start_date)} – {fmt(festival.end_date)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-medium px-2 py-1 rounded-full bg-action/10 text-action">{t('dashboard.organizer.coAdmin')}</span>
          <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${STATUS_STYLES[festival.status] ?? 'bg-neutral-bg text-neutral'}`}>
            {statusLabel(festival.status)}
          </span>
        </div>
      </div>
      <p className="text-sm text-ink-secondary">{festival.description}</p>
      <div className="flex justify-end">
        <Link to={`/festivals/${festival.id}`} className="text-sm text-ink-muted hover:text-ink transition-colors">
          {t('dashboard.organizer.manage')}
        </Link>
      </div>
    </Card>
  )
}

// ── Add edition modal ─────────────────────────────────────────────────────────

function CreateEditionModal({ series, onClose, onCreated }: {
  series: Series; onClose: () => void; onCreated: (edition: SeriesEdition) => void
}) {
  const { t } = useTranslation()
  const latest = series.editions[0]
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const backdropRef = useRef<HTMLDivElement>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const form = new FormData(e.currentTarget)
    try {
      const festival = await api.createEdition(series.id, {
        name: form.get('name') as string,
        description: form.get('description') as string,
        location: form.get('location') as string,
        start_date: form.get('start_date') as string,
        end_date: form.get('end_date') as string,
      })
      onCreated({
        id: festival.id,
        name: festival.name,
        description: festival.description,
        start_date: festival.start_date,
        end_date: festival.end_date,
        location: festival.location,
        status: festival.status,
      })
    } catch (err: any) {
      setError(err.detail ?? t('dashboard.createEdition.err'))
      setLoading(false)
    }
  }

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4"
      onClick={e => { if (e.target === backdropRef.current) onClose() }}
    >
      <div className="bg-surface rounded-md shadow-xl w-full max-w-md p-6 space-y-5">
        <div>
          <h2 className="text-xl font-bold text-ink">{t('dashboard.createEdition.title')}</h2>
          <p className="text-sm text-ink-secondary mt-1"><Trans i18nKey="dashboard.createEdition.subtitle" values={{ series: series.name }} components={{ b: <span className="font-medium" /> }} /></p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={t('dashboard.createEdition.name')} name="name" required defaultValue={latest?.name ?? series.name} />
          <Field label={t('dashboard.fields.location')} name="location" required defaultValue={latest?.location ?? ''} />
          <div className="flex gap-3">
            <Field label={t('dashboard.fields.startDate')} name="start_date" type="date" required className="flex-1" />
            <Field label={t('dashboard.fields.endDate')} name="end_date" type="date" required className="flex-1" />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink mb-1">{t('dashboard.fields.description')}</label>
            <textarea
              name="description" required rows={3}
              defaultValue={latest?.description ?? ''}
              className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus resize-none"
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 rounded-sm border border-line-strong text-ink py-3 text-sm font-medium hover:bg-sunken transition-colors">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={loading}
              className="flex-1 rounded-sm bg-action text-action-on py-3 text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-50">
              {loading ? t('dashboard.creating') : t('dashboard.createEdition.submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Tab: My festivals (organizer) ─────────────────────────────────────────────

function EditionRow({ edition, onTransitioned }: {
  edition: SeriesEdition; onTransitioned: (e: SeriesEdition) => void
}) {
  const { t } = useTranslation()
  const [transitioning, setTransitioning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const next = NEXT_STATUS[edition.status]

  async function doTransition() {
    setConfirming(false)
    setTransitioning(true)
    try {
      const updated = await api.transitionFestival(edition.id, next)
      onTransitioned({ ...edition, status: updated.status })
    } finally {
      setTransitioning(false)
    }
  }

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 py-2.5 border-t border-line-subtle first:border-0">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-ink truncate">{edition.name}</p>
          <p className="text-xs text-ink-muted mt-0.5 truncate">{edition.location} · {fmt(edition.start_date)} – {fmt(edition.end_date)}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap sm:shrink-0">
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_STYLES[edition.status] ?? 'bg-neutral-bg text-neutral'}`}>
            {statusLabel(edition.status)}
          </span>
          {next && (
            <button onClick={() => setConfirming(true)} disabled={transitioning}
              className="text-xs text-action hover:text-ink font-medium transition-colors disabled:opacity-50">
              {transitioning ? '…' : nextLabel(edition.status)}
            </button>
          )}
          <Link to={`/festivals/${edition.id}`}
            className="text-xs text-ink-muted hover:text-ink transition-colors">
            {t('dashboard.organizer.manage')}
          </Link>
        </div>
      </div>
      {confirming && (
        <ConfirmModal
          title={nextLabel(edition.status)}
          message={transitionConfirm(edition.status)}
          confirmLabel={nextLabel(edition.status)}
          onConfirm={doTransition}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}

function SeriesCard({ series, onUpdate }: {
  series: Series; onUpdate: (s: Series) => void
}) {
  const { t } = useTranslation()
  const [showAddEdition, setShowAddEdition] = useState(false)

  function handleEditionCreated(edition: SeriesEdition) {
    onUpdate({ ...series, editions: [edition, ...series.editions] })
    setShowAddEdition(false)
  }

  function handleTransitioned(updated: SeriesEdition) {
    onUpdate({ ...series, editions: series.editions.map(e => e.id === updated.id ? updated : e) })
  }

  return (
    <>
      <Card>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-ink">{series.name}</h3>
          <button
            onClick={() => setShowAddEdition(true)}
            className="text-xs px-3 py-1.5 rounded-lg border border-action/30 text-action hover:bg-action/10 font-medium transition-colors shrink-0"
          >
            {t('dashboard.organizer.addEdition')}
          </button>
        </div>
        {series.editions.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('dashboard.organizer.noEditions')}</p>
        ) : (
          <div>
            {series.editions.map(e => (
              <EditionRow key={e.id} edition={e} onTransitioned={handleTransitioned} />
            ))}
          </div>
        )}
      </Card>
      {showAddEdition && (
        <CreateEditionModal
          series={series}
          onClose={() => setShowAddEdition(false)}
          onCreated={handleEditionCreated}
        />
      )}
    </>
  )
}

function OrganizerTab() {
  const { t } = useTranslation()
  const [seriesList, setSeriesList] = useState<Series[]>([])
  const [coAdminFestivals, setCoAdminFestivals] = useState<Festival[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showCreate, setShowCreate] = useState(false)

  function load() {
    setLoading(true); setError('')
    Promise.all([api.listSeries(), api.coAdminFestivals()])
      .then(([series, coAdmin]) => { setSeriesList(series); setCoAdminFestivals(coAdmin) })
      .catch(() => setError(t('dashboard.organizer.errLoad')))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  function handleCreated(f: Festival) {
    const edition: SeriesEdition = {
      id: f.id, name: f.name, description: f.description,
      start_date: f.start_date, end_date: f.end_date,
      location: f.location, status: f.status,
    }
    if (f.series_id !== null) {
      setSeriesList(prev => {
        const existing = prev.find(s => s.id === f.series_id)
        if (existing) {
          return prev.map(s => s.id === f.series_id
            ? { ...s, editions: [edition, ...s.editions] }
            : s)
        }
        return [{ id: f.series_id!, name: f.name, editions: [edition] }, ...prev]
      })
    }
    setShowCreate(false)
  }

  return (
    <>
      <div className="flex justify-end mb-4">
        <button onClick={() => setShowCreate(true)}
          className="px-4 py-2 rounded-sm bg-action text-action-on text-sm font-medium hover:bg-action-hover transition-colors">
          {t('dashboard.organizer.newFestival')}
        </button>
      </div>
      {loading ? (
        <SkeletonRows count={2} />
      ) : error ? (
        <EmptyState title={error} actions={<Button variant="secondary" onClick={load}>{t('common.retry')}</Button>} />
      ) : (
        <>
          {seriesList.length === 0 && coAdminFestivals.length === 0 ? (
            <p className="text-ink-muted text-sm">{t('dashboard.organizer.empty')}</p>
          ) : (
            <div className="flex flex-col gap-4">
              {seriesList.map(s => (
                <SeriesCard key={s.id} series={s} onUpdate={updated => setSeriesList(prev => prev.map(x => x.id === updated.id ? updated : x))} />
              ))}
              {coAdminFestivals.map(f => (
                <CoAdminFestivalCard key={f.id} festival={f} />
              ))}
            </div>
          )}
        </>
      )}
      {showCreate && <CreateFestivalModal onClose={() => setShowCreate(false)} onCreated={handleCreated} />}
    </>
  )
}

// ── Dashboard root ────────────────────────────────────────────────────────────

export default function Dashboard() {
  const [tab, setTab] = useAppTab(getUser()?.is_organizer ?? false)
  const [applyRefreshKey, setApplyRefreshKey] = useState(0)

  return (
    <AppShell tab={tab} onTabChange={setTab}>
      {tab === 'discover' && (
        <DiscoverTab onApplied={() => setApplyRefreshKey(k => k + 1)} />
      )}
      {tab === 'applications' && (
        <ApplicationsTab refreshKey={applyRefreshKey} onReapplied={() => setApplyRefreshKey(k => k + 1)} />
      )}
      {tab === 'schedule' && <MySchedule />}
      {tab === 'organizer' && <OrganizerTab />}
    </AppShell>
  )
}
