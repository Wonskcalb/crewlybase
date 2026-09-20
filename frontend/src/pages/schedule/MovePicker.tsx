import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Shift } from '../../lib/api'
import { formatDay, formatTime, shiftLabel, toISODate } from './utils'

/** Pick where a volunteer goes next — a free shift, or a swap with someone on a full one. */
export default function MovePicker({ name, current, allShifts, busy, onMove, onCancel }: {
  name: string
  current: Shift | null
  allShifts: Shift[]
  busy: boolean
  onMove: (targetId: number, swapWith?: number) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<number | null>(null)

  const targets = allShifts
    .filter(s => s.id !== current?.id)
    .filter(s => `${shiftLabel(s)} ${formatDay(toISODate(new Date(s.start)))}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.start.localeCompare(b.start))

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink">{t('schedule.moveTo', { name })}</p>
        <button onClick={onCancel} className="text-xs text-ink-muted hover:text-ink shrink-0">
          {t('common.cancel')}
        </button>
      </div>

      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder={t('schedule.filterShifts')}
        className="w-full rounded-sm border border-line-strong px-3 py-2 text-sm focus:outline-none focus:ring-[length:var(--size-bar)] focus:ring-action-focus"
      />

      <div className="max-h-72 overflow-y-auto space-y-1">
        {targets.length === 0 && <p className="text-xs text-ink-muted py-2">{t('schedule.noOtherShift')}</p>}
        {targets.map(target => {
          const full = target.assignments.length >= target.capacity
          const open = expanded === target.id
          return (
            <div key={target.id} className="rounded-sm border border-line overflow-hidden">
              <button
                // A full target cannot simply take one more, so it opens its
                // roster instead: the admin says who steps out.
                onClick={() => (full ? setExpanded(open ? null : target.id) : onMove(target.id))}
                disabled={busy}
                className="w-full text-left px-3 py-2 min-h-11 hover:bg-sunken transition-colors disabled:opacity-50"
              >
                <span className="block text-sm text-ink truncate">{shiftLabel(target)}</span>
                <span className="block text-[11px] text-ink-muted">
                  {formatDay(toISODate(new Date(target.start)))} · {formatTime(target.start)}–{formatTime(target.end)}
                  {' · '}
                  <span className={full ? 'text-warning' : ''}>
                    {target.assignments.length}/{target.capacity}{full ? t('schedule.fullPickSwap') : ''}
                  </span>
                </span>
              </button>
              {open && (
                <div className="border-t border-line-subtle bg-sunken px-3 py-1.5 space-y-1">
                  {target.assignments.map(occupant => (
                    <button
                      key={occupant.id}
                      onClick={() => onMove(target.id, occupant.application_id)}
                      disabled={busy}
                      className="w-full text-left text-xs text-ink hover:text-action transition-colors min-h-11 disabled:opacity-50"
                    >
                      ⇄ {t('schedule.swapWith', { name: `${occupant.first_name} ${occupant.last_name}` })}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
