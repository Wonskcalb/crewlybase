import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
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
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center gap-4">
        <Link to="/dashboard" className="text-sm text-gray-400 hover:text-gray-700 transition-colors">
          ← {t('common.dashboard')}
        </Link>
        <span className="text-gray-300">/</span>
        <span className="text-sm font-semibold text-gray-900">{t('menu.joinFestival')}</span>
      </header>

      <main className="max-w-sm mx-auto px-4 py-16 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-gray-900">{t('join.title')}</h1>
          <p className="text-sm text-gray-500">{t('join.subtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('join.accessCode')}</label>
            <input
              type="text"
              value={code}
              onChange={e => setCode(formatCode(e.target.value))}
              placeholder="XXXX-XXX-XXXX"
              required
              spellCheck={false}
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading || code.length < 12}
            className="w-full rounded-xl bg-indigo-600 text-white font-medium py-3 text-sm hover:bg-indigo-700 transition-colors disabled:opacity-50"
          >
            {loading ? t('join.joining') : t('join.submit')}
          </button>
        </form>
      </main>
    </div>
  )
}
