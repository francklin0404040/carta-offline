export type CornerStyle = 'sharp' | 'soft' | 'round'
export type Density = 'compact' | 'comfortable' | 'spacious'

export interface BusinessTheme {
  primaryColor: string
  cornerStyle: CornerStyle
  density: Density
}

export const DEFAULT_BUSINESS_THEME: BusinessTheme = {
  primaryColor: '#1a5f4a',
  cornerStyle: 'soft',
  density: 'comfortable',
}

export interface Business {
  id: string
  ownerId: string
  name: string
  slug: string
  theme: BusinessTheme
  updatedAt: string
  synced: boolean
}

export type OrderStatus = 'active' | 'cancelled'

// Progresión de cocina, ortogonal al ciclo de vida (active/cancelled). El
// contenido del pedido es inmutable; esto sí avanza y se resuelve con
// last-write-wins por updatedAt cuando dos dispositivos lo tocan.
export type KitchenStatus = 'new' | 'preparing' | 'ready' | 'delivered'

export type ImageKind = 'drink' | 'food' | 'bakery' | 'dessert' | 'other'

export interface Category {
  id: string
  businessId: string
  name: string
  sortOrder: number
  isActive: boolean
  defaultImageKind: ImageKind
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
