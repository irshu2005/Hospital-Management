import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Button, Input, Select, Textarea } from '../components/ui'
import { api, ApiError, errorMessage } from '../lib/api'
import { todayIso } from '../lib/format'
import type { Patient } from '../lib/types'

const phone = z.string().trim().regex(/^\+?[0-9][0-9\- ]{6,14}[0-9]$/, 'Enter a valid phone number')

const schema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(120).regex(/^[\p{L} .'-]+$/u, "Use letters, spaces, . ' and - only"),
  dob: z.string().min(1, 'Date of birth is required').refine((v) => v <= todayIso() && v >= '1900-01-01', 'Date of birth must be between 1900 and today'),
  gender: z.enum(['Male', 'Female', 'Other'], { message: 'Select a gender' }),
  phone,
  address: z.string().trim().min(1, 'Address is required').max(300),
  emergencyName: z.string().trim().min(1, 'Emergency contact name is required').max(120),
  emergencyPhone: phone,
})
type Form = z.infer<typeof schema>

const SERVER_FIELDS: Record<string, keyof Form> = { 'emergencyContact.name': 'emergencyName', 'emergencyContact.phone': 'emergencyPhone' }

export function PatientFormModal({ open, patient, onClose, onSaved }:
  { open: boolean; patient?: Patient; onClose: () => void; onSaved?: (p: Patient) => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    values: patient
      ? { fullName: patient.fullName, dob: patient.dob, gender: patient.gender, phone: patient.phone, address: patient.address,
          emergencyName: patient.emergencyContact.name, emergencyPhone: patient.emergencyContact.phone }
      : { fullName: '', dob: '', gender: '' as Form['gender'], phone: '', address: '', emergencyName: '', emergencyPhone: '' },
  })

  const save = useMutation({
    mutationFn: (v: Form) => {
      const body = { fullName: v.fullName, dob: v.dob, gender: v.gender, phone: v.phone, address: v.address,
        emergencyContact: { name: v.emergencyName, phone: v.emergencyPhone } }
      return patient ? api.put<Patient>(`/patients/${patient.id}`, body) : api.post<Patient>('/patients', body)
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['patients'] })
      qc.invalidateQueries({ queryKey: ['patient', p.id] })
      toast.success(patient ? 'Patient updated.' : `Patient registered with UHID ${p.uhid}.`)
      reset()
      onSaved?.(p)
      onClose()
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        for (const [key, messages] of Object.entries(e.fieldErrors)) {
          const field = SERVER_FIELDS[key] ?? (key as keyof Form)
          if (field in schema.shape) setError(field, { message: messages[0] })
        }
      }
      toast.error(errorMessage(e))
    },
  })

  return (
    <Modal open={open} title={patient ? `Edit ${patient.fullName}` : 'Register patient'} onClose={onClose} wide footer={
      <>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="patient-form" loading={save.isPending}>{patient ? 'Save changes' : 'Register'}</Button>
      </>
    }>
      <form id="patient-form" noValidate onSubmit={handleSubmit((v) => save.mutate(v))} className="grid gap-4 sm:grid-cols-2">
        {patient && <p className="text-sm text-slate-500 sm:col-span-2">UHID <span className="font-mono font-medium text-slate-700">{patient.uhid}</span></p>}
        <div className="sm:col-span-2"><Input label="Full name" required {...register('fullName')} error={errors.fullName?.message} /></div>
        <Input label="Date of birth" type="date" required max={todayIso()} {...register('dob')} error={errors.dob?.message} />
        <Select label="Gender" required {...register('gender')} error={errors.gender?.message}>
          <option value="">Select…</option>
          <option>Male</option><option>Female</option><option>Other</option>
        </Select>
        <Input label="Phone" type="tel" required {...register('phone')} error={errors.phone?.message} hint="Use demo numbers only" />
        <div className="sm:col-span-2"><Textarea label="Address" required {...register('address')} error={errors.address?.message} /></div>
        <Input label="Emergency contact name" required {...register('emergencyName')} error={errors.emergencyName?.message} />
        <Input label="Emergency contact phone" type="tel" required {...register('emergencyPhone')} error={errors.emergencyPhone?.message} />
      </form>
    </Modal>
  )
}
