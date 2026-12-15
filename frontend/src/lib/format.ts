const HOSPITAL_TZ = 'Asia/Kolkata'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 })

/** The one place money is shown: the API always sends integer paise. */
export function formatMoney(paise: number): string {
  return inr.format(paise / 100)
}

/** Parses a rupee amount typed by the user ("1,250.5") into integer paise without floating-point drift. */
export function rupeesToPaise(input: string): number | null {
  const clean = input.replace(/[,\s₹]/g, '')
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(clean)
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}

export function paiseToRupeesInput(paise: number): string {
  return (paise / 100).toFixed(2)
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: HOSPITAL_TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

export function formatDate(iso: string): string {
  return new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso).toLocaleDateString('en-IN', {
    timeZone: iso.length === 10 ? 'UTC' : HOSPITAL_TZ, day: '2-digit', month: 'short', year: 'numeric',
  })
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: HOSPITAL_TZ, hour: '2-digit', minute: '2-digit' })
}

/** Today's date in the hospital time zone as yyyy-MM-dd. */
export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: HOSPITAL_TZ }).format(new Date())
}

/** Current hospital-local time formatted for a datetime-local input. */
export function nowLocalInput(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HOSPITAL_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

/** Converts a datetime-local value entered in hospital time (IST, +05:30) to an ISO UTC string. */
export function localInputToIso(value: string): string {
  return new Date(`${value}:00+05:30`).toISOString()
}

export function humanize(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, '$1 $2')
}
