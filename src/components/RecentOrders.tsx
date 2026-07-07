import { useEffect, useState } from 'react'
import type { Order } from '../db/types'
import { formatPrice } from '../services/menuService'
import { getOrderItemsForOrder, getRecentOrders } from '../services/orderService'

interface RecentOrdersProps {
  refreshKey: number
}

export function RecentOrders({ refreshKey }: RecentOrdersProps) {
  const [orders, setOrders] = useState<Order[]>([])
  const [totalsByOrder, setTotalsByOrder] = useState<Record<string, number>>({})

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
      <ul className="orders-list">
        {orders.map((order) => (
          <li key={order.id} className="order-row">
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
              <span className={`badge ${order.synced ? 'badge--ok' : 'badge--pending'}`}>
                {order.synced ? 'Sincronizado' : 'Pendiente'}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
