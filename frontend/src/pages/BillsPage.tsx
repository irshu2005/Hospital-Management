import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Modal } from '../components/Modal'
import { PatientPicker } from '../components/PatientPicker'
import { useToast } from '../components/Toast'
import { Badge, Button, Card, EmptyState, ErrorState, Loading, PageHeader, Pagination, SearchBox, Select, Table, Td, Toolbar } from '../components/ui'
import { api, errorMessage, qs } from '../lib/api'
import { formatDate, formatDateTime, formatMoney } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Appointment, Bill, Paged, Patient } from '../lib/types'

export function BillList({ duesOnly }: { duesOnly: boolean }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const term = useDebounced(search)
  const path = duesOnly ? '/reports/dues' : '/bills'

  const q = useQuery({
    queryKey: ['bills', duesOnly, term, status, page],
    queryFn: () => api.get<Paged<Bill>>(`${path}${qs({ search: term, status, page, pageSize: 15 })}`),
    placeholderData: keepPreviousData,
  })
  const pageTotal = q.data?.items.reduce((s, b) => s + b.balancePaise, 0) ?? 0

  return (
    <Card>
      <Toolbar>
        <SearchBox value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search by patient name, UHID or phone…" />
        <div className="sm:w-48">
          <Select label="Payment status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            <option value="">All</option>
            <option value="Unpaid">Unpaid</option>
            <option value="PartiallyPaid">Partially paid</option>
            {!duesOnly && <option value="Paid">Paid</option>}
          </Select>
        </div>
      </Toolbar>
      {q.isLoading ? <Loading /> : q.error ? <ErrorState message="Could not load bills." onRetry={() => q.refetch()} /> :
        q.data!.items.length === 0 ? <EmptyState title={duesOnly ? 'No outstanding dues' : 'No bills found'} /> : (
          <>
            <Table head={['Patient', 'Type', 'Created', 'Total', 'Paid', 'Balance', 'Status', '']}>
              {q.data!.items.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <Td><Link to={`/patients/${b.patientId}`} className="font-medium text-brand-700 hover:underline">{b.patientName}</Link><div className="font-mono text-xs text-slate-500">{b.uhid}</div></Td>
                  <Td>{b.admissionId ? 'IPD' : 'OPD'}</Td>
                  <Td>{formatDate(b.createdAt)}</Td>
                  <Td>{formatMoney(b.totalPaise)}</Td>
                  <Td>{formatMoney(b.paidPaise)}</Td>
                  <Td className={b.balancePaise > 0 ? 'font-medium text-red-600' : ''}>{formatMoney(b.balancePaise)}</Td>
                  <Td><Badge value={b.paymentStatus} /></Td>
                  <Td><Link to={`/bills/${b.id}`} className="text-sm font-medium text-brand-700 hover:underline">Open</Link></Td>
                </tr>
              ))}
            </Table>
            {duesOnly && <p className="border-t border-slate-100 px-4 py-3 text-right text-sm text-slate-600">Outstanding on this page: <span className="font-semibold text-red-600">{formatMoney(pageTotal)}</span></p>}
            <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
          </>
        )}
    </Card>
  )
}

export function BillsPage() {
  const { hasRole } = useAuth()
  const [creating, setCreating] = useState(false)
  return (
    <>
      <PageHeader title="Billing" subtitle="IPD bills are created automatically on admission; create OPD bills here"
        actions={hasRole('Admin', 'Reception') && <Button onClick={() => setCreating(true)}>+ New OPD bill</Button>} />
      <BillList duesOnly={false} />
      <NewBillModal open={creating} onClose={() => setCreating(false)} />
    </>
  )
}

function NewBillModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [appointmentId, setAppointmentId] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const appts = useQuery({
    queryKey: ['appointments', 'for-bill', patient?.id],
    queryFn: () => api.get<Paged<Appointment>>(`/appointments${qs({ patientId: patient!.id, pageSize: 20 })}`),
    enabled: !!patient,
    retry: false,
  })

  const close = () => { setPatient(null); setAppointmentId(''); setSubmitted(false); onClose() }
  const create = useMutation({
    mutationFn: () => api.post<Bill>('/bills', { patientId: patient!.id, appointmentId: appointmentId || null }),
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ['bills'] })
      toast.success('Bill created.')
      close()
      navigate(`/bills/${b.id}`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Modal open={open} title="New OPD bill" onClose={close} footer={
      <>
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button loading={create.isPending} onClick={() => { setSubmitted(true); if (patient) create.mutate() }}>Create bill</Button>
      </>
    }>
      <div className="space-y-4">
        <PatientPicker value={patient} onChange={(p) => { setPatient(p); setAppointmentId('') }} error={submitted && !patient ? 'Select a patient' : undefined} />
        {patient && appts.data && (
          <Select label="Link appointment (adds consultation fee)" value={appointmentId} onChange={(e) => setAppointmentId(e.target.value)}>
            <option value="">No appointment</option>
            {appts.data.items.filter((a) => a.status !== 'Cancelled').map((a) => <option key={a.id} value={a.id}>{formatDateTime(a.startAt)} · {a.doctorName}</option>)}
          </Select>
        )}
      </div>
    </Modal>
  )
}
