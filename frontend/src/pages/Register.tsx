import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import 'altcha'
import 'altcha/types/react'
import 'altcha/altcha.css'
import { api, setToken, setUser } from '../lib/api'

export default function Register() {
  const navigate = useNavigate()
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
      setError('You must be at least 18 years old.')
      setLoading(false)
      return
    }
    const altcha = form.get('altcha') as string
    if (!altcha) {
      setError('Please wait for the anti-bot check to finish.')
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
      setError(err.detail ?? 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-4">
      <div className="w-full max-w-sm space-y-6">
        <h1 className="text-3xl font-bold text-gray-900 text-center">Create account</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-1">First name</label>
              <input
                name="first_name"
                type="text"
                required
                autoComplete="given-name"
                className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-1">Last name</label>
              <input
                name="last_name"
                type="text"
                required
                autoComplete="family-name"
                className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-1">Date of birth</label>
              <input
                name="birth_date"
                type="date"
                required
                className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-1">City / region</label>
              <input
                name="location"
                type="text"
                required
                autoComplete="address-level2"
                placeholder="e.g. Paris"
                className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
            <input
              name="password"
              type="password"
              required
              autoComplete="new-password"
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          {/* challengeurl is a real widget attribute; altcha's React types omit it */}
          <altcha-widget {...({ challengeurl: '/api/auth/challenge', auto: 'onload' } as Record<string, string>)} />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-indigo-600 text-white font-medium py-3 hover:bg-indigo-700 transition-colors disabled:opacity-50"
          >
            {loading ? 'Creating account…' : 'Sign up'}
          </button>
        </form>
        <p className="text-center text-sm text-gray-500">
          Already have an account?{' '}
          <Link to="/login" className="text-indigo-600 hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </div>
  )
}
