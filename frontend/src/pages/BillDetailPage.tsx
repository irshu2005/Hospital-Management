import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { BillTotals } from '../components/BillSummary'
import { ConfirmDialog } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Button, Card, EmptyState, ErrorState, Input, Loading, PageHeader, Select, Table, Td } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { formatDateTime, formatMoney, paiseToRupeesInput, rupeesToPaise } from '../lib/format'
import { BILL_CATEGORIES, type Bill, type BillItem, type Payment } from '../lib/types'

export function BillDetailPage() {
  const { id = '' } = useParams()
  const { hasRole } = useAuth()
  const bill = useQuery({ queryKey: ['bill', id], queryFn: () => api.get<Bill>(`/bills/${id}`) })
  const payments = useQuery({ queryKey: ['payments', id], queryFn: () => api.get<Payment[]>(`/bills/${id}/payments`) })

  if (bill.isLoading) return <Loading />
  if (bill.error || !bill.data) return <ErrorState message="Bill not found." onRetry={() => bill.refetch()} />
  const b = bill.data
  const canEdit = hasRole('Admin', 'Reception')

  return (
    <>
      <PageHeader title={`${b.admissionId ? 'IPD' : 'OPD'} bill`}
        subtitle={<Link to={`/patients/${b.patientId}`} className="text-brand-700 hover:underline">{b.patientName} · {b.uhid}</Link>}
        actions={b.admissionId && <Link to={`/admissions/${b.admissionId}/discharge`}><Button variant="secondary">Go to discharge</Button></Link>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <ItemsCard bill={b} canEdit={canEdit} />
          {canEdit && <AddItemCard billId={b.id} />}
        </div>
        <div className="space-y-6">
          <Card title="Totals"><div className="flex justify-end p-4"><BillTotals bill={b} /></div></Card>
          {canEdit && <AdjustmentsCard bill={b} />}
          {canEdit && b.balancePaise > 0 && <PaymentCard bill={b} />}
          <Card title="Payments">
            {payments.isLoading ? <Loading /> : (payments.data?.length ?? 0) === 0 ? <EmptyState title="No payments yet" /> : (
              <ul className="divide-y divide-slate-100">
                {payments.data!.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-4 py-3 text-sm">
                    <div><p className="font-medium">{formatMoney(p.amountPaise)} · {p.mode}</p><p className="text-xs text-slate-500">{formatDateTime(p.paidAt)}{p.reference && ` · ${p.reference}`}{p.receivedByName && ` · ${p.receivedByName}`}</p></div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}

function useBillUpdate(billId: string) {
  const qc = useQueryClient()
  return (b: Bill) => {
    qc.setQueryData(['bill', billId], b)
    qc.invalidateQueries({ queryKey: ['bills'] })
    qc.invalidateQueries({ queryKey: ['payments', billId] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
    qc.invalidateQueries({ queryKey: ['patient', b.patientId] })
    if (b.admissionId) qc.invalidateQueries({ queryKey: ['discharge-preview', b.admissionId] })
  }
}

function ItemsCard({ bill, canEdit }: { bill: Bill; canEdit: boolean }) {
  const toast = useToast()
  const onUpdated = useBillUpdate(bill.id)
  const [removing, setRemoving] = useState<BillItem | null>(null)
  const remove = useMutation({
    mutationFn: (itemId: string) => api.del<Bill>(`/bills/${bill.id}/items/${itemId}`),
    onSuccess: (b) => { onUpdated(b); toast.success('Item removed.'); setRemoving(null) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const roomCharges = useMutation({
    mutationFn: () => api.post<Bill>(`/admissions/${bill.admissionId}/post-room-charges`),
    onSuccess: (b) => { onUpdated(b); toast.success('Room charges posted.') },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Card title="Bill items" actions={canEdit && bill.admissionId && <Button variant="secondary" loading={roomCharges.isPending} onClick={() => roomCharges.mutate()}>Post room charges</Button>}>
      {bill.items.length === 0 ? <EmptyState title="No items yet" message={bill.admissionId ? 'Post room charges and add other charges below.' : 'Add charges below.'} /> : (
        <Table head={['Category', 'Description', 'Qty', 'Unit price', 'Amount', '']}>
          {bill.items.map((i) => (
            <tr key={i.itemId}>
              <Td>{i.category}</Td>
              <Td className="whitespace-normal">{i.description}{i.systemPosted && <span className="ml-2 text-xs text-slate-400">(auto)</span>}</Td>
              <Td className="tabular-nums">{i.qty}</Td>
              <Td className="tabular-nums">{formatMoney(i.unitPricePaise)}</Td>
              <Td className="font-medium tabular-nums">{formatMoney(i.amountPaise)}</Td>
              <Td>{canEdit && !i.systemPosted && <Button variant="ghost" className="!px-2 !py-1 text-xs text-red-600" onClick={() => setRemoving(i)}>Remove</Button>}</Td>
            </tr>
          ))}
        </Table>
      )}
      <ConfirmDialog open={!!removing} danger title="Remove bill item" confirmLabel="Remove"
        message={removing && <>Remove “{removing.description}” ({formatMoney(removing.amountPaise)}) from this bill? This is recorded in the audit log.</>}
        loading={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.itemId)} />
    </Card>
  )
}

function AddItemCard({ billId }: { billId: string }) {
  const toast = useToast()
  const onUpdated = useBillUpdate(billId)
  const [category, setCategory] = useState('Consultation')
  const [description, setDescription] = useState('')
  const [qty, setQty] = useState('1')
  const [price, setPrice] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const pricePaise = rupeesToPaise(price)
  const qtyNum = /^\d{1,4}$/.test(qty) ? Number(qty) : NaN
  const errors = {
    description: !description.trim() ? 'Description is required' : undefined,
    qty: !(qtyNum >= 1 && qtyNum <= 1000) ? 'Quantity must be 1-1000' : undefined,
    price: pricePaise === null || pricePaise <= 0 ? 'Enter a valid amount in ₹' : undefined,
  }
  const valid = !Object.values(errors).some(Boolean)

  const add = useMutation({
    mutationFn: () => api.post<Bill>(`/bills/${billId}/items`, { category, description: description.trim(), qty: qtyNum, unitPricePaise: pricePaise }),
    onSuccess: (b) => { onUpdated(b); toast.success('Item added.'); setDescription(''); setQty('1'); setPrice(''); setSubmitted(false) },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Card title="Add charge">
      <form noValidate className="grid items-start gap-3 p-4 sm:grid-cols-[10rem_1fr_6rem_9rem_auto]" onSubmit={(e) => { e.preventDefault(); setSubmitted(true); if (valid) add.mutate() }}>
        <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          {BILL_CATEGORIES.filter((c) => c !== 'Room').map((c) => <option key={c}>{c}</option>)}
        </Select>
        <Input label="Description" required maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} error={submitted ? errors.description : undefined} />
        <Input label="Qty" required inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} error={submitted ? errors.qty : undefined} />
        <Input label="Unit price (₹)" required inputMode="decimal" placeholder="0.00" value={price} onChange={(e) => setPrice(e.target.value)} error={submitted ? errors.price : undefined} />
        <div className="sm:pt-6"><Button type="submit" loading={add.isPending}>Add</Button></div>
      </form>
    </Card>
  )
}

function AdjustmentsCard({ bill }: { bill: Bill }) {
  const toast = useToast()
  const onUpdated = useBillUpdate(bill.id)
  const [discount, setDiscount] = useState(paiseToRupeesInput(bill.discountPaise))
  const [tax, setTax] = useState(String(bill.taxPercent))
  const discountPaise = rupeesToPaise(discount)
  const taxNum = /^\d{1,2}(\.\d{1,2})?$/.test(tax) ? Number(tax) : NaN
  const errors = {
    discount: discountPaise === null ? 'Enter a valid amount' : discountPaise > bill.subtotalPaise ? 'Cannot exceed subtotal' : undefined,
    tax: !(taxNum >= 0 && taxNum <= 50) ? '0-50%' : undefined,
  }

  const save = useMutation({
    mutationFn: () => api.put<Bill>(`/bills/${bill.id}/adjustments`, { discountPaise, taxPercent: taxNum }),
    onSuccess: (b) => { onUpdated(b); toast.success('Discount and tax updated.') },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Card title="Discount & tax">
      <form noValidate className="grid grid-cols-2 gap-3 p-4" onSubmit={(e) => { e.preventDefault(); if (!errors.discount && !errors.tax) save.mutate() }}>
        <Input label="Discount (₹)" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} error={errors.discount} />
        <Input label="Tax %" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} error={errors.tax} />
        <div className="col-span-2 flex justify-end"><Button type="submit" variant="secondary" loading={save.isPending}>Apply</Button></div>
      </form>
    </Card>
  )
}

function PaymentCard({ bill }: { bill: Bill }) {
  const toast = useToast()
  const onUpdated = useBillUpdate(bill.id)
  const [amount, setAmount] = useState(paiseToRupeesInput(bill.balancePaise))
  const [mode, setMode] = useState('Cash')
  const [reference, setReference] = useState('')
  const amountPaise = rupeesToPaise(amount)
  const error = amountPaise === null || amountPaise <= 0 ? 'Enter an amount greater than zero'
    : amountPaise > bill.balancePaise ? `Cannot exceed balance of ${formatMoney(bill.balancePaise)}` : undefined

  const pay = useMutation({
    mutationFn: () => api.post<Bill>(`/bills/${bill.id}/payments`, { amountPaise, mode, reference: reference.trim() || null }),
    onSuccess: (b) => {
      onUpdated(b)
      toast.success(`Payment recorded. Balance ${formatMoney(b.balancePaise)}.`)
      setAmount(paiseToRupeesInput(b.balancePaise)); setReference('')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Card title="Record payment">
      <form noValidate className="space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); if (!error) pay.mutate() }}>
        <Input label="Amount (₹)" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={error} />
        <Select label="Payment mode" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option>Cash</option><option>Card</option><option value="UPI">UPI</option>
        </Select>
        <Input label="Reference (optional)" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Txn / receipt no." />
        <Button type="submit" className="w-full" loading={pay.isPending}>Record payment</Button>
      </form>
    </Card>
  )
}
