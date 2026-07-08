import { useEffect, useState } from 'react'
import type { KitchenStatus, Order, OrderItem } from '../db/types'
import {
  advanceKitchenStatus,
  getActiveKitchenOrders,
  getOrderItemsForOrder,
  nextKitchenStatus,
} from '../services/orderService'

interface KitchenDisplayProps {
  refreshKey: number
  onOrderChanged: () => void
}

const STATUS_LABELS: Record<KitchenStatus, string> = {
  new: 'Nuevo',
  preparing: 'En preparación',
  ready: 'Listo',
  delivered: 'Entregado',
}

// Texto del botón según el estado actual: dice a qué estado avanza.
const ADVANCE_LABELS: Record<KitchenStatus, string> = {
  new: 'Empezar a preparar',
  preparing: 'Marcar listo',
  ready: 'Marcar entregado',
  delivered: '',
}

function minutesWaiting(createdAt: string): number {
  const millis = Date.now() - new Date(createdAt).getTime()
  return Math.max(0, Math.floor(millis / 60000))
}

export function KitchenDisplay({ refreshKey, onOrderChanged }: KitchenDisplayProps) {
  const [orders, setOrders] = useState<Order[]>([])
  const [itemsByOrder, setItemsByOrder] = useState<Record<string, OrderItem[]>>({})
  const [advancingId, setAdvancingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      const activeOrders = await getActiveKitchenOrders()
      const entries = await Promise.all(
        activeOrders.map(async (order) => {
          const items = await getOrderItemsForOrder(order.id)
          return [order.id, items] as const
        }),
      )
      if (cancelled) return

      setOrders(activeOrders)
      setItemsByOrder(Object.fromEntries(entries))
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [refreshKey])

  // Refresco periódico para que el "hace X min" avance aunque no haya sync.
  useEffect(() => {
    const timer = setInterval(() => {
      void getActiveKitchenOrders().then(setOrders)
    }, 30000)
    return () => clearInterval(timer)
  }, [])

  async function handleAdvance(orderId: string) {
    setError(null)
    setAdvancingId(orderId)
    try {
      await advanceKitchenStatus(orderId)
      onOrderChanged()
    } catch (advanceError) {
      setError(advanceError instanceof Error ? advanceError.message : 'No se pudo actualizar el pedido')
    } finally {
      setAdvancingId(null)
    }
  }

  if (orders.length === 0) {
    return (
      <section className="panel">
        <h2>Cocina</h2>
        <p className="muted">No hay pedidos por preparar. Los pedidos activos aparecerán aquí.</p>
      </section>
    )
  }

  return (
    <div className="kitchen">
      {orders.map((order) => {
        const items = itemsByOrder[order.id] ?? []
        const next = nextKitchenStatus(order.kitchenStatus)

        return (
          <section key={order.id} className={`panel kitchen-card kitchen-card--${order.kitchenStatus}`}>
            <div className="kitchen-card__header">
              <strong>Mesa {order.tableNumber}</strong>
              <span className={`badge kitchen-badge kitchen-badge--${order.kitchenStatus}`}>
                {STATUS_LABELS[order.kitchenStatus]}
              </span>
            </div>

            <p className="order-meta">hace {minutesWaiting(order.createdAt)} min</p>

            <ul className="kitchen-items">
              {items.map((item) => (
                <li key={item.id}>
                  <span className="kitchen-qty">{item.quantity}×</span> {item.menuItemName}
                </li>
              ))}
            </ul>

            {order.notes && <p className="kitchen-note">Nota: {order.notes}</p>}
            {!order.synced && <span className="badge badge--pending">Sin sincronizar</span>}

            {next && (
              <button
                type="button"
                className="primary-button"
                onClick={() => handleAdvance(order.id)}
                disabled={advancingId === order.id}
              >
                {advancingId === order.id ? 'Guardando…' : ADVANCE_LABELS[order.kitchenStatus]}
              </button>
            )}
          </section>
        )
      })}

      {error && <p className="form-error">{error}</p>}
    </div>
  )
}
