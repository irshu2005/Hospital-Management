import { formatMoney } from '../lib/format'
import type { Bill } from '../lib/types'
import { Badge } from './ui'

/** Totals block shared by the bill detail and discharge screens. All numbers come from the server. */
export function BillTotals({ bill }: { bill: Bill }) {
  const row = (label: string, value: string, strong?: boolean) => (
    <div className={`flex justify-between gap-6 py-1 ${strong ? 'text-base font-semibold text-slate-900' : 'text-sm text-slate-600'}`}>
      <span>{label}</span><span className="tabular-nums">{value}</span>
    </div>
  )
  return (
    <div className="w-full max-w-xs space-y-0.5">
      {row('Subtotal', formatMoney(bill.subtotalPaise))}
      {row('Discount', `− ${formatMoney(bill.discountPaise)}`)}
      {row(`Tax (${bill.taxPercent}%)`, formatMoney(bill.taxPaise))}
      <div className="border-t border-slate-200 pt-1">{row('Grand total', formatMoney(bill.totalPaise), true)}</div>
      {row('Paid', formatMoney(bill.paidPaise))}
      <div className={`flex items-center justify-between gap-6 rounded-lg px-3 py-2 ${bill.balancePaise > 0 ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
        <span className="text-sm font-medium">Balance due</span>
        <span className="text-lg font-semibold tabular-nums">{formatMoney(bill.balancePaise)}</span>
      </div>
      <div className="pt-1 text-right"><Badge value={bill.paymentStatus} /></div>
    </div>
  )
}
