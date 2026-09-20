import { useState } from 'react'
import { useTranslation } from 'react-i18next'

type Props = {
  title: string
  message: string
  confirmLabel?: string
  onConfirm: () => Promise<void>
  onCancel: () => void
}

export default function ConfirmModal({ title, message, confirmLabel, onConfirm, onCancel }: Props) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleConfirm() {
    setLoading(true); setError('')
    try {
      await onConfirm()
    } catch (err: any) {
      setError(err?.detail ?? t('common.somethingWentWrong'))
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
      <div className="bg-surface rounded-md shadow-xl w-full max-w-sm p-6 space-y-4">
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <p className="text-sm text-ink-secondary">{message}</p>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex gap-3 pt-1">
          <button
            onClick={onCancel}
            disabled={loading}
            className="flex-1 rounded-sm border border-line-strong text-ink py-2.5 text-sm font-medium hover:bg-sunken transition-colors disabled:opacity-40"
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={handleConfirm}
            disabled={loading}
            className="flex-1 rounded-sm bg-action text-action-on py-2.5 text-sm font-medium hover:bg-action-hover transition-colors disabled:opacity-40"
          >
            {loading ? t('common.loading') : (confirmLabel ?? t('common.confirm'))}
          </button>
        </div>
      </div>
    </div>
  )
}
