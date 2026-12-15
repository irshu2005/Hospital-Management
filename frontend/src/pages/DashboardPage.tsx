import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Badge, Card, EmptyState, ErrorState, Input, Loading, PageHeader, Pagination, SearchBox, Select, Table, Td, Toolbar } from '../components/ui'
import { api, qs } from '../lib/api'
import { formatMoney, formatTime, humanize, todayIso } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import { APPOINTMENT_STATUSES, type Appointment, type DashboardSummary, type Paged } from '../lib/types'
import { BillList } from './BillsPage'

function Stat({ label, value, tone = 'text-slate-900', to }: { label: string; value: string | number; tone?: string; to?: string }) {
  const body = (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${tone}`}>{value}</p>
    </div>
  )
  return to ? <Link to={to} className="block rounded-xl">{body}</Link> : body
}

export function DashboardPage() {
  const { user, hasRole } = useAuth()
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<DashboardSummary>('/dashboard/summary') })

  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState message="Could not load the dashboard." onRetry={() => q.refetch()} />
  const d = q.data
  const isDoctor = hasRole('Doctor')

  return (
    <>
      <PageHeader title={`Welcome, ${user?.name}`} subtitle="Today's snapshot of the hospital" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Total patients" value={d.totalPatients} to="/patients" />
        <Stat label={isDoctor ? 'My appointments today' : "Today's appointments"} value={d.todaysAppointments} to="/appointments" />
        <Stat label="Occupied beds" value={d.occupiedBeds} tone="text-red-600" to="/beds" />
        <Stat label="Available beds" value={d.availableBeds} tone="text-emerald-600" to="/beds" />
        <Stat label="Active admissions" value={d.activeAdmissions} to="/admissions" />
        {!isDoctor && <Stat label={`Pending dues (${d.billsWithDues} bills)`} value={formatMoney(d.pendingDuesPaise)} tone="text-amber-700" />}
      </div>

      <div className="mt-6">
        {isDoctor ? <AppointmentList /> : (
          <>
            <h2 className="mb-3 text-base font-semibold text-slate-800">Outstanding dues</h2>
            <BillList duesOnly />
          </>
        )}
      </div>
    </>
  )
}

/** Doctors do not see billing, so their dashboard list is their own appointments (the API scopes it to them). */
function AppointmentList() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [date, setDate] = useState(todayIso())
  const [page, setPage] = useState(1)
  const term = useDebounced(search)
  const q = useQuery({
    queryKey: ['appointments', 'dashboard', term, status, date, page],
    queryFn: () => api.get<Paged<Appointment>>(`/appointments${qs({ search: term, status, date, page, pageSize: 10 })}`),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <h2 className="mb-3 text-base font-semibold text-slate-800">My appointments</h2>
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
        </Toolbar>
        {q.isLoading ? <Loading /> : q.error ? <ErrorState message="Could not load appointments." onRetry={() => q.refetch()} /> :
          q.data!.items.length === 0 ? <EmptyState title="No appointments found" message="Try another date or status." /> : (
            <>
              <Table head={['Time', 'Patient', 'Reason', 'Status', '']}>
                {q.data!.items.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <Td>{formatTime(a.startAt)}</Td>
                    <Td><Link to={`/patients/${a.patientId}`} className="font-medium text-brand-700 hover:underline">{a.patientName}</Link><div className="font-mono text-xs text-slate-500">{a.uhid}</div></Td>
                    <Td className="max-w-[16rem] truncate">{a.reason}</Td>
                    <Td><Badge value={a.status} /></Td>
                    <Td>{a.status !== 'Cancelled' && <Link to={`/appointments/${a.id}`} className="text-sm font-medium text-brand-700 hover:underline">{a.status === 'Completed' ? 'View' : 'Consult'}</Link>}</Td>
                  </tr>
                ))}
              </Table>
              <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
            </>
          )}
      </Card>
    </>
  )
}
