import { v4 as uuidv4 } from 'uuid'
import { db } from '../db/dexie'
import type { CartLine, Order, OrderItem } from '../db/types'
import { DEMO_BUSINESS_ID } from '../lib/constants'

export interface CreateOrderInput {
  tableNumber: string
  notes: string | null
  lines: CartLine[]
}

export async function createOrderLocally(input: CreateOrderInput): Promise<Order> {
  if (input.lines.length === 0) {
    throw new Error('El pedido debe tener al menos un ítem')
  }

  const now = new Date().toISOString()
  const orderId = uuidv4()

  const order: Order = {
    id: orderId,
    businessId: DEMO_BUSINESS_ID,
    tableNumber: input.tableNumber.trim(),
    notes: input.notes?.trim() || null,
    status: 'active',
    cancelledAt: null,
    createdAt: now,
    updatedAt: now,
    synced: false,
  }

  const orderItems: OrderItem[] = input.lines.map((line) => ({
    id: uuidv4(),
    orderId,
    menuItemId: line.menuItem.id,
    menuItemName: line.menuItem.name,
    quantity: line.quantity,
    unitPriceCents: line.menuItem.priceCents,
    createdAt: now,
    synced: false,
  }))

  await db.transaction('rw', db.orders, db.orderItems, async () => {
    await db.orders.add(order)
    await db.orderItems.bulkAdd(orderItems)
  })

  return order
}

export async function cancelOrderLocally(orderId: string): Promise<void> {
  const order = await db.orders.get(orderId)
  if (!order) {
    throw new Error('El pedido no existe')
  }
  if (order.status === 'cancelled') {
    return
  }

  const now = new Date().toISOString()
  await db.orders.update(orderId, {
    status: 'cancelled',
    cancelledAt: now,
    updatedAt: now,
    synced: false,
  })
}

export async function getRecentOrders(limit = 20): Promise<Order[]> {
  const orders = await db.orders.orderBy('createdAt').reverse().limit(limit).toArray()
  return orders
}

export async function countUnsyncedOrders(): Promise<number> {
  return db.orders.filter((order) => !order.synced).count()
}

export async function getOrderItemsForOrder(orderId: string): Promise<OrderItem[]> {
  return db.orderItems.where('orderId').equals(orderId).toArray()
}
