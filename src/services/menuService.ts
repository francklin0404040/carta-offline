import { v4 as uuidv4 } from 'uuid'
import { db } from '../db/dexie'
import { seedCategories, seedMenuItems } from '../data/seedMenu'
import type { Category, MenuItem } from '../db/types'
import { DEMO_BUSINESS_ID } from '../lib/constants'

export async function ensureMenuSeeded(): Promise<void> {
  // En una transacción para que dos llamadas concurrentes (p. ej. el doble
  // montaje de efectos de React StrictMode en desarrollo) no vean ambas
  // categoryCount === 0 y terminen insertando el seed dos veces.
  await db.transaction('rw', db.categories, db.menuItems, async () => {
    const categoryCount = await db.categories.count()
    if (categoryCount === 0) {
      await db.categories.bulkAdd(seedCategories)
      await db.menuItems.bulkAdd(seedMenuItems)
    }
  })
}

export async function getCategories(): Promise<Category[]> {
  const allCategories = await db.categories.orderBy('sortOrder').toArray()
  return allCategories.filter((category) => category.isActive)
}

export async function getMenuItemsByCategory(categoryId: string): Promise<MenuItem[]> {
  const items = await db.menuItems
    .where('categoryId')
    .equals(categoryId)
    .toArray()

  return items
    .filter((item) => item.isAvailable)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

export async function getAllAvailableMenuItems(): Promise<MenuItem[]> {
  const items = await db.menuItems.toArray()
  return items
    .filter((item) => item.isAvailable)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

export function formatPrice(priceCents: number): string {
  const pesos = priceCents / 100
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
  }).format(pesos)
}

// --- Administración del menú -----------------------------------------------
// Los getters de arriba (getCategories / getMenuItemsByCategory) filtran lo
// inactivo/agotado porque son para la vista de pedidos. El panel admin necesita
// verlo TODO, así que usa estos dos.

export async function getAllCategories(): Promise<Category[]> {
  return db.categories.orderBy('sortOrder').toArray()
}

export async function getAllMenuItems(): Promise<MenuItem[]> {
  const items = await db.menuItems.toArray()
  return items.sort((a, b) => a.sortOrder - b.sortOrder)
}

export async function createCategory(name: string): Promise<Category> {
  const trimmedName = name.trim()
  if (!trimmedName) {
    throw new Error('El nombre de la categoría es obligatorio')
  }

  // La nueva categoría va al final: un sortOrder mayor que el máximo actual.
  const existing = await db.categories.toArray()
  const nextSortOrder = existing.reduce((max, category) => Math.max(max, category.sortOrder), 0) + 1

  const category: Category = {
    id: uuidv4(),
    businessId: DEMO_BUSINESS_ID,
    name: trimmedName,
    sortOrder: nextSortOrder,
    isActive: true,
    updatedAt: new Date().toISOString(),
    synced: false,
  }

  await db.categories.add(category)
  return category
}

export async function updateCategory(
  id: string,
  changes: { name?: string; isActive?: boolean },
): Promise<void> {
  // Toda edición de menú refresca updatedAt y marca synced=false para que el
  // motor de sync la empuje (last-write-wins por updatedAt).
  const patch: Partial<Category> = {
    updatedAt: new Date().toISOString(),
    synced: false,
  }

  if (changes.name !== undefined) {
    const trimmedName = changes.name.trim()
    if (!trimmedName) {
      throw new Error('El nombre de la categoría es obligatorio')
    }
    patch.name = trimmedName
  }

  if (changes.isActive !== undefined) {
    patch.isActive = changes.isActive
  }

  await db.categories.update(id, patch)
}

export interface CreateMenuItemInput {
  categoryId: string
  name: string
  description: string | null
  priceCents: number
  imageUrl: string | null
}

export async function createMenuItem(input: CreateMenuItemInput): Promise<MenuItem> {
  const trimmedName = input.name.trim()
  if (!trimmedName) {
    throw new Error('El nombre del ítem es obligatorio')
  }
  if (!input.categoryId) {
    throw new Error('Elige una categoría para el ítem')
  }
  if (!Number.isFinite(input.priceCents) || input.priceCents < 0) {
    throw new Error('El precio no es válido')
  }

  const siblings = await db.menuItems.where('categoryId').equals(input.categoryId).toArray()
  const nextSortOrder = siblings.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1

  const item: MenuItem = {
    id: uuidv4(),
    businessId: DEMO_BUSINESS_ID,
    categoryId: input.categoryId,
    name: trimmedName,
    description: input.description?.trim() || null,
    priceCents: Math.round(input.priceCents),
    imageUrl: input.imageUrl?.trim() || null,
    isAvailable: true,
    sortOrder: nextSortOrder,
    updatedAt: new Date().toISOString(),
    synced: false,
  }

  await db.menuItems.add(item)
  return item
}

export async function updateMenuItem(
  id: string,
  changes: {
    name?: string
    description?: string | null
    priceCents?: number
    isAvailable?: boolean
    categoryId?: string
  },
): Promise<void> {
  const patch: Partial<MenuItem> = {
    updatedAt: new Date().toISOString(),
    synced: false,
  }

  if (changes.name !== undefined) {
    const trimmedName = changes.name.trim()
    if (!trimmedName) {
      throw new Error('El nombre del ítem es obligatorio')
    }
    patch.name = trimmedName
  }

  if (changes.description !== undefined) {
    patch.description = changes.description?.trim() || null
  }

  if (changes.priceCents !== undefined) {
    if (!Number.isFinite(changes.priceCents) || changes.priceCents < 0) {
      throw new Error('El precio no es válido')
    }
    patch.priceCents = Math.round(changes.priceCents)
  }

  if (changes.isAvailable !== undefined) {
    patch.isAvailable = changes.isAvailable
  }

  if (changes.categoryId !== undefined) {
    patch.categoryId = changes.categoryId
  }

  await db.menuItems.update(id, patch)
}

export async function countUnsyncedMenu(): Promise<number> {
  const categories = await db.categories.filter((category) => !category.synced).count()
  const items = await db.menuItems.filter((item) => !item.synced).count()
  return categories + items
}
