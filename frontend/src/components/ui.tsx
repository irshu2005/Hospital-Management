import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { humanize } from '../lib/format'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
const variants: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 disabled:bg-brand-700/50',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-600/50',
  ghost: 'text-slate-600 hover:bg-slate-100 disabled:text-slate-400',
}

export function Button({ variant = 'primary', loading, className, children, disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed', variants[variant], className)}
    >
      {loading && <Spinner small />}
      {children}
    </button>
  )
}

export function Field({ label, error, hint, children, htmlFor, required }:
  { label: string; error?: string; hint?: string; children: ReactNode; htmlFor?: string; required?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
        {label}{required && <span className="text-red-600" aria-hidden> *</span>}
      </label>
      {children}
      {error ? <p role="alert" className="text-xs text-red-600">{error}</p> : hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  )
}

const controlClass = (error?: string) =>
  cx('w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-800 shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:bg-slate-100',
    error ? 'border-red-400 focus:ring-red-200' : 'border-slate-300 focus:border-brand-600 focus:ring-brand-100')

type WithLabel = { label: string; error?: string; hint?: string }

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & WithLabel>(
  ({ label, error, hint, id, required, ...rest }, ref) => {
    const auto = useId()
    const fid = id ?? auto
    return (
      <Field label={label} error={error} hint={hint} htmlFor={fid} required={required}>
        <input ref={ref} id={fid} aria-invalid={!!error} className={controlClass(error)} {...rest} />
      </Field>
    )
  })

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & WithLabel>(
  ({ label, error, hint, id, required, children, ...rest }, ref) => {
    const auto = useId()
    const fid = id ?? auto
    return (
      <Field label={label} error={error} hint={hint} htmlFor={fid} required={required}>
        <select ref={ref} id={fid} aria-invalid={!!error} className={controlClass(error)} {...rest}>{children}</select>
      </Field>
    )
  })

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & WithLabel>(
  ({ label, error, hint, id, required, ...rest }, ref) => {
    const auto = useId()
    const fid = id ?? auto
    return (
      <Field label={label} error={error} hint={hint} htmlFor={fid} required={required}>
        <textarea ref={ref} id={fid} rows={3} aria-invalid={!!error} className={controlClass(error)} {...rest} />
      </Field>
    )
  })

const badgeTone: Record<string, string> = {
  // green
  Available: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', Paid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  Completed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', Discharged: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  Active: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  // amber
  PartiallyPaid: 'bg-amber-50 text-amber-800 ring-amber-600/20', Cleaning: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  CheckedIn: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  // red
  Unpaid: 'bg-red-50 text-red-700 ring-red-600/20', Occupied: 'bg-red-50 text-red-700 ring-red-600/20',
  Cancelled: 'bg-red-50 text-red-700 ring-red-600/20', Inactive: 'bg-red-50 text-red-700 ring-red-600/20',
  // blue / slate
  Booked: 'bg-sky-50 text-sky-700 ring-sky-600/20', Confirmed: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  Admitted: 'bg-sky-50 text-sky-700 ring-sky-600/20', Maintenance: 'bg-slate-100 text-slate-700 ring-slate-500/20',
}

export function Badge({ value, label }: { value: string; label?: string }) {
  return (
    <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', badgeTone[value] ?? 'bg-slate-100 text-slate-700 ring-slate-500/20')}>
      {label ?? humanize(value)}
    </span>
  )
}

export function Spinner({ small }: { small?: boolean }) {
  return (
    <span role="status" aria-label="Loading"
      className={cx('inline-block animate-spin rounded-full border-2 border-current border-r-transparent', small ? 'h-4 w-4' : 'h-6 w-6 text-brand-700')} />
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-3 py-12 text-sm text-slate-500"><Spinner />{label}</div>
}

export function EmptyState({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-xl text-slate-400" aria-hidden>∅</div>
      <p className="font-medium text-slate-700">{title}</p>
      {message && <p className="max-w-sm text-sm text-slate-500">{message}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="m-4 flex flex-col items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <span>{message}</span>
      {onRetry && <Button variant="secondary" onClick={onRetry}>Retry</Button>}
    </div>
  )
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-slate-200 bg-white shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          {title && <h2 className="text-sm font-semibold text-slate-800">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/** Horizontal scroll wrapper keeps wide tables usable on phones. */
export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50">
          <tr>{head.map((h, i) => <th key={i} scope="col" className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  )
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx('whitespace-nowrap px-4 py-3 align-middle', className)}>{children}</td>
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total <= pageSize) return null
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
      <span>Page {page} of {pages} · {total} records</span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  )
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-end">{children}</div>
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="flex-1">
      <label className="sr-only" htmlFor="search">Search</label>
      <input id="search" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={controlClass()} />
    </div>
  )
}

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{children || '—'}</dd>
    </div>
  )
}
