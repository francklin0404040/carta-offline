import { db } from '../db/dexie'
import { seedCategories, seedMenuItems } from '../data/seedMenu'
import type { Category, MenuItem } from '../db/types'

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
