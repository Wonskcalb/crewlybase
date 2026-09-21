import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IonPage, IonContent } from '@ionic/react'
import { api, setToken, setUser } from '../lib/api'
import { setLanguage } from '../i18n/setLanguage'
import { apply } from '../lib/theme'
import type { ThemePref } from '../lib/theme'

export default function Login() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const form = new FormData(e.currentTarget)
    try {
      const { token } = await api.login({
        email: form.get('email') as string,
        password: form.get('password') as string,
      })
      setToken(token)
      const user = await api.me()
      setUser(user)
      // Adopt the server-side preferences (matters on a fresh device with no localStorage).
      if (user.language) setLanguage(user.language)
      if (user.theme) apply(user.theme as ThemePref)
      navigate('/dashboard')
    } catch (err: any) {
      setError(err.detail ?? t('login.failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <IonPage>
      {/* No header on this page, so the safe-area insets have to come from
          IonContent's own padding knobs rather than a toolbar. */}
      <IonContent className="[--background:var(--c-surface)] [--padding-bottom:var(--ion-safe-area-bottom)] [--padding-top:var(--ion-safe-area-top)]">
        <div className="flex min-h-full items-center justify-center px-4">
          <div className="w-full max-w-sm space-y-6">
            <h1 className="text-3xl font-bold text-ink text-center">{t('login.title')}</h1>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink mb-1">{t('login.email')}</label>
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-1">{t('login.password')}</label>
                <input
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                />
              </div>
              {error && <p className="text-sm text-danger">{error}</p>}
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-sm bg-action text-action-on font-medium py-3 hover:bg-action-hover transition-colors disabled:opacity-50"
              >
                {loading ? t('login.submitting') : t('common.logIn')}
              </button>
            </form>
            <p className="text-center text-sm text-ink-secondary">
              {t('login.noAccount')}{' '}
              <Link to="/register" className="text-action hover:underline">
                {t('common.signUp')}
              </Link>
            </p>
          </div>
        </div>
      </IonContent>
    </IonPage>
  )
}
