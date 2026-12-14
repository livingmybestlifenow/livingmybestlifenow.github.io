import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { APP_NAME } from './types'

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : 'That could not be finished.'
}

export function Button({
  variant = 'primary',
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet' | 'danger' }) {
  const look = {
    primary: 'bg-accent text-ink',
    secondary: 'border border-line bg-panel2 text-cream',
    quiet: 'bg-transparent text-accenttext',
    danger: 'border border-bad/40 bg-badbg text-bad',
  }[variant]
  return (
    <button
      type={type}
      {...props}
      className={cx('inline-flex min-h-14 w-full items-center justify-center rounded-2xl px-4 text-lg font-semibold disabled:opacity-45', look, className)}
    />
  )
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('page p-4', className)}>{children}</section>
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5 font-semibold tracking-tight', className)}>
      <img src="/routinejot/favicon.svg" alt="" width={40} height={40} className="size-10 shrink-0 rounded-xl" />
      <span>
        Routine<span className="text-accent">J</span>ot
      </span>
    </span>
  )
}

export function ProMark() {
  return <span className="rounded-full bg-panel2 px-2 py-0.5 text-xs font-semibold tracking-wide text-accenttext">Pro</span>
}

export function ProNote({ children }: { children?: ReactNode }) {
  return (
    <p className="text-sm leading-relaxed text-mist">
      {children} Turn Pro on in More to try it. Nothing is charged.
    </p>
  )
}

export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="text-sm font-semibold text-mist">
      {children}
    </label>
  )
}

export function AppTitle() {
  return <span className="sr-only">{APP_NAME}</span>
}
