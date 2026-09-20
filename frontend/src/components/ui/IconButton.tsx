import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'ghost'
  /** 36 for a pointer-only control, 44 for anything reachable on touch. */
  size?: 'control' | 'touch'
  'aria-label': string
}

const VARIANT = {
  default: 'bg-surface border border-line hover:border-line-strong',
  ghost: 'bg-transparent border-0 hover:bg-sunken',
} as const

const SIZE = {
  control: 'h-(--size-control) w-(--size-control)',
  touch: 'h-(--size-touch) w-(--size-touch)',
} as const

export default function IconButton({ variant = 'default', size = 'control', className = '', ...rest }: Props) {
  return (
    <button
      className={`inline-flex items-center justify-center rounded-sm text-ink transition-colors
        focus-visible:outline-none focus-visible:ring-(length:--size-bar) focus-visible:ring-action-focus
        disabled:opacity-50 disabled:pointer-events-none
        ${VARIANT[variant]} ${SIZE[size]} ${className}`}
      {...rest}
    />
  )
}
