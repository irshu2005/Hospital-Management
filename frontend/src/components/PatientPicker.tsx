import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, qs } from '../lib/api'
import { useDebounced } from '../lib/hooks'
import type { Paged, Patient } from '../lib/types'
import { Field } from './ui'

/** Search-as-you-type patient selector. */
export function PatientPicker({ value, onChange, error }: { value: Patient | null; onChange: (p: Patient | null) => void; error?: string }) {
  const [term, setTerm] = useState('')
  const search = useDebounced(term)
  const q = useQuery({
    queryKey: ['patients', 'picker', search],
    queryFn: () => api.get<Paged<Patient>>(`/patients${qs({ search, pageSize: 8 })}`),
    enabled: !value,
  })

  if (value) {
    return (
      <Field label="Patient" required>
        <div className="flex items-center justify-between rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
          <span><span className="font-medium">{value.fullName}</span> <span className="font-mono text-xs text-slate-500">{value.uhid}</span></span>
          <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => onChange(null)}>Change</button>
        </div>
      </Field>
    )
  }

  return (
    <Field label="Patient" required error={error} htmlFor="patient-search">
      <input id="patient-search" type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search name, UHID or phone…"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100" />
      <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200" role="listbox" aria-label="Matching patients">
        {q.data?.items.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No patients found</li>}
        {q.data?.items.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => onChange(p)} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-brand-50">
              <span>{p.fullName}{p.isAdmitted && <span className="ml-2 text-xs text-sky-700">(admitted)</span>}</span>
              <span className="font-mono text-xs text-slate-500">{p.uhid}</span>
            </button>
          </li>
        ))}
      </ul>
    </Field>
  )
}
