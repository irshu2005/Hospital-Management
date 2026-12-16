import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Badge, Button, Card, Detail, EmptyState, ErrorState, Loading, PageHeader, Table, Td } from '../components/ui'
import { api } from '../lib/api'
import { formatDate, formatDateTime, formatMoney } from '../lib/format'
import type { PatientHistory } from '../lib/types'
import { AdmitModal } from './AdmissionsPage'
import { BookAppointmentModal } from './AppointmentsPage'
import { PatientFormModal } from './PatientForm'

const TABS = ['Appointments', 'Admissions', 'Billing', 'Discharge'] as const
type Tab = (typeof TABS)[number]

export function PatientProfilePage() {
  const { id = '' } = useParams()
  const { hasRole } = useAuth()
  const [tab, setTab] = useState<Tab>('Appointments')
  const [editing, setEditing] = useState(false)
  const [booking, setBooking] = useState(false)
  const [admitting, setAdmitting] = useState(false)

  const q = useQuery({ queryKey: ['patient', id], queryFn: () => api.get<PatientHistory>(`/patients/${id}/history`) })
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState message="Patient not found or could not be loaded." onRetry={() => q.refetch()} />

  const { patient: p, appointments, consultations, admissions, bills, discharges } = q.data
  const consultByAppt = new Map(consultations.map((c) => [c.appointmentId, c]))
  const tabs = TABS.filter((t) => t !== 'Billing' || hasRole('Admin', 'Reception'))

  return (
    <>
      <PageHeader title={p.fullName}
        subtitle={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{p.uhid}</span>{p.isAdmitted && <Badge value="Admitted" />}</span>}
        actions={<>
          {hasRole('Admin', 'Reception') && <Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>}
          {hasRole('Admin', 'Reception') && <Button variant="secondary" onClick={() => setBooking(true)}>Book appointment</Button>}
          {hasRole('Admin', 'Reception', 'Doctor') && !p.isAdmitted && <Button onClick={() => setAdmitting(true)}>Admit patient</Button>}
        </>} />

      <Card className="mb-6">
        <dl className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Date of birth">{formatDate(p.dob)} ({p.age} y)</Detail>
          <Detail label="Gender">{p.gender}</Detail>
          <Detail label="Phone">{p.phone}</Detail>
          <Detail label="Registered">{formatDate(p.createdAt)}</Detail>
          <div className="sm:col-span-2"><Detail label="Address">{p.address}</Detail></div>
          <div className="sm:col-span-2"><Detail label="Emergency contact">{p.emergencyContact.name} · {p.emergencyContact.phone}</Detail></div>
        </dl>
      </Card>

      <div role="tablist" className="mb-3 flex gap-1 overflow-x-auto border-b border-slate-200">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${tab === t ? 'border-brand-700 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            {t}
          </button>
        ))}
      </div>

      <Card>
        {tab === 'Appointments' && (q.isFetching && appointments.length === 0 ? <Loading /> : appointments.length === 0 ? <EmptyState title="No appointments" /> : (
          <Table head={['Date & time', 'Doctor', 'Department', 'Status', 'Diagnosis', '']}>
            {appointments.map((a) => (
              <tr key={a.id}>
                <Td>{formatDateTime(a.startAt)}</Td>
                <Td>{a.doctorName}</Td>
                <Td>{a.department}</Td>
                <Td><Badge value={a.status} /></Td>
                <Td className="max-w-xs truncate">{consultByAppt.get(a.id)?.diagnosis ?? '—'}</Td>
                <Td>{hasRole('Admin', 'Doctor') && <Link to={`/appointments/${a.id}`} className="text-sm font-medium text-brand-700 hover:underline">Open</Link>}</Td>
              </tr>
            ))}
          </Table>
        ))}

        {tab === 'Admissions' && (admissions.length === 0 ? <EmptyState title="No admissions" /> : (
          <Table head={['Admitted', 'Doctor', 'Bed', 'Reason', 'Status', 'Discharged', '']}>
            {admissions.map((a) => (
              <tr key={a.id}>
                <Td>{formatDateTime(a.admissionAt)}</Td>
                <Td>{a.doctorName}</Td>
                <Td>{a.bedLabel}</Td>
                <Td className="max-w-xs truncate">{a.reason}</Td>
                <Td><Badge value={a.status} /></Td>
                <Td>{a.dischargedAt ? formatDateTime(a.dischargedAt) : '—'}</Td>
                <Td><Link to={`/admissions/${a.id}/discharge`} className="text-sm font-medium text-brand-700 hover:underline">{a.status === 'Admitted' ? 'Discharge' : 'View'}</Link></Td>
              </tr>
            ))}
          </Table>
        ))}

        {tab === 'Billing' && (bills.length === 0 ? <EmptyState title="No bills" /> : (
          <Table head={['Created', 'Type', 'Total', 'Paid', 'Balance', 'Status', '']}>
            {bills.map((b) => (
              <tr key={b.id}>
                <Td>{formatDate(b.createdAt)}</Td>
                <Td>{b.admissionId ? 'IPD' : 'OPD'}</Td>
                <Td>{formatMoney(b.totalPaise)}</Td>
                <Td>{formatMoney(b.paidPaise)}</Td>
                <Td className={b.balancePaise > 0 ? 'font-medium text-red-600' : ''}>{formatMoney(b.balancePaise)}</Td>
                <Td><Badge value={b.paymentStatus} /></Td>
                <Td><Link to={`/bills/${b.id}`} className="text-sm font-medium text-brand-700 hover:underline">Open</Link></Td>
              </tr>
            ))}
          </Table>
        ))}

        {tab === 'Discharge' && (discharges.length === 0 ? <EmptyState title="No discharges" /> : (
          <div className="divide-y divide-slate-100">
            {discharges.map((d) => (
              <dl key={d.id} className="grid gap-3 p-4 sm:grid-cols-2">
                <Detail label="Discharged">{formatDateTime(d.dischargeAt)}</Detail>
                <Detail label="Final balance at discharge">{formatMoney(d.finalBalancePaise)}{d.overrideUsed && <span className="ml-2"><Badge value="Cancelled" label="Admin override" /></span>}</Detail>
                <Detail label="Diagnosis">{d.diagnosis}</Detail>
                <Detail label="Follow-up">{d.followUp}</Detail>
                <div className="sm:col-span-2"><Detail label="Summary">{d.summary}</Detail></div>
                <div className="sm:col-span-2"><Detail label="Advice">{d.advice}</Detail></div>
                {d.overrideReason && <div className="sm:col-span-2"><Detail label="Override reason">{d.overrideReason}</Detail></div>}
              </dl>
            ))}
          </div>
        ))}
      </Card>

      <PatientFormModal open={editing} patient={p} onClose={() => setEditing(false)} />
      <BookAppointmentModal open={booking} onClose={() => setBooking(false)} patient={p} />
      <AdmitModal open={admitting} onClose={() => setAdmitting(false)} patient={p} />
    </>
  )
}
