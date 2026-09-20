import { apply } from '../../lib/theme'
import type { ThemePref } from '../../lib/theme'

// Preview swatches show each theme's own fixed palette, on purpose — a light
// tile must look light even while the app itself is in dark theme, so these
// cannot come from the live --c-* variables the way every other colour does.
const PREVIEWS: Record<ThemePref, { bg: string; fill: string }> = {
  DARK: { bg: '#12120F', fill: '#D8FF3E' },
  LIGHT: { bg: '#F4F2EC', fill: '#4A7A16' },
  SYSTEM: { bg: 'linear-gradient(135deg, #12120F 50%, #F4F2EC 50%)', fill: '#8A857A' },
}
const ORDER: ThemePref[] = ['DARK', 'LIGHT', 'SYSTEM']

/**
 * Minimal build of the D §3 ThemeSelect primitive — only the Account page's
 * Appearance section needs it before the full ui/ library lands in step 2.
 * One row layout for now; the pointer/touch split arrives with the rest of
 * the component library.
 */
export default function ThemeSelect({
  value, onChange, labels, disabled,
}: {
  value: ThemePref
  onChange: (pref: ThemePref) => void
  labels: Record<ThemePref, string>
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" className="flex gap-3">
      {ORDER.map(pref => (
        <button
          key={pref}
          type="button"
          role="radio"
          aria-checked={value === pref}
          disabled={disabled}
          onClick={() => { apply(pref); onChange(pref) }}
          className={`flex-1 rounded-md border-2 px-3 py-3 text-left text-body-sm text-ink transition-colors disabled:opacity-50 ${
            value === pref ? 'border-action' : 'border-line'
          }`}
        >
          <span className="mb-2 block h-10 w-full rounded-sm border border-line" style={{ background: PREVIEWS[pref].bg }}>
            <span className="block h-1.5 w-6 translate-x-2 translate-y-2 rounded-full" style={{ background: PREVIEWS[pref].fill }} />
          </span>
          {labels[pref]}
        </button>
      ))}
    </div>
  )
}
