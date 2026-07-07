import { useState } from 'react'
import type { CartLine } from '../db/types'
import { formatPrice } from '../services/menuService'
import { createOrderLocally } from '../services/orderService'

interface OrderPanelProps {
  cartLines: CartLine[]
  onOrderCreated: () => void
}

export function OrderPanel({ cartLines, onOrderCreated }: OrderPanelProps) {
  const [tableNumber, setTableNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const cartTotalCents = cartLines.reduce(
    (total, line) => total + line.menuItem.priceCents * line.quantity,
    0,
  )

  async function handleSubmitOrder(event: React.FormEvent) {
    event.preventDefault()
    setSubmitError(null)

    if (cartLines.length === 0) {
      setSubmitError('Agrega al menos un ítem al pedido')
      return
    }

    if (!tableNumber.trim()) {
      setSubmitError('Indica el número de mesa')
      return
    }

    setIsSubmitting(true)
    try {
      await createOrderLocally({
        tableNumber,
        notes: notes.trim() || null,
        lines: cartLines,
      })
      setTableNumber('')
      setNotes('')
      onOrderCreated()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'No se pudo crear el pedido')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="panel order-panel">
      <h2>Nuevo pedido</h2>

      <form className="order-form" onSubmit={handleSubmitOrder}>
        <label className="field">
          <span>Mesa</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="Ej. 5"
            value={tableNumber}
            onChange={(event) => setTableNumber(event.target.value)}
          />
        </label>

        <label className="field">
          <span>Nota (opcional)</span>
          <input
            type="text"
            placeholder="Ej. sin cebolla"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>

        <div className="cart-summary">
          <h3>Carrito ({cartLines.length})</h3>
          {cartLines.length === 0 ? (
            <p className="muted">Toca + en un ítem del menú para agregarlo.</p>
          ) : (
            <ul className="cart-list">
              {cartLines.map((line) => (
                <li key={line.menuItem.id} className="cart-line">
                  <span>
                    {line.quantity}× {line.menuItem.name}
                  </span>
                  <strong>{formatPrice(line.menuItem.priceCents * line.quantity)}</strong>
                </li>
              ))}
            </ul>
          )}
          <p className="cart-total">
            Total: <strong>{formatPrice(cartTotalCents)}</strong>
          </p>
        </div>

        {submitError && <p className="form-error">{submitError}</p>}

        <button type="submit" className="primary-button" disabled={isSubmitting}>
          {isSubmitting ? 'Guardando…' : 'Confirmar pedido (local)'}
        </button>
      </form>
    </section>
  )
}
