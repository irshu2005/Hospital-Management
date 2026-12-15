import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useFieldArray, useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
import { useAuth } from '../auth/AuthContext'
import { useToast } from '../components/Toast'
import { Badge, Button, Card, Detail, ErrorState, Input, Loading, PageHeader, Textarea } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { formatDateTime } from '../lib/format'
import type { Appointment, Consultation } from '../lib/types'

const schema = z.object({
  symptoms: z.string().trim().min(1, 'Symptoms are required').max(2000),
  diagnosis: z.string().trim().min(1, 'Diagnosis is required').max(1000),
  notes: z.string().max(4000),
  advice: z.string().max(2000),
  prescription: z.array(z.object({
    medicine: z.string().trim().min(1, 'Required').max(120),
    dose: z.string().trim().min(1, 'Required').max(60),
    frequency: z.string().trim().min(1, 'Required').max(60),
    days: z.string().regex(/^\d{1,3}$/, '1-365').refine((v) => Number(v) >= 1 && Number(v) <= 365, '1-365'),
  })).max(30),
})
type Form = z.infer<typeof schema>

export function ConsultationPage() {
  const { id = '' } = useParams()
  const appt = useQuery({ queryKey: ['appointment', id], queryFn: () => api.get<Appointment>(`/appointments/${id}`) })
  const consult = useQuery({ queryKey: ['consultation', id], queryFn: async () => (await api.get<Consultation | undefined>(`/appointments/${id}/consultation`)) ?? null, enabled: appt.isSuccess })

  if (appt.isLoading || consult.isLoading) return <Loading />
  if (appt.error || !appt.data) return <ErrorState message="Appointment not found." />
  return <ConsultationView appt={appt.data} existing={consult.data ?? undefined} />
}

function ConsultationView({ appt, existing }: { appt: Appointment; existing?: Consultation }) {
  const { hasRole } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const canEdit = hasRole('Doctor') && appt.status !== 'Cancelled'

  const { register, control, handleSubmit, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      symptoms: existing?.symptoms ?? '', diagnosis: existing?.diagnosis ?? '', notes: existing?.notes ?? '', advice: existing?.advice ?? '',
      prescription: existing?.prescription.map((p) => ({ ...p, days: String(p.days) })) ?? [],
    },
  })
  const rx = useFieldArray({ control, name: 'prescription' })

  const save = useMutation({
    mutationFn: (v: Form) => api.put<Consultation>(`/appointments/${appt.id}/consultation`, {
      ...v, prescription: v.prescription.map((p) => ({ ...p, days: Number(p.days) })),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['appointment', appt.id] })
      qc.invalidateQueries({ queryKey: ['consultation', appt.id] })
      qc.invalidateQueries({ queryKey: ['appointments'] })
      qc.invalidateQueries({ queryKey: ['patient', appt.patientId] })
      toast.success('Consultation saved. Visit marked Completed.')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <>
      <PageHeader title="Consultation" subtitle={<Link to={`/patients/${appt.patientId}`} className="text-brand-700 hover:underline">{appt.patientName} · {appt.uhid}</Link>}
        actions={<Link to="/appointments"><Button variant="secondary">← {hasRole('Doctor') ? 'My appointments' : 'Appointments'}</Button></Link>} />
      <Card className="mb-6">
        <dl className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <Detail label="Date & time">{formatDateTime(appt.startAt)}</Detail>
          <Detail label="Doctor">{appt.doctorName}</Detail>
          <Detail label="Department">{appt.department}</Detail>
          <Detail label="Reason">{appt.reason}</Detail>
          <Detail label="Status"><Badge value={appt.status} /></Detail>
        </dl>
      </Card>

      {!canEdit && !existing ? (
        <Card><p className="p-4 text-sm text-slate-500">{appt.status === 'Cancelled' ? 'This appointment was cancelled.' : 'No consultation recorded yet. Only the assigned doctor can record it.'}</p></Card>
      ) : (
        <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <fieldset disabled={!canEdit} className="space-y-6">
            <Card title="Clinical notes">
              <div className="grid gap-4 p-4 lg:grid-cols-2">
                <Textarea label="Symptoms" required rows={4} {...register('symptoms')} error={errors.symptoms?.message} />
                <Textarea label="Diagnosis" required rows={4} {...register('diagnosis')} error={errors.diagnosis?.message} />
                <Textarea label="Visit notes" rows={4} {...register('notes')} error={errors.notes?.message} />
                <Textarea label="Advice" rows={4} {...register('advice')} error={errors.advice?.message} />
              </div>
            </Card>
            <Card title="Prescription" actions={canEdit && <Button variant="secondary" onClick={() => rx.append({ medicine: '', dose: '', frequency: '', days: '5' })}>+ Add medicine</Button>}>
              <div className="space-y-3 p-4">
                {rx.fields.length === 0 && <p className="text-sm text-slate-500">No medicines prescribed.</p>}
                {rx.fields.map((f, i) => (
                  <div key={f.id} className="grid items-end gap-3 rounded-lg border border-slate-100 p-3 sm:grid-cols-[2fr_1fr_1fr_6rem_auto]">
                    <Input label="Medicine" {...register(`prescription.${i}.medicine`)} error={errors.prescription?.[i]?.medicine?.message} />
                    <Input label="Dose" placeholder="500 mg" {...register(`prescription.${i}.dose`)} error={errors.prescription?.[i]?.dose?.message} />
                    <Input label="Frequency" placeholder="1-0-1" {...register(`prescription.${i}.frequency`)} error={errors.prescription?.[i]?.frequency?.message} />
                    <Input label="Days" inputMode="numeric" {...register(`prescription.${i}.days`)} error={errors.prescription?.[i]?.days?.message} />
                    {canEdit && <Button variant="ghost" className="text-red-600" onClick={() => rx.remove(i)} aria-label={`Remove medicine ${i + 1}`}>Remove</Button>}
                  </div>
                ))}
              </div>
            </Card>
          </fieldset>
          {canEdit && (
            <div className="mt-6 flex justify-end">
              <Button type="submit" loading={save.isPending}>{existing ? 'Update consultation' : 'Save & complete visit'}</Button>
            </div>
          )}
        </form>
      )}
    </>
  )
}
