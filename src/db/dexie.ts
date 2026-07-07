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
  }
}

export const db = new CartaDatabase()
