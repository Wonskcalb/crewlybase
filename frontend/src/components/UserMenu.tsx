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
      {/* Initials bubble only — the name ate the whole toolbar on a phone. The
          full name stays reachable as the accessible label. */}
      <button
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${user.first_name} ${user.last_name}`}
        className="flex size-(--size-touch) items-center justify-center rounded-full bg-action/10 text-sm font-semibold text-action transition-colors hover:bg-action/20"
      >
        {user.first_name[0]}{user.last_name[0]}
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
