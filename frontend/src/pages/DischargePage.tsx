import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
import { useAuth } from '../auth/AuthContext'
import { BillTotals } from '../components/BillSummary'
import { ConfirmDialog } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Badge, Button, Card, Detail, EmptyState, ErrorState, Input, Loading, PageHeader, Table, Td, Textarea } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { formatDateTime, formatMoney, localInputToIso, nowLocalInput } from '../lib/format'
import type { Discharge, DischargePreview, PatientHistory } from '../lib/types'

const schema = z.object({
  dischargeAt: z.string().min(1, 'Discharge date & time is required').refine((v) => v <= nowLocalInput(), 'Cannot be in the future'),
  diagnosis: z.string().trim().min(1, 'Final diagnosis is required').max(1000),
  summary: z.string().trim().min(1, 'Discharge summary is required').max(4000),
  advice: z.string().max(2000),
  followUp: z.string().max(500),
})
type Form = z.infer<typeof schema>

export function DischargePage() {
  const { id = '' } = useParams()
  const preview = useQuery({ queryKey: ['discharge-preview', id], queryFn: () => api.get<DischargePreview>(`/admissions/${id}/discharge-preview`) })
  const patientId = preview.data?.admission.patientId
  const discharged = preview.data?.admission.status === 'Discharged'
  const history = useQuery({
    queryKey: ['patient', patientId],
    queryFn: () => api.get<PatientHistory>(`/patients/${patientId}/history`),
    enabled: !!patientId && discharged,
  })

  if (preview.isLoading) return <Loading />
  if (preview.error || !preview.data) return <ErrorState message="Admission not found or could not be loaded." onRetry={() => preview.refetch()} />
  const { admission: a, bill, stayDays } = preview.data
  const record = history.data?.discharges.find((d) => d.admissionId === a.id)

  return (
    <>
      <PageHeader title={discharged ? 'Discharge summary' : 'Discharge patient'}
        subtitle={<Link to={`/patients/${a.patientId}`} className="text-brand-700 hover:underline">{a.patientName} · {a.uhid}</Link>}
        actions={<Link to="/admissions"><Button variant="secondary">← Admissions</Button></Link>} />

      <Card className="mb-6">
        <dl className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <Detail label="Bed">{a.bedLabel}</Detail>
          <Detail label="Attending doctor">{a.doctorName}</Detail>
          <Detail label="Admitted">{formatDateTime(a.admissionAt)}</Detail>
          <Detail label="Length of stay">{stayDays} day{stayDays === 1 ? '' : 's'}</Detail>
          <Detail label="Status"><Badge value={a.status} /></Detail>
        </dl>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <FinalBillCard preview={preview.data} />
          {discharged
            ? (history.isLoading ? <Loading /> : record ? <DischargeRecord d={record} /> : <Card><EmptyState title="Discharge record not available" /></Card>)
            : <DischargeForm preview={preview.data} />}
        </div>
        <Card title="Final bill & balance"><div className="flex justify-end p-4"><BillTotals bill={bill} /></div></Card>
      </div>
    </>
  )
}

function FinalBillCard({ preview }: { preview: DischargePreview }) {
  const { hasRole } = useAuth()
  const { bill, admission } = preview
  return (
    <Card title="Final bill" actions={hasRole('Admin', 'Reception') && admission.status === 'Admitted' &&
      <Link to={`/bills/${bill.id}`}><Button variant="secondary">Add charges / record payment</Button></Link>}>
      {bill.items.length === 0 ? <EmptyState title="No charges on this bill" /> : (
        <Table head={['Category', 'Description', 'Qty', 'Unit price', 'Amount']}>
          {bill.items.map((i) => (
            <tr key={i.itemId}>
              <Td>{i.category}</Td>
              <Td className="whitespace-normal">{i.description}</Td>
              <Td className="tabular-nums">{i.qty}</Td>
              <Td className="tabular-nums">{formatMoney(i.unitPricePaise)}</Td>
              <Td className="font-medium tabular-nums">{formatMoney(i.amountPaise)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  )
}

function DischargeForm({ preview }: { preview: DischargePreview }) {
  const { hasRole } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const { admission: a, bill } = preview
  const hasDues = bill.balancePaise > 0
  const isAdmin = hasRole('Admin')
  const [pending, setPending] = useState<{ values: Form; override: boolean } | null>(null)

  const { register, handleSubmit, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { dischargeAt: nowLocalInput(), diagnosis: '', summary: '', advice: '', followUp: '' },
  })

  const discharge = useMutation({
    mutationFn: ({ values, override, reason }: { values: Form; override: boolean; reason?: string }) =>
      api.post<Discharge>(`/admissions/${a.id}/discharge`, {
        dischargeAt: localInputToIso(values.dischargeAt), diagnosis: values.diagnosis.trim(), summary: values.summary.trim(),
        advice: values.advice.trim() || null, followUp: values.followUp.trim() || null, override, overrideReason: reason ?? null,
      }),
    onSuccess: (d) => {
      for (const key of ['discharge-preview', 'admissions', 'beds', 'wards', 'patients', 'dashboard', 'bills']) qc.invalidateQueries({ queryKey: [key] })
      qc.invalidateQueries({ queryKey: ['patient', a.patientId] })
      toast.success(d.overrideUsed
        ? `Discharged with Admin override (${formatMoney(d.finalBalancePaise)} outstanding). Bed ${a.bedLabel} is now Available.`
        : `${a.patientName} discharged. Bed ${a.bedLabel} is now Available.`)
      setPending(null)
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      qc.invalidateQueries({ queryKey: ['discharge-preview', a.id] })
      setPending(null)
    },
  })

  const confirm = (override: boolean) => handleSubmit((values) => setPending({ values, override }))()

  return (
    <Card title="Discharge details">
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (!hasDues) confirm(false) }} className="space-y-4 p-4">
        {hasDues && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <p className="font-medium">Discharge is blocked: outstanding balance {formatMoney(bill.balancePaise)}.</p>
            <p className="mt-1">Settle the bill first{isAdmin ? ', or use an Admin override with a documented reason (recorded in the audit log).' : '. Only an Admin can override.'}</p>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Discharge date & time (IST)" type="datetime-local" required max={nowLocalInput()} {...register('dischargeAt')} error={errors.dischargeAt?.message} />
          <Input label="Follow-up" placeholder="e.g. Review in 1 week" {...register('followUp')} error={errors.followUp?.message} />
          <div className="sm:col-span-2"><Textarea label="Final diagnosis" required {...register('diagnosis')} error={errors.diagnosis?.message} /></div>
          <div className="sm:col-span-2"><Textarea label="Discharge summary" required rows={4} {...register('summary')} error={errors.summary?.message} /></div>
          <div className="sm:col-span-2"><Textarea label="Advice" {...register('advice')} error={errors.advice?.message} /></div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {hasDues && isAdmin && <Button variant="danger" onClick={() => confirm(true)}>Discharge with Admin override…</Button>}
          <Button type="submit" disabled={hasDues}>Complete discharge</Button>
        </div>
      </form>

      <ConfirmDialog open={!!pending && !pending.override} title="Complete discharge" confirmLabel="Discharge patient"
        message={<>Discharge {a.patientName}? The admission will be closed and bed {a.bedLabel} released to Available. This cannot be undone.</>}
        loading={discharge.isPending} onClose={() => setPending(null)}
        onConfirm={() => pending && discharge.mutate({ values: pending.values, override: false })} />
      <ConfirmDialog open={!!pending?.override} danger title="Admin override: discharge with dues" confirmLabel="Override and discharge"
        reasonLabel="Override reason (required, audited)"
        message={<>{a.patientName} still owes <strong>{formatMoney(bill.balancePaise)}</strong>. The balance stays on the bill and this override is recorded with your name and reason.</>}
        loading={discharge.isPending} onClose={() => setPending(null)}
        onConfirm={(reason) => pending && discharge.mutate({ values: pending.values, override: true, reason })} />
    </Card>
  )
}

function DischargeRecord({ d }: { d: Discharge }) {
  return (
    <Card title="Discharge record">
      <dl className="grid gap-4 p-4 sm:grid-cols-2">
        <Detail label="Discharged">{formatDateTime(d.dischargeAt)}</Detail>
        <Detail label="Balance at discharge">{formatMoney(d.finalBalancePaise)}</Detail>
        <div className="sm:col-span-2"><Detail label="Final diagnosis">{d.diagnosis}</Detail></div>
        <div className="sm:col-span-2"><Detail label="Summary">{d.summary}</Detail></div>
        <Detail label="Advice">{d.advice}</Detail>
        <Detail label="Follow-up">{d.followUp}</Detail>
        {d.overrideUsed && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 sm:col-span-2">
            <Detail label="Admin override reason">{d.overrideReason}</Detail>
          </div>
        )}
      </dl>
    </Card>
  )
}
