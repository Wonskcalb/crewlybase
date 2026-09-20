import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api, clearToken, getUser } from '../lib/api'

export default function UserMenu() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const user = getUser()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  async function handleLogout() {
    await api.logout().catch(() => {})
    clearToken()
    navigate('/')
  }

  if (!user) return null

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 rounded-sm px-3 py-1.5 hover:bg-sunken transition-colors"
      >
        <span className="w-7 h-7 rounded-full bg-action/10 text-action text-xs font-semibold flex items-center justify-center">
          {user.first_name[0]}{user.last_name[0]}
        </span>
        <span className="text-sm font-medium text-ink">{user.first_name} {user.last_name}</span>
        <span className="text-ink-muted text-xs">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="absolute right-0 mt-1 w-44 bg-surface border border-line rounded-sm shadow-lg py-1 z-50">
          <Link to="/account" onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-ink hover:bg-sunken transition-colors">
            {t('menu.myAccount')}
          </Link>
          <Link to="/join-admin" onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-ink hover:bg-sunken transition-colors">
            {t('menu.joinFestival')}
          </Link>
          <div className="border-t border-line-subtle my-1" />
          <button onClick={handleLogout}
            className="w-full text-left flex items-center gap-2 px-4 py-2 text-sm text-danger hover:bg-danger-bg transition-colors">
            {t('menu.logOut')}
          </button>
        </div>
      )}
    </div>
  )
}
