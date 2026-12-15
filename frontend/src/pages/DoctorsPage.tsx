import { zodResolver } from '@hookform/resolvers/zod'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { z } from 'zod'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Badge, Button, Card, EmptyState, ErrorState, Input, Loading, PageHeader, Pagination, SearchBox, Select, Table, Td, Toolbar } from '../components/ui'
import { api, errorMessage, qs } from '../lib/api'
import { formatMoney, paiseToRupeesInput, rupeesToPaise } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import { DAYS, type Doctor, type Paged } from '../lib/types'

export function DoctorsPage() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Doctor | 'new' | null>(null)
  const term = useDebounced(search)
  const q = useQuery({
    queryKey: ['doctors', 'list', term, page],
    queryFn: () => api.get<Paged<Doctor>>(`/doctors${qs({ search: term, page, pageSize: 15 })}`),
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader title="Doctors" subtitle="Profiles, departments and weekly availability used for appointment slots"
        actions={<Button onClick={() => setEditing('new')}>+ Add doctor</Button>} />
      <Card>
        <Toolbar><SearchBox value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search by name, department or speciality…" /></Toolbar>
        {q.isLoading ? <Loading /> : q.error ? <ErrorState message="Could not load doctors." onRetry={() => q.refetch()} /> :
          q.data!.items.length === 0 ? (
            <EmptyState title={term ? 'No matching doctors' : 'No doctors yet'} action={<Button onClick={() => setEditing('new')}>Add doctor</Button>} />
          ) : (
            <>
              <Table head={['Name', 'Department', 'Speciality', 'Fee', 'Availability', 'Status', '']}>
                {q.data!.items.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <Td className="font-medium text-slate-900">{d.name}</Td>
                    <Td>{d.department}</Td>
                    <Td>{d.speciality}</Td>
                    <Td className="tabular-nums">{formatMoney(d.consultationFeePaise)}</Td>
                    <Td className="whitespace-normal text-xs text-slate-600">
                      {d.availability.length === 0 ? '—' : d.availability.map((a) => `${a.dayOfWeek.slice(0, 3)} ${a.startTime}-${a.endTime}`).join(', ')}
                    </Td>
                    <Td><Badge value={d.active ? 'Active' : 'Inactive'} /></Td>
                    <Td><Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setEditing(d)}>Edit</Button></Td>
                  </tr>
                ))}
              </Table>
              <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
            </>
          )}
      </Card>
      {editing && <DoctorFormModal doctor={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm')
const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  department: z.string().trim().min(1, 'Department is required').max(80),
  speciality: z.string().trim().min(1, 'Speciality is required').max(80),
  fee: z.string().refine((v) => rupeesToPaise(v) !== null, 'Enter a valid amount in ₹'),
  active: z.boolean(),
  availability: z.array(z.object({
    dayOfWeek: z.enum(DAYS),
    startTime: time,
    endTime: time,
    slotMinutes: z.string().refine((v) => /^\d{1,3}$/.test(v) && Number(v) >= 5 && Number(v) <= 120, '5-120'),
  }).refine((a) => a.startTime < a.endTime, { message: 'End must be after start', path: ['endTime'] })).max(30),
})
type Form = z.infer<typeof schema>

function DoctorFormModal({ doctor, onClose }: { doctor?: Doctor; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { register, control, handleSubmit, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: doctor
      ? { name: doctor.name, department: doctor.department, speciality: doctor.speciality, fee: paiseToRupeesInput(doctor.consultationFeePaise),
          active: doctor.active, availability: doctor.availability.map((a) => ({ ...a, slotMinutes: String(a.slotMinutes) })) }
      : { name: '', department: '', speciality: '', fee: '', active: true,
          availability: [{ dayOfWeek: 'Monday', startTime: '09:00', endTime: '13:00', slotMinutes: '15' }] },
  })
  const slots = useFieldArray({ control, name: 'availability' })

  const save = useMutation({
    mutationFn: (v: Form) => {
      const body = {
        name: v.name, department: v.department, speciality: v.speciality, consultationFeePaise: rupeesToPaise(v.fee), active: v.active,
        availability: v.availability.map((a) => ({ ...a, slotMinutes: Number(a.slotMinutes) })),
      }
      return doctor ? api.put<Doctor>(`/doctors/${doctor.id}`, body) : api.post<Doctor>('/doctors', body)
    },
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ['doctors'] })
      toast.success(doctor ? `${d.name} updated.` : `${d.name} added.`)
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Modal open title={doctor ? `Edit ${doctor.name}` : 'Add doctor'} onClose={onClose} wide footer={
      <>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="doctor-form" loading={save.isPending}>{doctor ? 'Save changes' : 'Add doctor'}</Button>
      </>
    }>
      <form id="doctor-form" noValidate onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Input label="Name" required placeholder="Dr. …" {...register('name')} error={errors.name?.message} /></div>
          <Input label="Department" required {...register('department')} error={errors.department?.message} />
          <Input label="Speciality" required {...register('speciality')} error={errors.speciality?.message} />
          <Input label="Consultation fee (₹)" required inputMode="decimal" {...register('fee')} error={errors.fee?.message} />
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" {...register('active')} /> Accepting appointments
          </label>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">Weekly availability</h3>
            <Button variant="secondary" onClick={() => slots.append({ dayOfWeek: 'Monday', startTime: '09:00', endTime: '13:00', slotMinutes: '15' })}>+ Add block</Button>
          </div>
          {slots.fields.length === 0 && <p className="text-sm text-slate-500">No availability: the doctor will have no bookable slots.</p>}
          <div className="space-y-2">
            {slots.fields.map((f, i) => {
              const e = errors.availability?.[i]
              return (
                <div key={f.id} className="grid items-start gap-2 rounded-lg border border-slate-100 p-2 sm:grid-cols-[1fr_7rem_7rem_6rem_auto]">
                  <Select label="Day" {...register(`availability.${i}.dayOfWeek`)}>{DAYS.map((d) => <option key={d}>{d}</option>)}</Select>
                  <Input label="Start" type="time" {...register(`availability.${i}.startTime`)} error={e?.startTime?.message} />
                  <Input label="End" type="time" {...register(`availability.${i}.endTime`)} error={e?.endTime?.message} />
                  <Input label="Slot (min)" inputMode="numeric" {...register(`availability.${i}.slotMinutes`)} error={e?.slotMinutes?.message} />
                  <div className="sm:pt-6"><Button variant="ghost" className="text-red-600" onClick={() => slots.remove(i)} aria-label={`Remove availability block ${i + 1}`}>Remove</Button></div>
                </div>
              )
            })}
          </div>
        </div>
      </form>
    </Modal>
  )
}
