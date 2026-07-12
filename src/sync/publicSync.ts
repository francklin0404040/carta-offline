import { db } from '../db/dexie'
import type { Order, OrderItem, SyncState, SyncStatus } from '../db/types'
import { SYNC_MAX_BACKOFF_MS, SYNC_POLL_INTERVAL_MS } from '../lib/constants'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { countUnsyncedOrders } from '../services/orderService'
import { syncPublicMenuToDexie } from '../services/publicMenuService'

// Motor de sync de la carta pública. Es DELIBERADAMENTE distinto al de
// sync/syncEngine.ts (el del dueño), por dos motivos:
//
//   1. El cliente anónimo solo puede empujar pedidos y leer la carta. No debe
//      empujar cambios de menú ni traerse los pedidos del negocio — las RLS se
//      lo negarían y el motor entraría en un bucle de error.
//
//   2. El dueño sube pedidos con upsert que ACTUALIZA (necesita poder cancelar
//      un pedido ya sincronizado). El anónimo no tiene policy de UPDATE sobre
//      `orders`, así que un reintento sobre un pedido ya subido sería rechazado.
//      Aquí usamos insert-or-ignore: idempotente y suficiente, porque un pedido
//      del cliente es inmutable una vez creado.

type StatusListener = (status: SyncStatus) => void
type MenuChangeListener = () => void

let pollTimer: ReturnType<typeof setInterval> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let currentBackoffMs = SYNC_POLL_INTERVAL_MS
let isSyncing = false
let lastSyncedAt: string | null = null
let lastError: string | null = null
let syncState: SyncState = 'idle'

const statusListeners = new Set<StatusListener>()
const menuChangeListeners = new Set<MenuChangeListener>()

export function subscribePublicSyncStatus(listener: StatusListener): () => void {
  statusListeners.add(listener)
  void notifyListeners()
  return () => {
    statusListeners.delete(listener)
  }
}

export function subscribePublicMenuChanges(listener: MenuChangeListener): () => void {
  menuChangeListeners.add(listener)
  return () => {
    menuChangeListeners.delete(listener)
  }
}

function getIsOnline(): boolean {
  return typeof navigator !== 'undefined' ? navigator.onLine : true
}

async function buildStatus(): Promise<SyncStatus> {
  return {
    isOnline: getIsOnline(),
    pendingCount: await countUnsyncedOrders(),
    state: syncState,
    lastError,
    lastSyncedAt,
  }
}

async function notifyListeners(): Promise<void> {
  const status = await buildStatus()
  statusListeners.forEach((listener) => listener(status))
}

function scheduleRetry(): void {
  if (retryTimer) {
    clearTimeout(retryTimer)
  }
  retryTimer = setTimeout(() => {
    void runPublicSync()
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
    kitchen_status: order.kitchenStatus,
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

async function pushPendingOrders(): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }

  const pending = await db.orders.filter((order) => !order.synced).toArray()

  for (const order of pending) {
    const items = await db.orderItems.where('orderId').equals(order.id).toArray()

    // ignoreDuplicates: si el pedido ya se subió pero el navegador murió antes
    // de marcarlo como synced, el reintento no debe fallar ni pisar nada.
    const { error: orderError } = await supabase
      .from('orders')
      .upsert(orderToRemoteRow(order), { onConflict: 'id', ignoreDuplicates: true })
    if (orderError) {
      throw new Error(`Error al enviar el pedido: ${orderError.message}`)
    }

    if (items.length > 0) {
      const { error: itemsError } = await supabase
        .from('order_items')
        .upsert(items.map(orderItemToRemoteRow), { onConflict: 'id', ignoreDuplicates: true })
      if (itemsError) {
        throw new Error(`Error al enviar los ítems del pedido: ${itemsError.message}`)
      }
    }

    await db.transaction('rw', db.orders, db.orderItems, async () => {
      await db.orders.update(order.id, { synced: true })
      for (const item of items) {
        await db.orderItems.update(item.id, { synced: true })
      }
    })
  }
}

let activeBusinessId: string | null = null

export async function runPublicSync(): Promise<boolean> {
  if (isSyncing || !activeBusinessId) {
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
    await pushPendingOrders()
    await syncPublicMenuToDexie(activeBusinessId)
    menuChangeListeners.forEach((listener) => listener())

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

export function startPublicSyncEngine(businessId: string): () => void {
  activeBusinessId = businessId

  const handleOnline = () => {
    resetBackoff()
    void runPublicSync()
  }

  const handleOffline = () => {
    syncState = 'idle'
    void notifyListeners()
  }

  const handleVisibility = () => {
    if (document.visibilityState === 'visible' && getIsOnline()) {
      void runPublicSync()
    }
  }

  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  document.addEventListener('visibilitychange', handleVisibility)

  pollTimer = setInterval(() => {
    if (getIsOnline()) {
      void runPublicSync()
    }
  }, SYNC_POLL_INTERVAL_MS)

  void runPublicSync()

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
    activeBusinessId = null
  }
}
