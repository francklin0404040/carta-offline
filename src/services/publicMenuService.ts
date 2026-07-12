import { db } from '../db/dexie'
import type { Business, Category, MenuItem } from '../db/types'
import { DEFAULT_BUSINESS_THEME } from '../db/types'
import { supabase } from '../lib/supabase'

// Lecturas anónimas de la carta. Las policies `*_select_public` del schema ya
// dejan leer negocio, categorías activas e ítems disponibles sin login; aquí
// solo las bajamos a Dexie para que la vista de cliente funcione sin red.

function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }
  return supabase
}

function remoteRowToBusiness(row: Record<string, unknown>): Business {
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    name: row.name as string,
    slug: row.slug as string,
    theme: (row.theme as Business['theme'] | null) ?? DEFAULT_BUSINESS_THEME,
    updatedAt: row.updated_at as string,
    synced: true,
  }
}

function remoteRowToCategory(row: Record<string, unknown>): Category {
  return {
    id: row.id as string,
    businessId: row.business_id as string,
    name: row.name as string,
    sortOrder: row.sort_order as number,
    isActive: row.is_active as boolean,
    defaultImageKind: row.default_image_kind as Category['defaultImageKind'],
    updatedAt: row.updated_at as string,
    synced: true,
  }
}

function remoteRowToMenuItem(row: Record<string, unknown>): MenuItem {
  return {
    id: row.id as string,
    businessId: row.business_id as string,
    categoryId: row.category_id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    priceCents: row.price_cents as number,
    imageUrl: (row.image_url as string | null) ?? null,
    isAvailable: row.is_available as boolean,
    sortOrder: row.sort_order as number,
    updatedAt: row.updated_at as string,
    synced: true,
  }
}

export async function fetchPublicBusiness(slug: string): Promise<Business | null> {
  const client = requireSupabase()
  const { data, error } = await client.from('businesses').select('*').eq('slug', slug).maybeSingle()
  if (error) {
    throw new Error(`No se pudo cargar el negocio: ${error.message}`)
  }
  return data ? remoteRowToBusiness(data) : null
}

// Reemplaza la copia local de la carta con la remota. A diferencia del sync del
// dueño no hay last-write-wins que resolver: el cliente nunca edita el menú, así
// que lo remoto siempre gana. Sí hace falta BORRAR lo que ya no llega — un ítem
// agotado deja de venir (la policy filtra is_available), y sin este borrado el
// cliente lo seguiría viendo offline para siempre.
export async function syncPublicMenuToDexie(businessId: string): Promise<void> {
  const client = requireSupabase()

  const [{ data: categoryRows, error: categoriesError }, { data: itemRows, error: itemsError }] =
    await Promise.all([
      client.from('categories').select('*').eq('business_id', businessId).eq('is_active', true),
      client.from('menu_items').select('*').eq('business_id', businessId).eq('is_available', true),
    ])

  if (categoriesError) {
    throw new Error(`Error al leer categorías: ${categoriesError.message}`)
  }
  if (itemsError) {
    throw new Error(`Error al leer ítems del menú: ${itemsError.message}`)
  }

  const categories = (categoryRows ?? []).map(remoteRowToCategory)
  const items = (itemRows ?? []).map(remoteRowToMenuItem)

  const remoteCategoryIds = new Set(categories.map((category) => category.id))
  const remoteItemIds = new Set(items.map((item) => item.id))

  await db.transaction('rw', db.categories, db.menuItems, async () => {
    const localCategories = await db.categories.toArray()
    const localItems = await db.menuItems.toArray()

    // Solo se borra lo que vino de un pull anterior (synced) y es de ESTE
    // negocio. `db` es una variable global que cambia de base según la ruta:
    // si esta función llegara a correr apuntando a la base del dueño, este
    // filtro evita que le borremos ediciones de menú que aún no ha subido.
    // La carta pública nunca crea filas con synced=false.
    const isStale = (row: { id: string; businessId: string; synced: boolean }, remote: Set<string>) =>
      row.synced && row.businessId === businessId && !remote.has(row.id)

    const staleCategoryIds = localCategories
      .filter((category) => isStale(category, remoteCategoryIds))
      .map((category) => category.id)
    const staleItemIds = localItems
      .filter((item) => isStale(item, remoteItemIds))
      .map((item) => item.id)

    await db.categories.bulkDelete(staleCategoryIds)
    await db.menuItems.bulkDelete(staleItemIds)
    await db.categories.bulkPut(categories)
    await db.menuItems.bulkPut(items)
  })
}
