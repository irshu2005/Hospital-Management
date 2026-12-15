import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useToast } from '../components/Toast'
import { Badge, Card, EmptyState, ErrorState, Loading, PageHeader, Select } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { formatMoney } from '../lib/format'
import type { Bed, BedStatus } from '../lib/types'
import { AdmitModal } from './AdmissionsPage'

const tone: Record<BedStatus, string> = {
  Available: 'border-emerald-300 bg-emerald-50',
  Occupied: 'border-red-300 bg-red-50',
  Cleaning: 'border-amber-300 bg-amber-50',
  Maintenance: 'border-slate-300 bg-slate-100',
}

export function BedBoardPage() {
  const { hasRole } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [filter, setFilter] = useState('')
  const [admitBed, setAdmitBed] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['beds', 'all'], queryFn: () => api.get<Bed[]>('/beds') })

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BedStatus }) => api.patch<Bed>(`/beds/${id}/status`, { status }),
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ['beds'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Bed ${b.bedNumber} set to ${b.status}.`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState message="Could not load beds." onRetry={() => q.refetch()} />

  const beds = (q.data ?? []).filter((b) => !filter || b.status === filter)
  const wards = Object.entries(beds.reduce<Record<string, Bed[]>>((acc, b) => ((acc[b.wardName] ??= []).push(b), acc), {}))
  const counts = (q.data ?? []).reduce<Record<string, number>>((acc, b) => ((acc[b.status] = (acc[b.status] ?? 0) + 1), acc), {})
  const canSetStatus = hasRole('Admin', 'Reception')
  const canAdmit = hasRole('Admin', 'Reception', 'Doctor')

  return (
    <>
      <PageHeader title="Bed board" subtitle={<span className="flex flex-wrap gap-2">{(['Available', 'Occupied', 'Cleaning', 'Maintenance'] as const).map((s) => <Badge key={s} value={s} label={`${s}: ${counts[s] ?? 0}`} />)}</span>}
        actions={<div className="w-48"><Select label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All beds</option><option>Available</option><option>Occupied</option><option>Cleaning</option><option>Maintenance</option>
        </Select></div>} />
      {wards.length === 0 ? <Card><EmptyState title="No beds match this filter" /></Card> : (
        <div className="space-y-6">
          {wards.map(([ward, list]) => (
            <Card key={ward} title={ward}>
              <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {list.map((b) => (
                  <li key={b.id} className={`flex flex-col gap-2 rounded-lg border-2 p-3 ${tone[b.status]}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{b.bedNumber}</span>
                      <Badge value={b.status} />
                    </div>
                    <p className="text-xs text-slate-600">{b.type} · {formatMoney(b.dailyRatePaise)}/day</p>
                    {b.status === 'Occupied' && b.patientName && <p className="truncate text-sm font-medium text-slate-800" title={b.patientName}>{b.patientName}</p>}
                    {b.status === 'Available' && canAdmit && (
                      <button type="button" onClick={() => setAdmitBed(b.id)} className="text-left text-xs font-medium text-brand-700 hover:underline">Admit here</button>
                    )}
                    {b.status === 'Occupied' && b.admissionId && (
                      <Link to={`/admissions/${b.admissionId}/discharge`} className="text-xs font-medium text-brand-700 hover:underline">Discharge…</Link>
                    )}
                    {canSetStatus && b.status !== 'Occupied' && (
                      <label className="text-xs text-slate-600">
                        <span className="sr-only">Change status of bed {b.bedNumber}</span>
                        <select value={b.status} disabled={update.isPending} onChange={(e) => update.mutate({ id: b.id, status: e.target.value as BedStatus })}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs">
                          <option>Available</option><option>Cleaning</option><option>Maintenance</option>
                        </select>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      <AdmitModal open={!!admitBed} bedId={admitBed ?? undefined} key={admitBed ?? 'none'} onClose={() => setAdmitBed(null)} />
    </>
  )
}
