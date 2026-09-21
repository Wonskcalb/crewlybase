import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { IonPage, IonHeader, IonToolbar, IonContent } from '@ionic/react'
import { api } from '../lib/api'

function formatCode(raw: string): string {
  const clean = raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 11)
  const a = clean.slice(0, 4)
  const b = clean.slice(4, 7)
  const c = clean.slice(7, 11)
  return [a, b, c].filter(Boolean).join('-')
}

export default function JoinAdmin() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const festival = await api.joinAsAdmin(code)
      navigate(`/festivals/${festival.id}`)
    } catch (err: any) {
      setError(err.detail ?? t('join.invalidCode'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <IonPage>
      <IonHeader className="ion-no-border border-b border-line">
        <IonToolbar className="px-6">
          <div className="flex min-w-0 items-center gap-2 lg:gap-4">
            <Link
              to="/dashboard"
              aria-label={t('common.dashboard')}
              className="shrink-0 text-sm text-ink-muted hover:text-ink transition-colors"
            >
              ←<span className="hidden lg:inline"> {t('common.dashboard')}</span>
            </Link>
            <span className="hidden text-ink-muted lg:inline">/</span>
            <span className="truncate text-sm font-semibold text-ink">{t('menu.joinFestival')}</span>
          </div>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <main className="max-w-sm mx-auto px-4 py-16 space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-ink">{t('join.title')}</h1>
            <p className="text-sm text-ink-secondary">{t('join.subtitle')}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-ink mb-1">{t('join.accessCode')}</label>
              <input
                type="text"
                value={code}
                onChange={e => setCode(formatCode(e.target.value))}
                placeholder="XXXX-XXX-XXXX"
                required
                spellCheck={false}
                className="w-full rounded-sm border border-line-strong px-4 py-3 text-sm font-mono tracking-widest focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
              />
            </div>
            {error && <p className="text-sm text-danger">{error}</p>}
            <button
              type="submit"
              disabled={loading || code.length < 12}
              className="w-full rounded-sm bg-action text-action-on font-medium py-3 text-sm hover:bg-action-hover transition-colors disabled:opacity-50"
            >
              {loading ? t('join.joining') : t('join.submit')}
            </button>
          </form>
        </main>
      </IonContent>
    </IonPage>
  )
}
