import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Modal } from '../components/Modal'
import { PatientPicker } from '../components/PatientPicker'
import { useToast } from '../components/Toast'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Loading, PageHeader, Pagination, SearchBox, Select, Table, Td, Textarea, Toolbar } from '../components/ui'
import { api, errorMessage, qs } from '../lib/api'
import { formatDateTime, formatMoney, localInputToIso, nowLocalInput } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Admission, Bed, Doctor, Paged, Patient } from '../lib/types'

export function AdmissionsPage() {
  const { hasRole } = useAuth()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('Admitted')
  const [page, setPage] = useState(1)
  const [admitting, setAdmitting] = useState(false)
  const term = useDebounced(search)

  const q = useQuery({
    queryKey: ['admissions', term, status, page],
    queryFn: () => api.get<Paged<Admission>>(`/admissions${qs({ search: term, status, page, pageSize: 15 })}`),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader title="Admissions (IPD)" subtitle="Current inpatients and admission history"
        actions={hasRole('Admin', 'Reception', 'Doctor') && <Button onClick={() => setAdmitting(true)}>+ Admit patient</Button>} />
      <Card>
        <Toolbar>
          <SearchBox value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search by patient name, UHID or phone…" />
          <div className="sm:w-48">
            <Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
              <option value="Admitted">Current inpatients</option>
              <option value="Discharged">Discharged</option>
              <option value="">All</option>
            </Select>
          </div>
        </Toolbar>
        {q.isLoading ? <Loading /> : q.error ? <ErrorState message="Could not load admissions." onRetry={() => q.refetch()} /> :
          q.data!.items.length === 0 ? <EmptyState title={status === 'Admitted' ? 'No current inpatients' : 'No admissions found'} /> : (
            <>
              <Table head={['Patient', 'Bed', 'Doctor', 'Admitted', 'Reason', 'Status', '']}>
                {q.data!.items.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <Td><Link to={`/patients/${a.patientId}`} className="font-medium text-brand-700 hover:underline">{a.patientName}</Link><div className="font-mono text-xs text-slate-500">{a.uhid}</div></Td>
                    <Td>{a.bedLabel}</Td>
                    <Td>{a.doctorName}<div className="text-xs text-slate-500">{a.department}</div></Td>
                    <Td>{formatDateTime(a.admissionAt)}</Td>
                    <Td className="max-w-[14rem] truncate">{a.reason}</Td>
                    <Td><Badge value={a.status} /></Td>
                    <Td>
                      <div className="flex gap-2">
                        {a.billId && hasRole('Admin', 'Reception') && <Link to={`/bills/${a.billId}`} className="text-sm font-medium text-brand-700 hover:underline">Bill</Link>}
                        {<Link to={`/admissions/${a.id}/discharge`} className="text-sm font-medium text-brand-700 hover:underline">{a.status === 'Admitted' ? 'Discharge' : 'Summary'}</Link>}
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
              <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
            </>
          )}
      </Card>
      <AdmitModal open={admitting} onClose={() => setAdmitting(false)} />
    </>
  )
}

export function AdmitModal({ open, onClose, patient: fixedPatient, bedId: fixedBedId }:
  { open: boolean; onClose: () => void; patient?: Patient; bedId?: string }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [doctorId, setDoctorId] = useState(user?.doctorId ?? '')
  const [bedId, setBedId] = useState(fixedBedId ?? '')
  const [admissionAt, setAdmissionAt] = useState(nowLocalInput())
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const doctors = useQuery({ queryKey: ['doctors', 'active'], queryFn: () => api.get<Paged<Doctor>>('/doctors?activeOnly=true&pageSize=100'), enabled: open })
  const beds = useQuery({ queryKey: ['beds', 'Available'], queryFn: () => api.get<Bed[]>('/beds?status=Available'), enabled: open })

  const selectedPatient = fixedPatient ?? patient
  const doctor = doctors.data?.items.find((d) => d.id === doctorId)
  const bed = beds.data?.find((b) => b.id === bedId)
  const errors = {
    patient: !selectedPatient ? 'Select a patient' : selectedPatient.isAdmitted ? 'This patient is already admitted' : undefined,
    doctor: !doctorId ? 'Select the attending doctor' : undefined,
    bed: !bedId ? 'Select an available bed' : undefined,
    admissionAt: !admissionAt ? 'Admission time is required' : admissionAt > nowLocalInput() ? 'Cannot be in the future' : undefined,
    reason: !reason.trim() ? 'Reason is required' : undefined,
  }
  const valid = !Object.values(errors).some(Boolean)

  const close = () => {
    setPatient(null); setBedId(fixedBedId ?? ''); setReason(''); setSubmitted(false); setAdmissionAt(nowLocalInput())
    onClose()
  }

  const admit = useMutation({
    mutationFn: () => api.post<Admission>('/admissions', {
      patientId: selectedPatient!.id, doctorId, bedId, admissionAt: localInputToIso(admissionAt), reason: reason.trim(),
    }),
    onSuccess: (a) => {
      for (const key of ['admissions', 'beds', 'patients', 'dashboard', 'wards']) qc.invalidateQueries({ queryKey: [key] })
      qc.invalidateQueries({ queryKey: ['patient', a.patientId] })
      toast.success(`${a.patientName} admitted to ${a.bedLabel}. Bed is now Occupied.`)
      close()
      navigate('/admissions')
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      qc.invalidateQueries({ queryKey: ['beds'] })
      setBedId('')
    },
  })

  const byWard = Object.entries((beds.data ?? []).reduce<Record<string, Bed[]>>((acc, b) => ((acc[b.wardName] ??= []).push(b), acc), {}))

  return (
    <Modal open={open} title="Admit patient" onClose={close} wide footer={
      <>
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button loading={admit.isPending} onClick={() => { setSubmitted(true); if (valid) admit.mutate() }}>Admit & allocate bed</Button>
      </>
    }>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {fixedPatient ? <Field label="Patient" error={submitted ? errors.patient : undefined}><p className="text-sm font-medium">{fixedPatient.fullName} <span className="font-mono text-xs text-slate-500">{fixedPatient.uhid}</span></p></Field>
            : <PatientPicker value={patient} onChange={setPatient} error={submitted ? errors.patient : undefined} />}
        </div>
        <Select label="Attending doctor" required value={doctorId} disabled={user?.role === 'Doctor'} onChange={(e) => setDoctorId(e.target.value)} error={submitted ? errors.doctor : undefined}>
          <option value="">Select doctor…</option>
          {doctors.data?.items.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.department}</option>)}
        </Select>
        <Field label="Department"><p className="py-2 text-sm text-slate-700">{doctor?.department ?? '—'}</p></Field>
        <Input label="Admission date & time (IST)" type="datetime-local" required max={nowLocalInput()} value={admissionAt} onChange={(e) => setAdmissionAt(e.target.value)} error={submitted ? errors.admissionAt : undefined} />
        <Select label="Available bed" required value={bedId} onChange={(e) => setBedId(e.target.value)} error={submitted ? errors.bed : undefined}
          hint={bed ? `${bed.type} · ${formatMoney(bed.dailyRatePaise)} per day` : beds.data?.length === 0 ? 'No beds are available right now' : undefined}>
          <option value="">Select bed…</option>
          {byWard.map(([ward, list]) => (
            <optgroup key={ward} label={ward}>
              {list.map((b) => <option key={b.id} value={b.id}>{b.bedNumber} · {b.type} · {formatMoney(b.dailyRatePaise)}/day</option>)}
            </optgroup>
          ))}
        </Select>
        <div className="sm:col-span-2">
          <Textarea label="Reason for admission" required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} error={submitted ? errors.reason : undefined} />
        </div>
      </div>
    </Modal>
  )
}
