import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Badge, Button, Card, EmptyState, ErrorState, Input, Loading, PageHeader, Select } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { formatMoney, rupeesToPaise } from '../lib/format'
import type { Bed, BedStatus, Ward } from '../lib/types'
import { AdmitModal } from './AdmissionsPage'

const tone: Record<BedStatus, string> = {
  Available: 'border-emerald-300 bg-emerald-50',
  Occupied: 'border-red-300 bg-red-50',
  Cleaning: 'border-amber-300 bg-amber-50',
  Maintenance: 'border-slate-300 bg-slate-100',
}
const STATUSES: BedStatus[] = ['Available', 'Occupied', 'Cleaning', 'Maintenance']

export function BedBoardPage() {
  const { hasRole } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [filter, setFilter] = useState('')
  const [admitBed, setAdmitBed] = useState<string | null>(null)
  const [adding, setAdding] = useState<'ward' | 'bed' | null>(null)
  const q = useQuery({ queryKey: ['beds', 'all'], queryFn: () => api.get<Bed[]>('/beds') })
  const wards = useQuery({ queryKey: ['wards'], queryFn: () => api.get<Ward[]>('/wards') })

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BedStatus }) => api.patch<Bed>(`/beds/${id}/status`, { status }),
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ['beds'] })
      qc.invalidateQueries({ queryKey: ['wards'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Bed ${b.bedNumber} set to ${b.status}.`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (q.isLoading || wards.isLoading) return <Loading />
  if (q.error || wards.error) return <ErrorState message="Could not load wards and beds." onRetry={() => { q.refetch(); wards.refetch() }} />

  const isAdmin = hasRole('Admin')
  const canSetStatus = hasRole('Admin', 'Reception')
  const all = q.data ?? []
  const counts = all.reduce<Record<string, number>>((acc, b) => ((acc[b.status] = (acc[b.status] ?? 0) + 1), acc), {})
  const visible = all.filter((b) => !filter || b.status === filter)
  // Every ward is listed, including newly created ones without beds yet.
  const groups = (wards.data ?? []).map((w) => ({ ward: w, beds: visible.filter((b) => b.wardId === w.id) }))
    .filter((g) => g.beds.length > 0 || !filter)

  return (
    <>
      <PageHeader title="Wards & beds"
        subtitle={<span className="flex flex-wrap gap-2">{STATUSES.map((s) => <Badge key={s} value={s} label={`${s}: ${counts[s] ?? 0}`} />)}</span>}
        actions={<div className="flex flex-wrap items-end gap-2">
          <div className="w-44"><Select label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All beds</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}
          </Select></div>
          {isAdmin && <Button variant="secondary" onClick={() => setAdding('ward')}>+ Ward</Button>}
          {isAdmin && <Button onClick={() => setAdding('bed')} disabled={(wards.data ?? []).length === 0}>+ Bed</Button>}
        </div>} />
      {groups.length === 0 ? <Card><EmptyState title={filter ? 'No beds match this filter' : 'No wards yet'} message={isAdmin && !filter ? 'Add a ward, then add beds to it.' : undefined} /></Card> : (
        <div className="space-y-6">
          {groups.map(({ ward, beds }) => (
            <Card key={ward.id} title={<>{ward.name} <span className="font-normal text-slate-500">· {ward.type} · {ward.availableBeds}/{ward.totalBeds} available</span></>}>
              {beds.length === 0 ? <EmptyState title="No beds in this ward" /> : (
                <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                  {beds.map((b) => (
                    <li key={b.id} className={`flex flex-col gap-2 rounded-lg border-2 p-3 ${tone[b.status]}`}>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-slate-900">{b.bedNumber}</span>
                        <Badge value={b.status} />
                      </div>
                      <p className="text-xs text-slate-600">{b.type} · {formatMoney(b.dailyRatePaise)}/day</p>
                      {b.status === 'Occupied' && b.patientName && <p className="truncate text-sm font-medium text-slate-800" title={b.patientName}>{b.patientName}</p>}
                      {b.status === 'Available' && (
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
              )}
            </Card>
          ))}
        </div>
      )}
      <AdmitModal open={!!admitBed} bedId={admitBed ?? undefined} key={admitBed ?? 'none'} onClose={() => setAdmitBed(null)} />
      {adding === 'ward' && <AddWardModal onClose={() => setAdding(null)} />}
      {adding === 'bed' && <AddBedModal wards={wards.data ?? []} onClose={() => setAdding(null)} />}
    </>
  )
}

function AddWardModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState('')
  const [type, setType] = useState('General')
  const [submitted, setSubmitted] = useState(false)
  const error = !name.trim() ? 'Ward name is required' : undefined

  const save = useMutation({
    mutationFn: () => api.post<Ward>('/wards', { name: name.trim(), type }),
    onSuccess: (w) => { qc.invalidateQueries({ queryKey: ['wards'] }); toast.success(`Ward ${w.name} added.`); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Modal open title="Add ward" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button type="submit" form="ward-form" loading={save.isPending}>Add ward</Button>
    </>}>
      <form id="ward-form" noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setSubmitted(true); if (!error) save.mutate() }}>
        <Input label="Ward name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={submitted ? error : undefined} />
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value)}>
          <option>General</option><option>Semi-Private</option><option>Private</option><option>ICU</option>
        </Select>
      </form>
    </Modal>
  )
}

function AddBedModal({ wards, onClose }: { wards: Ward[]; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [wardId, setWardId] = useState(wards[0]?.id ?? '')
  const [bedNumber, setBedNumber] = useState('')
  const [type, setType] = useState('General')
  const [rate, setRate] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const ratePaise = rupeesToPaise(rate)
  const errors = {
    wardId: !wardId ? 'Select a ward' : undefined,
    bedNumber: !/^[A-Za-z0-9-]{1,20}$/.test(bedNumber.trim()) ? 'Use up to 20 letters, digits or dashes' : undefined,
    rate: ratePaise === null ? 'Enter a valid daily rate in ₹' : undefined,
  }
  const valid = !Object.values(errors).some(Boolean)

  const save = useMutation({
    mutationFn: () => api.post<Bed>('/beds', { wardId, bedNumber: bedNumber.trim(), type, dailyRatePaise: ratePaise }),
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ['beds'] })
      qc.invalidateQueries({ queryKey: ['wards'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Bed ${b.bedNumber} added to ${b.wardName}.`)
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Modal open title="Add bed" onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button type="submit" form="bed-form" loading={save.isPending}>Add bed</Button>
    </>}>
      <form id="bed-form" noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setSubmitted(true); if (valid) save.mutate() }}>
        <Select label="Ward" required value={wardId} onChange={(e) => setWardId(e.target.value)} error={submitted ? errors.wardId : undefined}>
          {wards.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
        <Input label="Bed number" required placeholder="G-101" value={bedNumber} onChange={(e) => setBedNumber(e.target.value)} error={submitted ? errors.bedNumber : undefined} />
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value)}>
          <option>General</option><option>Semi-Private</option><option>Private</option><option>ICU</option>
        </Select>
        <Input label="Daily rate (₹)" required inputMode="decimal" placeholder="1500.00" value={rate} onChange={(e) => setRate(e.target.value)} error={submitted ? errors.rate : undefined} />
      </form>
    </Modal>
  )
}
