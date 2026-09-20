type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

const TONE: Record<Tone, string> = {
  neutral: 'bg-neutral-bg text-neutral',
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
  info: 'bg-info-bg text-info',
}

/**
 * Generic tinted badge — covers D §3's count / returning / neutral variants
 * through content and tone alone (e.g. `<Badge tone={met ? 'success' : 'neutral'}>{t('...','{{n}}× done',{n})}</Badge>`).
 */
export default function Badge({ tone = 'neutral', className = '', children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={`inline-block rounded-xs px-[7px] py-[3px] font-mono text-mono-sm font-semibold ${TONE[tone]} ${className}`}>
      {children}
    </span>
  )
}
