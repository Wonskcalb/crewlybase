import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IonPage, IonContent } from '@ionic/react'
import 'altcha'
import 'altcha/types/react'
import 'altcha/altcha.css'
import { api, setToken, setUser } from '../lib/api'

export default function Register() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const form = new FormData(e.currentTarget)
    const birthDate = form.get('birth_date') as string
    const bd = new Date(birthDate)
    const today = new Date()
    let age = today.getFullYear() - bd.getFullYear()
    if (today.getMonth() < bd.getMonth() || (today.getMonth() === bd.getMonth() && today.getDate() < bd.getDate())) age--
    if (age < 18) {
      setError(t('register.ageError'))
      setLoading(false)
      return
    }
    const altcha = form.get('altcha') as string
    if (!altcha) {
      setError(t('register.botWait'))
      setLoading(false)
      return
    }
    try {
      await api.register({
        email: form.get('email') as string,
        password: form.get('password') as string,
        first_name: form.get('first_name') as string,
        last_name: form.get('last_name') as string,
        birth_date: form.get('birth_date') as string,
        location: form.get('location') as string,
        altcha,
      })
      const { token } = await api.login({
        email: form.get('email') as string,
        password: form.get('password') as string,
      })
      setToken(token)
      const user = await api.me()
      setUser(user)
      navigate('/dashboard')
    } catch (err: any) {
      setError(err.detail ?? t('register.failed'))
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
            <h1 className="text-3xl font-bold text-ink text-center">{t('register.title')}</h1>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-ink mb-1">{t('register.firstName')}</label>
                  <input
                    name="first_name"
                    type="text"
                    required
                    autoComplete="given-name"
                    className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-medium text-ink mb-1">{t('register.lastName')}</label>
                  <input
                    name="last_name"
                    type="text"
                    required
                    autoComplete="family-name"
                    className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-1">{t('register.email')}</label>
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-ink mb-1">{t('register.dob')}</label>
                  <input
                    name="birth_date"
                    type="date"
                    required
                    className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-medium text-ink mb-1">{t('register.cityRegion')}</label>
                  <input
                    name="location"
                    type="text"
                    required
                    autoComplete="address-level2"
                    placeholder={t('register.cityPlaceholder')}
                    className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-1">{t('register.password')}</label>
                <input
                  name="password"
                  type="password"
                  required
                  autoComplete="new-password"
                  className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
                />
              </div>
              {/* altcha 3.x: `challenge` accepts a URL to fetch the challenge from */}
              <altcha-widget challenge="/api/auth/challenge" auto="onload" />
              {error && <p className="text-sm text-danger">{error}</p>}
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-sm bg-action text-action-on font-medium py-3 hover:bg-action-hover transition-colors disabled:opacity-50"
              >
                {loading ? t('register.submitting') : t('common.signUp')}
              </button>
            </form>
            <p className="text-center text-sm text-ink-secondary">
              {t('register.haveAccount')}{' '}
              <Link to="/login" className="text-action hover:underline">
                {t('common.logIn')}
              </Link>
            </p>
          </div>
        </div>
      </IonContent>
    </IonPage>
  )
}
