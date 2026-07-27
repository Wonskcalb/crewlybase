import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, clearToken, getUser, setUser } from '../lib/api'
import type { User } from '../lib/api'

// ── Helpers ───────────────────────────────────────────────────────────────────

function Field({
  label, name, type = 'text', defaultValue, required, placeholder, autoComplete, className = '',
}: {
  label: string; name: string; type?: string; defaultValue?: string; required?: boolean
  placeholder?: string; autoComplete?: string; className?: string
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        name={name} type={type} defaultValue={defaultValue} required={required}
        placeholder={placeholder} autoComplete={autoComplete}
        className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
    </div>
  )
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
      <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      {children}
    </div>
  )
}

function SaveButton({ loading, label = 'Save changes' }: { loading: boolean; label?: string }) {
  return (
    <button type="submit" disabled={loading}
      className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors disabled:opacity-50">
      {loading ? 'Saving…' : label}
    </button>
  )
}

function Feedback({ error, success }: { error: string; success: string }) {
  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (success) return <p className="text-sm text-green-600">{success}</p>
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
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(''); setSuccess('')
    const form = new FormData(e.currentTarget)
    const birth_date = form.get('birth_date') as string
    if (ageFromDateString(birth_date) < 18) {
      setError('You must be at least 18 years old.')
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
      setSuccess('Profile updated.')
    } catch (err: any) {
      setError(err.detail ?? 'Failed to save.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <SectionCard title="Profile">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex gap-3">
          <Field label="First name" name="first_name" defaultValue={user.first_name} required autoComplete="given-name" className="flex-1" />
          <Field label="Last name"  name="last_name"  defaultValue={user.last_name}  required autoComplete="family-name" className="flex-1" />
        </div>
        <div className="flex gap-3">
          <Field label="Date of birth" name="birth_date" type="date" defaultValue={user.birth_date ?? ''} required className="flex-1" />
          <Field label="City / region" name="location" defaultValue={user.location} required placeholder="e.g. Paris" autoComplete="address-level2" className="flex-1" />
        </div>
        <Feedback error={error} success={success} />
        <SaveButton loading={loading} />
      </form>
    </SectionCard>
  )
}

// ── Email section ─────────────────────────────────────────────────────────────

function EmailSection({ user, onUpdated }: { user: User; onUpdated: (u: User) => void }) {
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
      setSuccess('Email updated.')
      e.currentTarget.reset()
    } catch (err: any) {
      setError(err.detail ?? 'Failed to update email.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <SectionCard title="Email address">
      <p className="text-sm text-gray-500">Current: <span className="font-medium text-gray-800">{user.email}</span></p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="New email" name="email" type="email" required autoComplete="email" />
        <Field label="Current password" name="current_password" type="password" required autoComplete="current-password" />
        <Feedback error={error} success={success} />
        <SaveButton loading={loading} label="Update email" />
      </form>
    </SectionCard>
  )
}

// ── Password section ──────────────────────────────────────────────────────────

function PasswordSection() {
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
      setError('New passwords do not match.')
      return
    }
    setLoading(true)
    try {
      await api.updatePassword({
        current_password: form.get('current_password') as string,
        new_password: newPassword,
      })
      setSuccess('Password updated.')
      e.currentTarget.reset()
    } catch (err: any) {
      setError(err.detail ?? 'Failed to update password.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <SectionCard title="Password">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Current password" name="current_password" type="password" required autoComplete="current-password" />
        <Field label="New password"     name="new_password"     type="password" required autoComplete="new-password" />
        <Field label="Confirm new password" name="confirm_password" type="password" required autoComplete="new-password" />
        <Feedback error={error} success={success} />
        <SaveButton loading={loading} label="Update password" />
      </form>
    </SectionCard>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Account() {
  const navigate = useNavigate()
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
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link to="/dashboard" className="text-sm text-gray-400 hover:text-gray-700 transition-colors">
            ← Dashboard
          </Link>
          <span className="text-gray-300">/</span>
          <span className="text-sm font-semibold text-gray-900">My account</span>
        </div>
        <button onClick={handleLogout} className="text-sm text-gray-500 hover:text-gray-800 transition-colors">
          Log out
        </button>
      </header>

      <main className="max-w-lg mx-auto px-4 py-8 space-y-5">
        <ProfileSection  user={user} onUpdated={handleUpdated} />
        <EmailSection    user={user} onUpdated={handleUpdated} />
        <PasswordSection />
      </main>
    </div>
  )
}
