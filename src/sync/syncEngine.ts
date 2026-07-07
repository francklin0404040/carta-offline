import { db } from '../db/dexie'
import type { Order, OrderItem } from '../db/types'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { countUnsyncedOrders } from '../services/orderService'
import type { SyncState, SyncStatus } from '../db/types'
import { SYNC_MAX_BACKOFF_MS, SYNC_POLL_INTERVAL_MS } from '../lib/constants'

type SyncListener = (status: SyncStatus) => void

let pollTimer: ReturnType<typeof setInterval> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let currentBackoffMs = SYNC_POLL_INTERVAL_MS
let isSyncing = false
let lastSyncedAt: string | null = null
let lastError: string | null = null
let syncState: SyncState = 'idle'

const listeners = new Set<SyncListener>()

function getIsOnline(): boolean {
  return typeof navigator !== 'undefined' ? navigator.onLine : true
}

async function buildStatus(): Promise<SyncStatus> {
  const pendingCount = await countUnsyncedOrders()
  return {
    isOnline: getIsOnline(),
    pendingCount,
    state: syncState,
    lastError,
    lastSyncedAt,
  }
}

async function notifyListeners(): Promise<void> {
  const status = await buildStatus()
  listeners.forEach((listener) => listener(status))
}

function scheduleRetry(): void {
  if (retryTimer) {
    clearTimeout(retryTimer)
  }

  retryTimer = setTimeout(() => {
    void runSync()
  }, currentBackoffMs)

  currentBackoffMs = Math.min(currentBackoffMs * 2, SYNC_MAX_BACKOFF_MS)
}

function resetBackoff(): void {
  currentBackoffMs = SYNC_POLL_INTERVAL_MS
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = null
  }
}

function orderToRemoteRow(order: Order) {
  return {
    id: order.id,
    business_id: order.businessId,
    table_number: order.tableNumber,
    notes: order.notes,
    status: order.status,
    cancelled_at: order.cancelledAt,
    created_at: order.createdAt,
    updated_at: order.updatedAt,
  }
}

function orderItemToRemoteRow(item: OrderItem) {
  return {
    id: item.id,
    order_id: item.orderId,
    menu_item_id: item.menuItemId,
    menu_item_name: item.menuItemName,
    quantity: item.quantity,
    unit_price_cents: item.unitPriceCents,
    created_at: item.createdAt,
  }
}

async function pushOrderToSupabase(order: Order, items: OrderItem[]): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase no está configurado. Agrega VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.')
  }

  // Sin ignoreDuplicates: un pedido ya sincronizado puede volver a subirse
  // cuando se cancela (status pasa de 'active' a 'cancelled'), y el upsert
  // debe actualizar esa fila en vez de ignorarla.
  const { error: orderError } = await supabase
    .from('orders')
    .upsert(orderToRemoteRow(order), { onConflict: 'id' })

  if (orderError) {
    throw new Error(`Error al sincronizar pedido: ${orderError.message}`)
  }

  const { error: itemsError } = await supabase
    .from('order_items')
    .upsert(items.map(orderItemToRemoteRow), { onConflict: 'id', ignoreDuplicates: true })

  if (itemsError) {
    throw new Error(`Error al sincronizar ítems del pedido: ${itemsError.message}`)
  }
}

async function markOrderAsSynced(orderId: string): Promise<void> {
  await db.transaction('rw', db.orders, db.orderItems, async () => {
    await db.orders.update(orderId, { synced: true })
    const items = await db.orderItems.where('orderId').equals(orderId).toArray()
    for (const item of items) {
      await db.orderItems.update(item.id, { synced: true })
    }
  })
}

export async function runSync(): Promise<boolean> {
  if (isSyncing) {
    return false
  }

  if (!getIsOnline()) {
    syncState = 'idle'
    lastError = null
    await notifyListeners()
    return false
  }

  if (!isSupabaseConfigured()) {
    syncState = 'error'
    lastError = 'Supabase no configurado — los pedidos quedan en cola local'
    await notifyListeners()
    return false
  }

  isSyncing = true
  syncState = 'syncing'
  lastError = null
  await notifyListeners()

  try {
    const unsyncedOrders = await db.orders.filter((order) => !order.synced).toArray()

    for (const order of unsyncedOrders) {
      const items = await db.orderItems.where('orderId').equals(order.id).toArray()
      await pushOrderToSupabase(order, items)
      await markOrderAsSynced(order.id)
    }

    syncState = 'success'
    lastSyncedAt = new Date().toISOString()
    resetBackoff()
    await notifyListeners()
    return true
  } catch (error) {
    syncState = 'error'
    lastError = error instanceof Error ? error.message : 'Error desconocido al sincronizar'
    scheduleRetry()
    await notifyListeners()
    return false
  } finally {
    isSyncing = false
  }
}

export function subscribeSyncStatus(listener: SyncListener): () => void {
  listeners.add(listener)
  void notifyListeners()

  return () => {
    listeners.delete(listener)
  }
}

export function startSyncEngine(): () => void {
  const handleOnline = () => {
    resetBackoff()
    void runSync()
    void notifyListeners()
  }

  const handleOffline = () => {
    syncState = 'idle'
    void notifyListeners()
  }

  const handleVisibility = () => {
    if (document.visibilityState === 'visible' && getIsOnline()) {
      void runSync()
    }
  }

  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  document.addEventListener('visibilitychange', handleVisibility)

  pollTimer = setInterval(() => {
    if (getIsOnline()) {
      void runSync()
    }
  }, SYNC_POLL_INTERVAL_MS)

  void runSync()

  return () => {
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
    document.removeEventListener('visibilitychange', handleVisibility)
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
  }
}

export async function getSyncStatusSnapshot(): Promise<SyncStatus> {
  return buildStatus()
}
