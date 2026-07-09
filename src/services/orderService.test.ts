import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/dexie'
import type { CartLine, MenuItem } from '../db/types'
import {
  advanceKitchenStatus,
  cancelOrderLocally,
  countUnsyncedOrders,
  createOrderLocally,
  getActiveKitchenOrders,
  getOrderItemsForOrder,
  getRecentOrders,
  nextKitchenStatus,
} from './orderService'

function makeMenuItem(overrides: Partial<MenuItem> = {}): MenuItem {
  return {
    id: 'item-1',
    businessId: 'business-1',
    categoryId: 'category-1',
    name: 'Café americano',
    description: null,
    priceCents: 3500,
    imageUrl: null,
    isAvailable: true,
    sortOrder: 1,
    updatedAt: new Date().toISOString(),
    synced: true,
    ...overrides,
  }
}

function makeCartLine(overrides: Partial<CartLine> = {}): CartLine {
  return { menuItem: makeMenuItem(), quantity: 1, ...overrides }
}

beforeEach(async () => {
  await db.orders.clear()
  await db.orderItems.clear()
})

describe('nextKitchenStatus', () => {
  it('avanza en el orden new -> preparing -> ready -> delivered', () => {
    expect(nextKitchenStatus('new')).toBe('preparing')
    expect(nextKitchenStatus('preparing')).toBe('ready')
    expect(nextKitchenStatus('ready')).toBe('delivered')
  })

  it('devuelve null al llegar a delivered', () => {
    expect(nextKitchenStatus('delivered')).toBeNull()
  })
})

describe('createOrderLocally', () => {
  it('rechaza un pedido sin ítems', async () => {
    await expect(createOrderLocally({ tableNumber: '5', notes: null, lines: [] })).rejects.toThrow(
      'El pedido debe tener al menos un ítem',
    )
  })

  it('crea el pedido y sus ítems, recortando espacios en mesa y notas', async () => {
    const order = await createOrderLocally({
      tableNumber: '  5  ',
      notes: '  sin azúcar  ',
      lines: [makeCartLine({ quantity: 2 })],
    })

    expect(order.tableNumber).toBe('5')
    expect(order.notes).toBe('sin azúcar')
    expect(order.status).toBe('active')
    expect(order.kitchenStatus).toBe('new')
    expect(order.synced).toBe(false)

    const items = await getOrderItemsForOrder(order.id)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ menuItemId: 'item-1', quantity: 2, unitPriceCents: 3500 })
  })

  it('convierte notas vacías o solo espacios en null', async () => {
    const order = await createOrderLocally({ tableNumber: '1', notes: '   ', lines: [makeCartLine()] })
    expect(order.notes).toBeNull()
  })
})

describe('cancelOrderLocally', () => {
  it('marca el pedido como cancelado y sin sincronizar', async () => {
    const order = await createOrderLocally({ tableNumber: '1', notes: null, lines: [makeCartLine()] })
    await db.orders.update(order.id, { synced: true })

    await cancelOrderLocally(order.id)

    const updated = await db.orders.get(order.id)
    expect(updated?.status).toBe('cancelled')
    expect(updated?.cancelledAt).not.toBeNull()
    expect(updated?.synced).toBe(false)
  })

  it('es idempotente si el pedido ya estaba cancelado', async () => {
    const order = await createOrderLocally({ tableNumber: '1', notes: null, lines: [makeCartLine()] })
    await cancelOrderLocally(order.id)
    const firstCancelledAt = (await db.orders.get(order.id))?.cancelledAt

    await cancelOrderLocally(order.id)
    const secondCancelledAt = (await db.orders.get(order.id))?.cancelledAt

    expect(secondCancelledAt).toBe(firstCancelledAt)
  })

  it('lanza un error si el pedido no existe', async () => {
    await expect(cancelOrderLocally('no-existe')).rejects.toThrow('El pedido no existe')
  })
})

describe('advanceKitchenStatus', () => {
  it('avanza el estado y no hace nada al superar delivered', async () => {
    const order = await createOrderLocally({ tableNumber: '1', notes: null, lines: [makeCartLine()] })

    await advanceKitchenStatus(order.id)
    expect((await db.orders.get(order.id))?.kitchenStatus).toBe('preparing')

    await advanceKitchenStatus(order.id)
    await advanceKitchenStatus(order.id)
    expect((await db.orders.get(order.id))?.kitchenStatus).toBe('delivered')

    await advanceKitchenStatus(order.id)
    expect((await db.orders.get(order.id))?.kitchenStatus).toBe('delivered')
  })

  it('lanza un error si el pedido no existe', async () => {
    await expect(advanceKitchenStatus('no-existe')).rejects.toThrow('El pedido no existe')
  })
})

describe('getActiveKitchenOrders', () => {
  it('excluye cancelados y entregados, y ordena FIFO por createdAt', async () => {
    const first = await createOrderLocally({ tableNumber: '1', notes: null, lines: [makeCartLine()] })
    await new Promise((resolve) => setTimeout(resolve, 2))
    const second = await createOrderLocally({ tableNumber: '2', notes: null, lines: [makeCartLine()] })
    const cancelled = await createOrderLocally({ tableNumber: '3', notes: null, lines: [makeCartLine()] })
    await cancelOrderLocally(cancelled.id)
    const delivered = await createOrderLocally({ tableNumber: '4', notes: null, lines: [makeCartLine()] })
    await db.orders.update(delivered.id, { kitchenStatus: 'delivered' })

    const active = await getActiveKitchenOrders()

    expect(active.map((order) => order.id)).toEqual([first.id, second.id])
  })
})

describe('countUnsyncedOrders / getRecentOrders', () => {
  it('cuenta solo los pedidos sin sincronizar', async () => {
    const order = await createOrderLocally({ tableNumber: '1', notes: null, lines: [makeCartLine()] })
    expect(await countUnsyncedOrders()).toBe(1)

    await db.orders.update(order.id, { synced: true })
    expect(await countUnsyncedOrders()).toBe(0)
  })

  it('trae los pedidos más recientes primero, respetando el límite', async () => {
    await createOrderLocally({ tableNumber: '1', notes: null, lines: [makeCartLine()] })
    await new Promise((resolve) => setTimeout(resolve, 2))
    const last = await createOrderLocally({ tableNumber: '2', notes: null, lines: [makeCartLine()] })

    const recent = await getRecentOrders(1)
    expect(recent).toHaveLength(1)
    expect(recent[0].id).toBe(last.id)
  })
})
