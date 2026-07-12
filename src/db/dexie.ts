import Dexie, { type Table } from 'dexie'
import type { Business, Category, MenuItem, Order, OrderItem } from './types'

export class CartaDatabase extends Dexie {
  businesses!: Table<Business, string>
  categories!: Table<Category, string>
  menuItems!: Table<MenuItem, string>
  orders!: Table<Order, string>
  orderItems!: Table<OrderItem, string>

  constructor(name: string) {
    super(name)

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

    // v3: tabla local del negocio (nombre, tema). Un solo registro — el dueño
    // de esta base de datos local (ver initDbForBusiness).
    this.version(3).stores({
      businesses: 'id, updatedAt, synced',
    })
  }
}

// La base local vive con nombre por negocio ("carta-offline-{businessId}") para
// que dos cuentas distintas en el mismo navegador no compartan datos. Antes de
// resolver sesión (o sin Supabase configurado) apunta a una base "anónima"
// vacía — nunca se le escribe nada, pero evita que los hooks que corren antes
// del login (useMenu, useSyncStatus) truenen por `db` indefinido.
export let db: CartaDatabase = new CartaDatabase('carta-offline-anonymous')

export function initDbForBusiness(businessId: string): CartaDatabase {
  db = new CartaDatabase(`carta-offline-${businessId}`)
  return db
}

// Base local de la carta pública (ruta `/`). Va en un nombre distinto al del
// dueño a propósito: si el dueño abre la carta en el mismo navegador donde
// administra, el cliente anónimo no debe compartir tabla de pedidos con él —
// el admin hace pull de TODOS los pedidos del negocio, y esos no tienen por
// qué quedar en la base que usa la vista pública.
export function initPublicDbForBusiness(businessId: string): CartaDatabase {
  db = new CartaDatabase(`carta-offline-public-${businessId}`)
  return db
}
