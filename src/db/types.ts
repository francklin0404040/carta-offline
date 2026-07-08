export type OrderStatus = 'active' | 'cancelled'

// Progresión de cocina, ortogonal al ciclo de vida (active/cancelled). El
// contenido del pedido es inmutable; esto sí avanza y se resuelve con
// last-write-wins por updatedAt cuando dos dispositivos lo tocan.
export type KitchenStatus = 'new' | 'preparing' | 'ready' | 'delivered'

export interface Category {
  id: string
  businessId: string
  name: string
  sortOrder: number
  isActive: boolean
  updatedAt: string
  synced: boolean
}

export interface MenuItem {
  id: string
  businessId: string
  categoryId: string
  name: string
  description: string | null
  priceCents: number
  imageUrl: string | null
  isAvailable: boolean
  sortOrder: number
  updatedAt: string
  synced: boolean
}

export interface Order {
  id: string
  businessId: string
  tableNumber: string
  notes: string | null
  status: OrderStatus
  kitchenStatus: KitchenStatus
  cancelledAt: string | null
  createdAt: string
  updatedAt: string
  synced: boolean
}

export interface OrderItem {
  id: string
  orderId: string
  menuItemId: string
  menuItemName: string
  quantity: number
  unitPriceCents: number
  createdAt: string
  synced: boolean
}

export interface CartLine {
  menuItem: MenuItem
  quantity: number
}

export type SyncState = 'idle' | 'syncing' | 'success' | 'error'

export interface SyncStatus {
  isOnline: boolean
  pendingCount: number
  state: SyncState
  lastError: string | null
  lastSyncedAt: string | null
}
