import Dexie, { type Table } from 'dexie'
import type { Category, MenuItem, Order, OrderItem } from './types'

export class CartaDatabase extends Dexie {
  categories!: Table<Category, string>
  menuItems!: Table<MenuItem, string>
  orders!: Table<Order, string>
  orderItems!: Table<OrderItem, string>

  constructor() {
    super('carta-offline')

    this.version(1).stores({
      categories: 'id, businessId, sortOrder, updatedAt, synced',
      menuItems: 'id, businessId, categoryId, sortOrder, updatedAt, synced',
      orders: 'id, businessId, status, createdAt, updatedAt, synced',
      orderItems: 'id, orderId, menuItemId, synced',
    })

    // v2: estado de cocina. Solo cambia el índice de orders; las demás tablas se
    // conservan. El upgrade rellena los pedidos existentes con kitchenStatus.
    this.version(2)
      .stores({
        orders: 'id, businessId, status, kitchenStatus, createdAt, updatedAt, synced',
      })
      .upgrade(async (tx) => {
        await tx
          .table('orders')
          .toCollection()
          .modify((order: Order) => {
            if (!order.kitchenStatus) {
              order.kitchenStatus = 'new'
            }
          })
      })
  }
}

export const db = new CartaDatabase()
