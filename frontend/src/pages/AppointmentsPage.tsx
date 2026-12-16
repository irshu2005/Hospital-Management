import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ConfirmDialog, Modal } from '../components/Modal'
import { PatientPicker } from '../components/PatientPicker'
import { useToast } from '../components/Toast'
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Loading, PageHeader, Pagination, SearchBox, Select, Table, Td, Textarea, Toolbar } from '../components/ui'
import { ApiError, api, errorMessage, qs } from '../lib/api'
import { formatDateTime, formatMoney, humanize, todayIso } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import { APPOINTMENT_STATUSES, type Appointment, type AppointmentStatus, type Doctor, type Paged, type Patient, type Slot } from '../lib/types'

const NEXT: Record<AppointmentStatus, AppointmentStatus[]> = {
  Booked: ['Confirmed', 'CheckedIn'], Confirmed: ['CheckedIn'], CheckedIn: [], Completed: [], Cancelled: [],
}

export function AppointmentsPage() {
  const { hasRole } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [date, setDate] = useState('')
  const [page, setPage] = useState(1)
  const [booking, setBooking] = useState(false)
  const [cancelling, setCancelling] = useState<Appointment | null>(null)
  const term = useDebounced(search)
  const isDoctor = hasRole('Doctor')

  const q = useQuery({
    queryKey: ['appointments', term, status, date, page],
    queryFn: () => api.get<Paged<Appointment>>(`/appointments${qs({ search: term, status, date, page, pageSize: 15 })}`),
    placeholderData: keepPreviousData,
  })

  const setStatusMut = useMutation({
    mutationFn: ({ id, to }: { id: string; to: AppointmentStatus }) => api.patch<Appointment>(`/appointments/${id}/status`, { status: to }),
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ['appointments'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Appointment ${humanize(a.status).toLowerCase()}.`)
      setCancelling(null)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const canChangeStatus = hasRole('Admin', 'Reception', 'Doctor')
  const canOpen = hasRole('Admin', 'Doctor')

  return (
    <>
      <PageHeader title={isDoctor ? 'My appointments' : 'Appointments'} subtitle="OPD bookings by date and status"
        actions={hasRole('Admin', 'Reception') && <Button onClick={() => setBooking(true)}>+ Book appointment</Button>} />
      <Card>
        <Toolbar>
          <SearchBox value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search by patient name, UHID or phone…" />
          <div className="sm:w-44"><Input label="Date" type="date" value={date} onChange={(e) => { setDate(e.target.value); setPage(1) }} /></div>
          <div className="sm:w-44">
            <Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
              <option value="">All statuses</option>
              {APPOINTMENT_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
          </div>
          <Button variant="ghost" onClick={() => { setDate(todayIso()); setPage(1) }}>Today</Button>
        </Toolbar>
        {q.isLoading ? <Loading /> : q.error ? <ErrorState message="Could not load appointments." onRetry={() => q.refetch()} /> :
          q.data!.items.length === 0 ? <EmptyState title="No appointments found" message="Adjust the filters or book a new appointment." /> : (
            <>
              <Table head={['Date & time', 'Patient', 'Doctor', 'Department', 'Reason', 'Status', 'Actions']}>
                {q.data!.items.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <Td>{formatDateTime(a.startAt)}</Td>
                    <Td><Link to={`/patients/${a.patientId}`} className="font-medium text-brand-700 hover:underline">{a.patientName}</Link><div className="font-mono text-xs text-slate-500">{a.uhid}</div></Td>
                    <Td>{a.doctorName}</Td>
                    <Td>{a.department}</Td>
                    <Td className="max-w-[14rem] truncate">{a.reason}</Td>
                    <Td><Badge value={a.status} /></Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        {canOpen && a.status !== 'Cancelled' && (
                          <Button variant={isDoctor && a.status !== 'Completed' ? 'primary' : 'secondary'} className="!px-2.5 !py-1 text-xs" onClick={() => navigate(`/appointments/${a.id}`)}>
                            {isDoctor && a.status !== 'Completed' ? 'Consult' : 'Open'}
                          </Button>
                        )}
                        {canChangeStatus && NEXT[a.status].map((to) => (
                          <Button key={to} variant="secondary" className="!px-2.5 !py-1 text-xs" loading={setStatusMut.isPending && setStatusMut.variables?.id === a.id && setStatusMut.variables.to === to}
                            onClick={() => setStatusMut.mutate({ id: a.id, to })}>{to === 'CheckedIn' ? 'Check in' : 'Confirm'}</Button>
                        ))}
                        {canChangeStatus && !['Completed', 'Cancelled'].includes(a.status) && (
                          <Button variant="ghost" className="!px-2.5 !py-1 text-xs text-red-600" onClick={() => setCancelling(a)}>Cancel</Button>
                        )}
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
              <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
            </>
          )}
      </Card>
      <BookAppointmentModal open={booking} onClose={() => setBooking(false)} />
      <ConfirmDialog open={!!cancelling} danger title="Cancel appointment" confirmLabel="Cancel appointment"
        message={cancelling && <>Cancel {cancelling.patientName}'s appointment with {cancelling.doctorName} on {formatDateTime(cancelling.startAt)}? The slot will be freed.</>}
        loading={setStatusMut.isPending} onClose={() => setCancelling(null)}
        onConfirm={() => cancelling && setStatusMut.mutate({ id: cancelling.id, to: 'Cancelled' })} />
    </>
  )
}

export function BookAppointmentModal({ open, onClose, patient: fixedPatient }: { open: boolean; onClose: () => void; patient?: Patient }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [patient, setPatient] = useState<Patient | null>(fixedPatient ?? null)
  const [department, setDepartment] = useState('')
  const [doctorId, setDoctorId] = useState('')
  const [date, setDate] = useState(todayIso())
  const [slot, setSlot] = useState('')
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const doctors = useQuery({ queryKey: ['doctors', 'active'], queryFn: () => api.get<Paged<Doctor>>('/doctors?activeOnly=true&pageSize=100'), enabled: open })
  const slots = useQuery({
    queryKey: ['slots', doctorId, date],
    queryFn: () => api.get<Slot[]>(`/doctors/${doctorId}/slots?date=${date}`),
    enabled: open && !!doctorId && !!date,
  })

  const departments = [...new Set(doctors.data?.items.map((d) => d.department) ?? [])].sort()
  const doctorOptions = doctors.data?.items.filter((d) => !department || d.department === department) ?? []
  const doctor = doctors.data?.items.find((d) => d.id === doctorId)
  const selectedPatient = fixedPatient ?? patient

  useEffect(() => {
    if (!slot || !slots.data) return
    const chosen = slots.data.find((s) => s.startAt === slot)
    if (!chosen?.available) setSlot('')
  }, [slot, slots.data])

  const errors = {
    patient: !selectedPatient ? 'Select a patient' : undefined,
    doctor: !doctorId ? 'Select a doctor' : undefined,
    slot: !slot ? 'Select an available time. Greyed-out times are already booked or in the past.' : undefined,
    reason: !reason.trim() ? 'Reason is required' : reason.length > 300 ? 'At most 300 characters' : undefined,
  }
  const valid = !Object.values(errors).some(Boolean)

  const reset = () => { setPatient(fixedPatient ?? null); setDepartment(''); setDoctorId(''); setSlot(''); setReason(''); setSubmitted(false); setDate(todayIso()) }
  const close = () => { reset(); onClose() }

  const book = useMutation({
    mutationFn: () => api.post<Appointment>('/appointments', { patientId: selectedPatient!.id, doctorId, startAt: slot, reason: reason.trim() }),
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ['appointments'] })
      qc.invalidateQueries({ queryKey: ['patient', a.patientId] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(`Appointment booked for ${a.patientName} on ${formatDateTime(a.startAt)}.`)
      close()
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      qc.invalidateQueries({ queryKey: ['slots', doctorId, date] })
      // Keep the selection unless that exact time was rejected. Clearing it made a taken slot look unselected and showed "Select a time slot".
      const code = e instanceof ApiError ? e.code : undefined
      if (code === 'SLOT_TAKEN' || code === 'SLOT_NOT_AVAILABLE' || code === 'SLOT_IN_PAST') setSlot('')
    },
  })

  return (
    <Modal open={open} title="Book appointment" onClose={close} wide footer={
      <>
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button loading={book.isPending} onClick={() => { setSubmitted(true); if (valid) book.mutate() }}>Book appointment</Button>
      </>
    }>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {fixedPatient ? <Field label="Patient"><p className="text-sm font-medium">{fixedPatient.fullName} <span className="font-mono text-xs text-slate-500">{fixedPatient.uhid}</span></p></Field>
            : <PatientPicker value={patient} onChange={setPatient} error={submitted ? errors.patient : undefined} />}
        </div>
        <Select label="Department" value={department} onChange={(e) => { setDepartment(e.target.value); setDoctorId(''); setSlot('') }}>
          <option value="">All departments</option>
          {departments.map((d) => <option key={d}>{d}</option>)}
        </Select>
        <Select label="Doctor" required value={doctorId} onChange={(e) => { setDoctorId(e.target.value); setSlot('') }} error={submitted ? errors.doctor : undefined}>
          <option value="">Select doctor…</option>
          {doctorOptions.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.department}</option>)}
        </Select>
        <Input label="Date" type="date" required min={todayIso()} value={date} onChange={(e) => { setDate(e.target.value); setSlot('') }} />
        {doctor && <Field label="Consultation fee"><p className="py-2 text-sm">{formatMoney(doctor.consultationFeePaise)}</p></Field>}
        <div className="sm:col-span-2">
          <Field label="Time slot" required error={submitted ? errors.slot : undefined}>
            {!doctorId ? <p className="text-sm text-slate-500">Choose a doctor to see available slots.</p>
              : slots.isLoading ? <Loading label="Loading slots…" />
              : (slots.data?.length ?? 0) === 0 ? <p className="text-sm text-slate-500">The doctor has no availability on this day.</p>
              : (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {slots.data!.map((s) => {
                    const selected = s.available && slot === s.startAt
                    return (
                      <button key={s.startAt} type="button" disabled={!s.available} onClick={() => setSlot(s.startAt)} aria-pressed={selected}
                        title={s.available ? undefined : 'Already booked or in the past'}
                        className={`rounded-lg border px-2 py-1.5 text-sm disabled:cursor-not-allowed ${selected ? 'border-brand-700 bg-brand-700 text-white' : s.available ? 'border-slate-300 hover:border-brand-600 hover:bg-brand-50' : 'border-slate-200 bg-slate-100 text-slate-400 line-through'}`}>
                        {s.label}
                      </button>
                    )
                  })}
                  <p className="col-span-full text-xs text-slate-500">Struck-through times are already booked or in the past.</p>
                </div>
              )}
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Textarea label="Reason for visit" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} error={submitted ? errors.reason : undefined} />
        </div>
      </div>
    </Modal>
  )
}
