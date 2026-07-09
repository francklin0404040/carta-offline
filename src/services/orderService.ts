import { v4 as uuidv4 } from 'uuid'
import { db } from '../db/dexie'
import type { CartLine, KitchenStatus, Order, OrderItem } from '../db/types'
import { getCurrentBusinessId } from '../lib/session'

// Orden en que avanza un pedido en la cocina.
const KITCHEN_FLOW: KitchenStatus[] = ['new', 'preparing', 'ready', 'delivered']

export function nextKitchenStatus(current: KitchenStatus): KitchenStatus | null {
  const index = KITCHEN_FLOW.indexOf(current)
  if (index < 0 || index >= KITCHEN_FLOW.length - 1) {
    return null
  }
  return KITCHEN_FLOW[index + 1]
}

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
    businessId: getCurrentBusinessId(),
    tableNumber: input.tableNumber.trim(),
    notes: input.notes?.trim() || null,
    status: 'active',
    kitchenStatus: 'new',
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

// Avanza el pedido al siguiente estado de cocina (new -> preparing -> ready ->
// delivered). Es una mutación de estado, no de contenido: marca synced=false y
// refresca updatedAt para que el motor la empuje con last-write-wins.
export async function advanceKitchenStatus(orderId: string): Promise<void> {
  const order = await db.orders.get(orderId)
  if (!order) {
    throw new Error('El pedido no existe')
  }

  const next = nextKitchenStatus(order.kitchenStatus)
  if (!next) {
    return
  }

  const now = new Date().toISOString()
  await db.orders.update(orderId, {
    kitchenStatus: next,
    updatedAt: now,
    synced: false,
  })
}

// Pedidos que la cocina debe preparar: activos y aún no entregados, del más
// antiguo al más nuevo (FIFO — se cocina primero lo que llegó primero).
export async function getActiveKitchenOrders(): Promise<Order[]> {
  const orders = await db.orders
    .filter((order) => order.status === 'active' && order.kitchenStatus !== 'delivered')
    .toArray()
  return orders.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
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
