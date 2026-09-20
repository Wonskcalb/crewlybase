import { createContext, useCallback, useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Tone = 'neutral' | 'success' | 'danger'
type ToastItem = { id: number; message: string; tone: Tone; actionLabel?: string; onAction?: () => void }

const ToastCtx = createContext<((t: Omit<ToastItem, 'id'>) => void) | null>(null)

const TONE_BG = { neutral: 'bg-contrast text-ink-on-contrast', success: 'bg-contrast text-ink-on-contrast', danger: 'bg-danger text-action-on' } as const

/**
 * Presentational stack + provider only, per D §7 step 2 — wiring this to
 * `api.onMutation` and mounting it app-wide is step 3.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(0)

  const push = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = nextId.current++
    setItems(cur => [...cur, { ...t, id }])
    setTimeout(() => setItems(cur => cur.filter(i => i.id !== id)), 6000)
  }, [])

  return (
    <ToastCtx.Provider value={push}>
      {children}
      {createPortal(
        <div className="fixed inset-x-4 bottom-[calc(var(--size-tabbar)+1rem)] z-50 flex flex-col gap-2 lg:inset-x-auto lg:right-6 lg:bottom-6 lg:w-80">
          {items.map(t => (
            <div key={t.id} className={`flex items-center gap-3 rounded-md px-4 py-3 text-body-sm ${TONE_BG[t.tone]}`}>
              <span className="flex-grow">{t.message}</span>
              {t.actionLabel ? (
                <button onClick={t.onAction} className="rounded-sm border border-line-strong px-3 py-1.5 text-body-sm font-semibold">
                  {t.actionLabel}
                </button>
              ) : null}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  )
}

export function useToast() {
  const push = useContext(ToastCtx)
  if (!push) throw new Error('useToast must be used within ToastProvider')
  return push
}
