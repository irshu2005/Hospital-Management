import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Textarea } from './ui'

export function Modal({ open, title, onClose, children, footer, wide }:
  { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      aria-labelledby="modal-title"
      className={`m-auto w-[calc(100%-1.5rem)] ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl p-0 shadow-xl backdrop:bg-slate-900/40`}
    >
      {open && (
        <div className="flex max-h-[90vh] flex-col">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 id="modal-title" className="text-base font-semibold text-slate-900">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">✕</button>
          </header>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}

/** Confirmation for final or destructive actions. When reasonLabel is set, a non-empty reason is required. */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', danger, loading, reasonLabel, onConfirm, onClose }: {
  open: boolean; title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean
  reasonLabel?: string; onConfirm: (reason: string) => void; onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const needsReason = !!reasonLabel
  const reasonError = needsReason && touched && !reason.trim() ? 'A reason is required.' : undefined

  const close = () => { setReason(''); setTouched(false); onClose() }

  return (
    <Modal open={open} title={title} onClose={close} footer={
      <>
        <Button variant="secondary" onClick={close} disabled={loading}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={() => {
          setTouched(true)
          if (needsReason && !reason.trim()) return
          onConfirm(reason.trim())
        }}>{confirmLabel}</Button>
      </>
    }>
      <div className="space-y-4 text-sm text-slate-600">
        <div>{message}</div>
        {needsReason && (
          <Textarea label={reasonLabel!} required value={reason} maxLength={500} error={reasonError}
            onChange={(e) => setReason(e.target.value)} onBlur={() => setTouched(true)} />
        )}
      </div>
    </Modal>
  )
}
