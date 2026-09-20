import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes, ReactNode } from 'react'

type Common = {
  label: string
  hint?: ReactNode
  error?: string
  size?: 'md' | 'lg'
  className?: string
}

const SIZE = { md: 'text-body-md', lg: 'text-body-lg' } as const

const fieldClass = (size: 'md' | 'lg', error?: string) => `
  w-full rounded-sm border bg-surface px-3 py-2.5 text-ink ${SIZE[size]}
  focus:outline-none focus:ring-(length:--size-bar) focus:ring-action-focus focus:border-action
  disabled:opacity-50
  ${error ? 'border-danger' : 'border-line-strong'}
`

function Wrapper({ label, hint, error, htmlFor, className, children }: { label: string; hint?: ReactNode; error?: string; htmlFor: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-body-sm font-medium text-ink">
        {label} {hint ? <span className="font-normal text-ink-muted">{hint}</span> : null}
      </label>
      {children}
      {error ? <p className="mt-1.5 text-body-sm text-danger">{error}</p> : null}
    </div>
  )
}

export function Field({ label, hint, error, size = 'lg', className, id, ...rest }: Common & Omit<InputHTMLAttributes<HTMLInputElement>, 'size'>) {
  return (
    <Wrapper label={label} hint={hint} error={error} htmlFor={id!} className={className}>
      <input id={id} className={fieldClass(size, error)} {...rest} />
    </Wrapper>
  )
}

export function SelectField({ label, hint, error, size = 'lg', className, id, children, ...rest }: Common & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'>) {
  return (
    <Wrapper label={label} hint={hint} error={error} htmlFor={id!} className={className}>
      <select id={id} className={fieldClass(size, error)} {...rest}>{children}</select>
    </Wrapper>
  )
}

export function TextareaField({ label, hint, error, size = 'lg', className, id, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Wrapper label={label} hint={hint} error={error} htmlFor={id!} className={className}>
      <textarea id={id} className={fieldClass(size, error)} {...rest} />
    </Wrapper>
  )
}
