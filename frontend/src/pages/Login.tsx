import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api, setToken, setUser } from '../lib/api'
import { setLanguage } from '../i18n/setLanguage'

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
      // Adopt the server-side preference (matters on a fresh device with no localStorage).
      if (user.language) setLanguage(user.language)
      navigate('/dashboard')
    } catch (err: any) {
      setError(err.detail ?? t('login.failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-4">
      <div className="w-full max-w-sm space-y-6">
        <h1 className="text-3xl font-bold text-gray-900 text-center">{t('login.title')}</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('login.email')}</label>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('login.password')}</label>
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-indigo-600 text-white font-medium py-3 hover:bg-indigo-700 transition-colors disabled:opacity-50"
          >
            {loading ? t('login.submitting') : t('common.logIn')}
          </button>
        </form>
        <p className="text-center text-sm text-gray-500">
          {t('login.noAccount')}{' '}
          <Link to="/register" className="text-indigo-600 hover:underline">
            {t('common.signUp')}
          </Link>
        </p>
      </div>
    </div>
  )
}
