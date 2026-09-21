import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'md' | 'lg'
  loading?: boolean
  fullWidth?: boolean
}

const VARIANT = {
  primary: 'bg-action text-action-on hover:bg-action-hover',
  secondary: 'bg-surface text-ink border border-line-strong hover:border-line-strong',
  ghost: 'bg-transparent text-ink hover:bg-sunken',
  danger: 'bg-surface text-danger border border-danger/40 hover:bg-danger-bg',
} as const

const SIZE = {
  md: 'h-(--size-control) px-4 text-body-sm',
  lg: 'h-(--size-touch) px-4 text-body-md',
} as const

export default function Button({
  variant = 'primary', size = 'md', loading, fullWidth, disabled, className = '', children, ...rest
}: Props) {
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-sm font-semibold transition-colors
        focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus
        disabled:opacity-50 disabled:pointer-events-none
        ${VARIANT[variant]} ${SIZE[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading ? <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
    </button>
  )
}
