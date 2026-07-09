import { db } from '../db/dexie'
import type { Business, Category, KitchenStatus, MenuItem, Order, OrderItem, OrderStatus } from '../db/types'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { countUnsyncedOrders } from '../services/orderService'
import type { SyncState, SyncStatus } from '../db/types'
import { SYNC_MAX_BACKOFF_MS, SYNC_POLL_INTERVAL_MS } from '../lib/constants'
import { cacheBusinessLocally, getCurrentBusiness, getCurrentBusinessId, setCurrentBusiness } from '../lib/session'

type SyncListener = (status: SyncStatus) => void
type MenuChangeListener = () => void
type OrderChangeListener = () => void
type BusinessChangeListener = (business: Business) => void

let pollTimer: ReturnType<typeof setInterval> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let currentBackoffMs = SYNC_POLL_INTERVAL_MS
let isSyncing = false
let lastSyncedAt: string | null = null
let lastError: string | null = null
let syncState: SyncState = 'idle'

const listeners = new Set<SyncListener>()
const menuChangeListeners = new Set<MenuChangeListener>()
const orderChangeListeners = new Set<OrderChangeListener>()

function notifyMenuChanged(): void {
  menuChangeListeners.forEach((listener) => listener())
}

export function subscribeMenuChanges(listener: MenuChangeListener): () => void {
  menuChangeListeners.add(listener)
  return () => {
    menuChangeListeners.delete(listener)
  }
}

function notifyOrderChanged(): void {
  orderChangeListeners.forEach((listener) => listener())
}

export function subscribeOrderChanges(listener: OrderChangeListener): () => void {
  orderChangeListeners.add(listener)
  return () => {
    orderChangeListeners.delete(listener)
  }
}

const businessChangeListeners = new Set<BusinessChangeListener>()

function notifyBusinessChanged(business: Business): void {
  businessChangeListeners.forEach((listener) => listener(business))
}

export function subscribeBusinessChanges(listener: BusinessChangeListener): () => void {
  businessChangeListeners.add(listener)
  return () => {
    businessChangeListeners.delete(listener)
  }
}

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

function categoryToRemoteRow(category: Category) {
  return {
    id: category.id,
    business_id: category.businessId,
    name: category.name,
    sort_order: category.sortOrder,
    is_active: category.isActive,
    default_image_kind: category.defaultImageKind,
    updated_at: category.updatedAt,
  }
}

function menuItemToRemoteRow(item: MenuItem) {
  return {
    id: item.id,
    business_id: item.businessId,
    category_id: item.categoryId,
    name: item.name,
    description: item.description,
    price_cents: item.priceCents,
    image_url: item.imageUrl,
    is_available: item.isAvailable,
    sort_order: item.sortOrder,
    updated_at: item.updatedAt,
  }
}

// Empuja categorías e ítems editados localmente. Las categorías van primero
// porque menu_items.category_id tiene un FK a categories(id) en Supabase.
async function pushUnsyncedMenu(): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }

  const unsyncedCategories = await db.categories.filter((category) => !category.synced).toArray()
  if (unsyncedCategories.length > 0) {
    const { error } = await supabase
      .from('categories')
      .upsert(unsyncedCategories.map(categoryToRemoteRow), { onConflict: 'id' })
    if (error) {
      throw new Error(`Error al sincronizar categorías: ${error.message}`)
    }
    await db.transaction('rw', db.categories, async () => {
      for (const category of unsyncedCategories) {
        await db.categories.update(category.id, { synced: true })
      }
    })
  }

  const unsyncedItems = await db.menuItems.filter((item) => !item.synced).toArray()
  if (unsyncedItems.length > 0) {
    const { error } = await supabase
      .from('menu_items')
      .upsert(unsyncedItems.map(menuItemToRemoteRow), { onConflict: 'id' })
    if (error) {
      throw new Error(`Error al sincronizar ítems del menú: ${error.message}`)
    }
    await db.transaction('rw', db.menuItems, async () => {
      for (const item of unsyncedItems) {
        await db.menuItems.update(item.id, { synced: true })
      }
    })
  }
}

// Trae el menú remoto y aplica last-write-wins por updated_at: una fila remota
// solo pisa la local si es estrictamente más nueva. Devuelve true si cambió algo
// local, para que la UI se refresque. Comparamos con getTime() y no con strings
// porque Postgres devuelve "+00:00" y el cliente genera "Z" — el orden
// lexicográfico entre esos dos formatos no es confiable.
async function pullMenuFromSupabase(): Promise<boolean> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }

  let changedAnything = false

  const { data: remoteCategories, error: categoriesError } = await supabase
    .from('categories')
    .select('*')
    .eq('business_id', getCurrentBusinessId())
  if (categoriesError) {
    throw new Error(`Error al leer categorías remotas: ${categoriesError.message}`)
  }

  for (const row of remoteCategories ?? []) {
    const local = await db.categories.get(row.id)
    const remoteIsNewer =
      !local || new Date(row.updated_at).getTime() > new Date(local.updatedAt).getTime()
    if (remoteIsNewer) {
      await db.categories.put({
        id: row.id,
        businessId: row.business_id,
        name: row.name,
        sortOrder: row.sort_order,
        isActive: row.is_active,
        defaultImageKind: row.default_image_kind,
        updatedAt: row.updated_at,
        synced: true,
      })
      changedAnything = true
    }
  }

  const { data: remoteItems, error: itemsError } = await supabase
    .from('menu_items')
    .select('*')
    .eq('business_id', getCurrentBusinessId())
  if (itemsError) {
    throw new Error(`Error al leer ítems remotos: ${itemsError.message}`)
  }

  for (const row of remoteItems ?? []) {
    const local = await db.menuItems.get(row.id)
    const remoteIsNewer =
      !local || new Date(row.updated_at).getTime() > new Date(local.updatedAt).getTime()
    if (remoteIsNewer) {
      await db.menuItems.put({
        id: row.id,
        businessId: row.business_id,
        categoryId: row.category_id,
        name: row.name,
        description: row.description,
        priceCents: row.price_cents,
        imageUrl: row.image_url,
        isAvailable: row.is_available,
        sortOrder: row.sort_order,
        updatedAt: row.updated_at,
        synced: true,
      })
      changedAnything = true
    }
  }

  return changedAnything
}

// El negocio ya existe remotamente desde que se creó la cuenta — nunca se
// crea desde el motor de sync, solo se actualiza (tema/nombre).
async function pushUnsyncedBusiness(): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }

  const business = await db.businesses.get(getCurrentBusinessId())
  if (!business || business.synced) {
    return
  }

  const { error } = await supabase
    .from('businesses')
    .update({ name: business.name, theme: business.theme, updated_at: business.updatedAt })
    .eq('id', business.id)

  if (error) {
    throw new Error(`Error al sincronizar el negocio: ${error.message}`)
  }

  await db.businesses.update(business.id, { synced: true })
}

// LWW por updated_at, igual que el menú. Devuelve true si cambió algo local
// para que la UI (nombre del negocio, tema) se refresque.
async function pullBusinessFromSupabase(): Promise<boolean> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }

  const businessId = getCurrentBusinessId()
  const { data, error } = await supabase
    .from('businesses')
    .select('*')
    .eq('id', businessId)
    .maybeSingle()

  if (error) {
    throw new Error(`Error al leer el negocio remoto: ${error.message}`)
  }
  if (!data) {
    return false
  }

  const local = await db.businesses.get(businessId)
  const remoteIsNewer =
    !local || new Date(data.updated_at).getTime() > new Date(local.updatedAt).getTime()
  if (!remoteIsNewer) {
    return false
  }

  const updated: Business = {
    id: data.id,
    ownerId: data.owner_id,
    name: data.name,
    slug: data.slug,
    theme: data.theme,
    updatedAt: data.updated_at,
    synced: true,
  }

  await db.businesses.put(updated)
  setCurrentBusiness(updated)
  cacheBusinessLocally(updated)
  notifyBusinessChanged(updated)
  return true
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

function remoteRowToOrder(row: Record<string, unknown>): Order {
  return {
    id: row.id as string,
    businessId: row.business_id as string,
    tableNumber: row.table_number as string,
    notes: (row.notes as string | null) ?? null,
    status: row.status as OrderStatus,
    kitchenStatus: (row.kitchen_status as KitchenStatus | null) ?? 'new',
    cancelledAt: (row.cancelled_at as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    synced: true,
  }
}

function remoteRowToOrderItem(row: Record<string, unknown>): OrderItem {
  return {
    id: row.id as string,
    orderId: row.order_id as string,
    menuItemId: row.menu_item_id as string,
    menuItemName: row.menu_item_name as string,
    quantity: row.quantity as number,
    unitPriceCents: row.unit_price_cents as number,
    createdAt: row.created_at as string,
    synced: true,
  }
}

// Trae pedidos remotos para que un dispositivo (p. ej. la pantalla de cocina)
// vea pedidos creados en otro. Contenido inmutable + LWW por updated_at: solo el
// estado (status/kitchenStatus/cancelledAt) puede cambiar, así que en un pedido
// ya conocido solo actualizamos esos campos si la fila remota es más nueva. Los
// ítems de un pedido nuevo se traen una vez (también inmutables).
async function pullOrdersFromSupabase(): Promise<boolean> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }

  let changedAnything = false

  const { data: remoteOrders, error: ordersError } = await supabase
    .from('orders')
    .select('*')
    .eq('business_id', getCurrentBusinessId())
  if (ordersError) {
    throw new Error(`Error al leer pedidos remotos: ${ordersError.message}`)
  }

  for (const row of remoteOrders ?? []) {
    const local = await db.orders.get(row.id as string)

    if (!local) {
      await db.orders.put(remoteRowToOrder(row))
      const { data: remoteItems, error: itemsError } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', row.id as string)
      if (itemsError) {
        throw new Error(`Error al leer ítems de pedido remotos: ${itemsError.message}`)
      }
      if (remoteItems && remoteItems.length > 0) {
        await db.orderItems.bulkPut(remoteItems.map(remoteRowToOrderItem))
      }
      changedAnything = true
      continue
    }

    const remoteIsNewer =
      new Date(row.updated_at as string).getTime() > new Date(local.updatedAt).getTime()
    if (remoteIsNewer) {
      await db.orders.update(row.id as string, {
        status: row.status as OrderStatus,
        kitchenStatus: (row.kitchen_status as KitchenStatus | null) ?? 'new',
        cancelledAt: (row.cancelled_at as string | null) ?? null,
        updatedAt: row.updated_at as string,
        synced: true,
      })
      changedAnything = true
    }
  }

  return changedAnything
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

  if (!getCurrentBusiness()) {
    syncState = 'idle'
    lastError = null
    await notifyListeners()
    return false
  }

  isSyncing = true
  syncState = 'syncing'
  lastError = null
  await notifyListeners()

  try {
    await pushUnsyncedBusiness()

    // El menú se empuja antes que los pedidos: un ítem creado offline puede
    // estar referenciado por order_items (FK menu_item_id), así que debe existir
    // en Supabase antes de subir los pedidos que lo usan.
    await pushUnsyncedMenu()

    const unsyncedOrders = await db.orders.filter((order) => !order.synced).toArray()

    for (const order of unsyncedOrders) {
      const items = await db.orderItems.where('orderId').equals(order.id).toArray()
      await pushOrderToSupabase(order, items)
      await markOrderAsSynced(order.id)
    }

    // Después de empujar lo nuestro, traemos cambios remotos (last-write-wins).
    // Si algo cambió local, avisamos para refrescar la UI correspondiente.
    await pullBusinessFromSupabase()

    const menuChanged = await pullMenuFromSupabase()
    if (menuChanged) {
      notifyMenuChanged()
    }

    const ordersChanged = await pullOrdersFromSupabase()
    if (ordersChanged) {
      notifyOrderChanged()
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
