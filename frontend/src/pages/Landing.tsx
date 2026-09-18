import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

export default function Landing() {
  const { t } = useTranslation()
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-white px-4">
      <div className="max-w-xl text-center space-y-6">
        <h1 className="text-5xl font-bold tracking-tight text-gray-900">Crewlybase</h1>
        <p className="text-xl text-gray-500">{t('landing.tagline')}</p>
        <div className="flex gap-4 justify-center pt-2">
          <Link
            to="/login"
            className="px-6 py-3 rounded-xl border border-gray-300 text-gray-700 font-medium hover:bg-gray-50 transition-colors"
          >
            {t('common.logIn')}
          </Link>
          <Link
            to="/register"
            className="px-6 py-3 rounded-xl bg-indigo-600 text-white font-medium hover:bg-indigo-700 transition-colors"
          >
            {t('common.signUp')}
          </Link>
        </div>
      </div>
    </div>
  )
}
