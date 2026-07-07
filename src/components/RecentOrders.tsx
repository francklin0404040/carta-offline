import { useEffect, useState } from 'react'
import type { Order } from '../db/types'
import { formatPrice } from '../services/menuService'
import { cancelOrderLocally, getOrderItemsForOrder, getRecentOrders } from '../services/orderService'

interface RecentOrdersProps {
  refreshKey: number
  onOrderCancelled: () => void
}

export function RecentOrders({ refreshKey, onOrderCancelled }: RecentOrdersProps) {
  const [orders, setOrders] = useState<Order[]>([])
  const [totalsByOrder, setTotalsByOrder] = useState<Record<string, number>>({})
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function loadOrders() {
      const recent = await getRecentOrders()
      if (cancelled) return

      const totalsEntries = await Promise.all(
        recent.map(async (order) => {
          const items = await getOrderItemsForOrder(order.id)
          const total = items.reduce(
            (sum, item) => sum + item.unitPriceCents * item.quantity,
            0,
          )
          return [order.id, total] as const
        }),
      )

      if (cancelled) return

      setOrders(recent)
      setTotalsByOrder(Object.fromEntries(totalsEntries))
    }

    void loadOrders()

    return () => {
      cancelled = true
    }
  }, [refreshKey])

  async function handleCancelOrder(orderId: string) {
    setCancelError(null)
    setCancellingId(orderId)
    try {
      await cancelOrderLocally(orderId)
      onOrderCancelled()
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : 'No se pudo cancelar el pedido')
    } finally {
      setCancellingId(null)
    }
  }

  if (orders.length === 0) {
    return (
      <section className="panel">
        <h2>Pedidos recientes</h2>
        <p className="muted">Aún no hay pedidos. Crea uno arriba.</p>
      </section>
    )
  }

  return (
    <section className="panel">
      <h2>Pedidos recientes</h2>
      {cancelError && <p className="form-error">{cancelError}</p>}
      <ul className="orders-list">
        {orders.map((order) => {
          const isCancelled = order.status === 'cancelled'
          return (
            <li key={order.id} className={`order-row ${isCancelled ? 'order-row--cancelled' : ''}`}>
              <div>
                <strong>Mesa {order.tableNumber}</strong>
                {order.notes && <p className="muted">{order.notes}</p>}
                <p className="order-meta">
                  {new Intl.DateTimeFormat('es-CO', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  }).format(new Date(order.createdAt))}
                </p>
              </div>
              <div className="order-row__aside">
                <strong>{formatPrice(totalsByOrder[order.id] ?? 0)}</strong>
                <span
                  className={`badge ${
                    isCancelled ? 'badge--cancelled' : order.synced ? 'badge--ok' : 'badge--pending'
                  }`}
                >
                  {isCancelled ? 'Cancelado' : order.synced ? 'Sincronizado' : 'Pendiente'}
                </span>
                {!isCancelled && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => handleCancelOrder(order.id)}
                    disabled={cancellingId === order.id}
                  >
                    {cancellingId === order.id ? 'Cancelando…' : 'Cancelar'}
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
