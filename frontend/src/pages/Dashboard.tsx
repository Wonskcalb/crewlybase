import { useNavigate } from 'react-router-dom'
import { api, clearToken } from '../lib/api'

export default function Dashboard() {
  const navigate = useNavigate()

  async function handleLogout() {
    await api.logout().catch(() => {})
    clearToken()
    navigate('/')
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-white px-4">
      <div className="text-center space-y-4">
        <h1 className="text-3xl font-bold text-gray-900">You're in!</h1>
        <p className="text-gray-500">Dashboard coming soon.</p>
        <button
          onClick={handleLogout}
          className="mt-4 px-6 py-3 rounded-xl border border-gray-300 text-gray-700 font-medium hover:bg-gray-50 transition-colors"
        >
          Log out
        </button>
      </div>
    </div>
  )
}
