import { useEffect, useRef } from 'react'

// Ventana emergente accesible (elemento <dialog>): Esc y clic afuera la cierran.
export default function Modal({ titulo, onCerrar, children, footer, busy = false, closeDisabled = false }) {
  const ref = useRef(null)
  const cannotClose = busy || closeDisabled
  const close = () => { if (!cannotClose) onCerrar() }
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    return () => { if (d?.open) d.close() }
  }, [])
  return (
    <dialog ref={ref} className="modal" aria-label={titulo} aria-busy={busy}
      onCancel={e => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onMouseDown={e => { if (e.target === ref.current) close() }}>
      <div className="modal-caja">
        <div className="modal-cabeza">
          <h2>{titulo}</h2>
          <button type="button" className="secundario modal-x" aria-label="Cerrar ventana" disabled={cannotClose} onClick={close}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer&&<div className="modal-footer">{footer}</div>}
      </div>
    </dialog>
  )
}

