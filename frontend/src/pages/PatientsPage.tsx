import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Badge, Button, Card, EmptyState, ErrorState, Loading, PageHeader, Pagination, SearchBox, Table, Td, Toolbar } from '../components/ui'
import { api, qs } from '../lib/api'
import { formatDate } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Paged, Patient } from '../lib/types'
import { PatientFormModal } from './PatientForm'

export function PatientsPage() {
  const { hasRole } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const term = useDebounced(search)

  const q = useQuery({
    queryKey: ['patients', term, page],
    queryFn: () => api.get<Paged<Patient>>(`/patients${qs({ search: term, page, pageSize: 15 })}`),
    placeholderData: keepPreviousData,
  })
  const canWrite = hasRole('Admin', 'Reception')

  return (
    <>
      <PageHeader title="Patients" subtitle="Search by name, UHID or phone"
        actions={canWrite && <Button onClick={() => setCreating(true)}>+ Register patient</Button>} />
      <Card>
        <Toolbar><SearchBox value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search patients…" /></Toolbar>
        {q.isLoading ? <Loading /> : q.error ? <ErrorState message="Could not load patients." onRetry={() => q.refetch()} /> :
          q.data!.items.length === 0 ? (
            <EmptyState title={term ? 'No matching patients' : 'No patients yet'} message={term ? 'Try a different name, UHID or phone.' : undefined}
              action={canWrite && <Button onClick={() => setCreating(true)}>Register patient</Button>} />
          ) : (
            <>
              <Table head={['UHID', 'Name', 'Age, date of birth, gender', 'Phone', 'Registered', 'Status']}>
                {q.data!.items.map((p) => (
                  <tr key={p.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/patients/${p.id}`)}>
                    <Td className="font-mono text-xs">{p.uhid}</Td>
                    <Td><Link to={`/patients/${p.id}`} className="font-medium text-brand-700 hover:underline" onClick={(e) => e.stopPropagation()}>{p.fullName}</Link></Td>
                    <Td>{p.age} y · {formatDate(p.dob)} · {p.gender}</Td>
                    <Td>{p.phone}</Td>
                    <Td>{formatDate(p.createdAt)}</Td>
                    <Td>{p.isAdmitted ? <Badge value="Admitted" /> : <Badge value="Outpatient" />}</Td>
                  </tr>
                ))}
              </Table>
              <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
            </>
          )}
      </Card>
      <PatientFormModal open={creating} onClose={() => setCreating(false)} onSaved={(p) => navigate(`/patients/${p.id}`)} />
    </>
  )
}
