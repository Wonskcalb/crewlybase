import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IonPage, IonHeader, IonToolbar, IonContent } from '@ionic/react'
import { api, clearToken, getUser, setUser } from '../lib/api'
import type { User } from '../lib/api'
import { setLanguage } from '../i18n/setLanguage'
import ThemeSelect from '../components/ui/ThemeSelect'
import { apply } from '../lib/theme'
import type { ThemePref } from '../lib/theme'

// ── Helpers ───────────────────────────────────────────────────────────────────

function Field({
  label, name, type = 'text', defaultValue, required, placeholder, autoComplete, className = '',
}: {
  label: string; name: string; type?: string; defaultValue?: string; required?: boolean
  placeholder?: string; autoComplete?: string; className?: string
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-ink mb-1">{label}</label>
      <input
        name={name} type={type} defaultValue={defaultValue} required={required}
        placeholder={placeholder} autoComplete={autoComplete}
        className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
      />
    </div>
  )
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-surface border border-line rounded-md p-6 space-y-4">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </div>
  )
}

function SaveButton({ loading, label }: { loading: boolean; label: string }) {
  const { t } = useTranslation()
  return (
    <button type="submit" disabled={loading}
      className="px-5 py-2.5 rounded-sm bg-action text-action-on text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-50">
      {loading ? t('account.saving') : label}
    </button>
  )
}

function Feedback({ error, success }: { error: string; success: string }) {
  if (error) return <p className="text-sm text-danger">{error}</p>
  if (success) return <p className="text-sm text-success">{success}</p>
  return null
}

// ── Age validation (client-side gate) ────────────────────────────────────────

function ageFromDateString(dateStr: string): number {
  const bd = new Date(dateStr)
  const today = new Date()
  let age = today.getFullYear() - bd.getFullYear()
  if (
    today.getMonth() < bd.getMonth() ||
    (today.getMonth() === bd.getMonth() && today.getDate() < bd.getDate())
  ) age--
  return age
}

// ── Profile section ───────────────────────────────────────────────────────────

function ProfileSection({ user, onUpdated }: { user: User; onUpdated: (u: User) => void }) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(''); setSuccess('')
    const form = new FormData(e.currentTarget)
    const birth_date = form.get('birth_date') as string
    if (ageFromDateString(birth_date) < 18) {
      setError(t('account.ageError'))
      return
    }
    setLoading(true)
    try {
      const updated = await api.updateMe({
        first_name: form.get('first_name') as string,
        last_name: form.get('last_name') as string,
        birth_date,
        location: form.get('location') as string,
      })
      setUser(updated)
      onUpdated(updated)
      setSuccess(t('account.profile.updated'))
    } catch (err: any) {
      setError(err.detail ?? t('account.saveFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <SectionCard title={t('account.profile.title')}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex gap-3">
          <Field label={t('account.firstName')} name="first_name" defaultValue={user.first_name} required autoComplete="given-name" className="flex-1" />
          <Field label={t('account.lastName')}  name="last_name"  defaultValue={user.last_name}  required autoComplete="family-name" className="flex-1" />
        </div>
        <div className="flex gap-3">
          <Field label={t('account.dob')} name="birth_date" type="date" defaultValue={user.birth_date ?? ''} required className="flex-1" />
          <Field label={t('account.cityRegion')} name="location" defaultValue={user.location} required placeholder={t('account.cityPlaceholder')} autoComplete="address-level2" className="flex-1" />
        </div>
        <Feedback error={error} success={success} />
        <SaveButton loading={loading} label={t('account.save')} />
      </form>
    </SectionCard>
  )
}

// ── Language section ──────────────────────────────────────────────────────────

function LanguageSection({ user, onUpdated }: { user: User; onUpdated: (u: User) => void }) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')

  async function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const language = e.target.value
    const previous = user.language
    setLanguage(language) // flips the UI immediately (and Accept-Language for the call below)
    setSaving(true); setSuccess(''); setError('')
    try {
      const updated = await api.updateMe({ language })
      setUser(updated)
      onUpdated(updated)
      setSuccess(t('account.language.updated'))
    } catch {
      setLanguage(previous) // save failed server-side — don't leave the UI on an unsaved value
      setError(t('common.somethingWentWrong'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SectionCard title={t('account.language.title')}>
      <label className="block text-sm font-medium text-ink mb-1">{t('account.language.label')}</label>
      <select
        value={user.language}
        onChange={handleChange}
        disabled={saving}
        className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus disabled:opacity-50"
      >
        <option value="en">English</option>
        <option value="fr">Français</option>
      </select>
      <Feedback error={error} success={success} />
    </SectionCard>
  )
}

// ── Appearance section ─────────────────────────────────────────────────────────

function AppearanceSection({ user, onUpdated }: { user: User; onUpdated: (u: User) => void }) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')

  async function handleChange(theme: ThemePref) {
    const previous = user.theme as ThemePref
    setSaving(true); setSuccess(''); setError('')
    try {
      const updated = await api.updateMe({ theme })
      setUser(updated)
      onUpdated(updated)
      setSuccess(t('account.appearance.updated'))
    } catch {
      apply(previous) // save failed server-side — don't leave the UI on an unsaved value
      setError(t('common.somethingWentWrong'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SectionCard title={t('account.appearance.title')}>
      <label className="block text-sm font-medium text-ink mb-1">{t('account.appearance.label')}</label>
      <ThemeSelect
        value={user.theme as ThemePref}
        onChange={handleChange}
        disabled={saving}
        labels={{
          DARK: t('account.appearance.dark'),
          LIGHT: t('account.appearance.light'),
          SYSTEM: t('account.appearance.system'),
        }}
      />
      <p className="text-xs text-ink-muted mt-2">{t('account.appearance.note')}</p>
      <Feedback error={error} success={success} />
    </SectionCard>
  )
}

// ── Email section ─────────────────────────────────────────────────────────────

function EmailSection({ user, onUpdated }: { user: User; onUpdated: (u: User) => void }) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(''); setSuccess('')
    setLoading(true)
    const form = new FormData(e.currentTarget)
    try {
      const updated = await api.updateEmail({
        email: form.get('email') as string,
        current_password: form.get('current_password') as string,
      })
      setUser(updated)
      onUpdated(updated)
      setSuccess(t('account.email.updated'))
      e.currentTarget.reset()
    } catch (err: any) {
      setError(err.detail ?? t('account.email.failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <SectionCard title={t('account.email.title')}>
      <p className="text-sm text-ink-secondary">{t('account.email.current')} <span className="font-medium text-ink">{user.email}</span></p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label={t('account.email.new')} name="email" type="email" required autoComplete="email" />
        <Field label={t('account.email.currentPassword')} name="current_password" type="password" required autoComplete="current-password" />
        <Feedback error={error} success={success} />
        <SaveButton loading={loading} label={t('account.email.submit')} />
      </form>
    </SectionCard>
  )
}

// ── Password section ──────────────────────────────────────────────────────────

function PasswordSection() {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(''); setSuccess('')
    const form = new FormData(e.currentTarget)
    const newPassword = form.get('new_password') as string
    const confirm = form.get('confirm_password') as string
    if (newPassword !== confirm) {
      setError(t('account.password.mismatch'))
      return
    }
    setLoading(true)
    try {
      await api.updatePassword({
        current_password: form.get('current_password') as string,
        new_password: newPassword,
      })
      setSuccess(t('account.password.updated'))
      e.currentTarget.reset()
    } catch (err: any) {
      setError(err.detail ?? t('account.password.failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <SectionCard title={t('account.password.title')}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label={t('account.password.current')} name="current_password" type="password" required autoComplete="current-password" />
        <Field label={t('account.password.new')}     name="new_password"     type="password" required autoComplete="new-password" />
        <Field label={t('account.password.confirm')} name="confirm_password" type="password" required autoComplete="new-password" />
        <Feedback error={error} success={success} />
        <SaveButton loading={loading} label={t('account.password.submit')} />
      </form>
    </SectionCard>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Account() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [user, setLocalUser] = useState<User | null>(getUser())

  useEffect(() => {
    api.me().then(u => { setUser(u); setLocalUser(u) }).catch(() => {})
  }, [])

  async function handleLogout() {
    await api.logout().catch(() => {})
    clearToken()
    navigate('/')
  }

  function handleUpdated(u: User) {
    setLocalUser(u)
  }

  if (!user) return null

  return (
    <IonPage>
      <IonHeader className="ion-no-border border-b border-line">
        <IonToolbar className="px-6">
          <div className="flex items-center justify-between gap-4">
            {/* Same split as ConsoleShell: the back label is arrow-only on a
                phone, otherwise it pushes the page title out of the toolbar. */}
            <div className="flex min-w-0 items-center gap-2 lg:gap-4">
              <Link
                to="/dashboard"
                aria-label={t('account.backToDashboard')}
                className="shrink-0 text-sm text-ink-muted hover:text-ink transition-colors"
              >
                ←<span className="hidden lg:inline"> {t('account.backToDashboard')}</span>
              </Link>
              <span className="hidden text-ink-muted lg:inline">/</span>
              <span className="truncate text-sm font-semibold text-ink">{t('account.title')}</span>
            </div>
            <button onClick={handleLogout} className="shrink-0 text-sm text-ink-secondary hover:text-ink transition-colors">
              {t('common.logOut')}
            </button>
          </div>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <main className="max-w-lg mx-auto px-4 py-8 space-y-5">
          <ProfileSection    user={user} onUpdated={handleUpdated} />
          <AppearanceSection user={user} onUpdated={handleUpdated} />
          <LanguageSection   user={user} onUpdated={handleUpdated} />
          <EmailSection    user={user} onUpdated={handleUpdated} />
          <PasswordSection />
        </main>
      </IonContent>
    </IonPage>
  )
}
