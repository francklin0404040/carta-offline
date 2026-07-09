import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/dexie'
import type { Category } from '../db/types'
import {
  countUnsyncedMenu,
  createCategory,
  createMenuItem,
  ensureMenuSeeded,
  formatPrice,
  getAllCategories,
  getAllMenuItems,
  getCategories,
  getDefaultImageForCategory,
  getMenuItemsByCategory,
  updateCategory,
  updateMenuItem,
} from './menuService'

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 'cat-1',
    businessId: 'b1',
    name: 'Categoría',
    sortOrder: 1,
    isActive: true,
    defaultImageKind: 'other',
    updatedAt: '',
    synced: true,
    ...overrides,
  }
}

beforeEach(async () => {
  await db.categories.clear()
  await db.menuItems.clear()
})

describe('formatPrice', () => {
  it('formatea centavos como pesos colombianos sin decimales', () => {
    expect(formatPrice(3500)).toBe('$ 35')
  })
})

describe('getDefaultImageForCategory', () => {
  it('devuelve la imagen genérica correspondiente al tipo de la categoría', () => {
    expect(getDefaultImageForCategory(makeCategory({ defaultImageKind: 'drink' }))).toBe(
      '/images/defaults/drink.svg',
    )
    expect(getDefaultImageForCategory(makeCategory({ defaultImageKind: 'dessert' }))).toBe(
      '/images/defaults/dessert.svg',
    )
    expect(getDefaultImageForCategory(makeCategory({ defaultImageKind: 'other' }))).toBe(
      '/images/defaults/other.svg',
    )
  })
})

describe('ensureMenuSeeded', () => {
  it('no siembra nada — cada negocio nuevo empieza con menú vacío', async () => {
    await ensureMenuSeeded()
    expect(await db.categories.count()).toBe(0)
    expect(await db.menuItems.count()).toBe(0)
  })
})

describe('getCategories / getMenuItemsByCategory', () => {
  it('getCategories solo devuelve categorías activas, ordenadas por sortOrder', async () => {
    await db.categories.bulkAdd([
      { id: 'c2', businessId: 'b1', name: 'Segunda', sortOrder: 2, isActive: true, defaultImageKind: 'other', updatedAt: '', synced: true },
      { id: 'c1', businessId: 'b1', name: 'Primera', sortOrder: 1, isActive: true, defaultImageKind: 'other', updatedAt: '', synced: true },
      { id: 'c3', businessId: 'b1', name: 'Inactiva', sortOrder: 0, isActive: false, defaultImageKind: 'other', updatedAt: '', synced: true },
    ])

    const categories = await getCategories()
    expect(categories.map((c) => c.id)).toEqual(['c1', 'c2'])
  })

  it('getMenuItemsByCategory filtra agotados y ordena por sortOrder', async () => {
    await db.menuItems.bulkAdd([
      {
        id: 'i2', businessId: 'b1', categoryId: 'cat', name: 'Segundo', description: null,
        priceCents: 100, imageUrl: null, isAvailable: true, sortOrder: 2, updatedAt: '', synced: true,
      },
      {
        id: 'i1', businessId: 'b1', categoryId: 'cat', name: 'Primero', description: null,
        priceCents: 100, imageUrl: null, isAvailable: true, sortOrder: 1, updatedAt: '', synced: true,
      },
      {
        id: 'i3', businessId: 'b1', categoryId: 'cat', name: 'Agotado', description: null,
        priceCents: 100, imageUrl: null, isAvailable: false, sortOrder: 0, updatedAt: '', synced: true,
      },
    ])

    const items = await getMenuItemsByCategory('cat')
    expect(items.map((i) => i.id)).toEqual(['i1', 'i2'])
  })
})

describe('createCategory', () => {
  it('rechaza nombre vacío', async () => {
    await expect(createCategory('   ')).rejects.toThrow('El nombre de la categoría es obligatorio')
  })

  it('recorta el nombre y asigna el siguiente sortOrder', async () => {
    await createCategory('Primera')
    const second = await createCategory('  Segunda  ')

    expect(second.name).toBe('Segunda')
    expect(second.sortOrder).toBe(2)
    expect(second.isActive).toBe(true)
    expect(second.synced).toBe(false)
  })
})

describe('updateCategory', () => {
  it('rechaza actualizar a nombre vacío', async () => {
    const category = await createCategory('Original')
    await expect(updateCategory(category.id, { name: '   ' })).rejects.toThrow(
      'El nombre de la categoría es obligatorio',
    )
  })

  it('actualiza nombre y estado activo, marcando synced=false', async () => {
    const category = await createCategory('Original')
    await db.categories.update(category.id, { synced: true })

    await updateCategory(category.id, { name: 'Renombrada', isActive: false })

    const updated = await db.categories.get(category.id)
    expect(updated?.name).toBe('Renombrada')
    expect(updated?.isActive).toBe(false)
    expect(updated?.synced).toBe(false)
  })
})

describe('createMenuItem', () => {
  it('rechaza nombre vacío, categoría faltante o precio inválido', async () => {
    await expect(
      createMenuItem({ categoryId: 'cat', name: '  ', description: null, priceCents: 100, imageUrl: null }),
    ).rejects.toThrow('El nombre del ítem es obligatorio')

    await expect(
      createMenuItem({ categoryId: '', name: 'Item', description: null, priceCents: 100, imageUrl: null }),
    ).rejects.toThrow('Elige una categoría para el ítem')

    await expect(
      createMenuItem({ categoryId: 'cat', name: 'Item', description: null, priceCents: -5, imageUrl: null }),
    ).rejects.toThrow('El precio no es válido')
  })

  it('crea el ítem redondeando el precio y asignando sortOrder incremental', async () => {
    const first = await createMenuItem({
      categoryId: 'cat', name: 'Uno', description: ' con leche ', priceCents: 100.6, imageUrl: null,
    })
    const second = await createMenuItem({
      categoryId: 'cat', name: 'Dos', description: null, priceCents: 200, imageUrl: null,
    })

    expect(first.priceCents).toBe(101)
    expect(first.description).toBe('con leche')
    expect(first.isAvailable).toBe(true)
    expect(second.sortOrder).toBe(first.sortOrder + 1)
  })
})

describe('updateMenuItem', () => {
  it('rechaza precio inválido', async () => {
    const item = await createMenuItem({ categoryId: 'cat', name: 'Item', description: null, priceCents: 100, imageUrl: null })
    await expect(updateMenuItem(item.id, { priceCents: Number.NaN })).rejects.toThrow('El precio no es válido')
  })

  it('marca agotado y refresca updatedAt/synced', async () => {
    const item = await createMenuItem({ categoryId: 'cat', name: 'Item', description: null, priceCents: 100, imageUrl: null })
    await db.menuItems.update(item.id, { synced: true })

    await updateMenuItem(item.id, { isAvailable: false })

    const updated = await db.menuItems.get(item.id)
    expect(updated?.isAvailable).toBe(false)
    expect(updated?.synced).toBe(false)
  })
})

describe('countUnsyncedMenu / getAllCategories / getAllMenuItems', () => {
  it('cuenta categorías e ítems sin sincronizar, e incluye inactivos/agotados en los "getAll"', async () => {
    const category = await createCategory('Cat')
    await updateCategory(category.id, { isActive: false })
    const item = await createMenuItem({ categoryId: category.id, name: 'Item', description: null, priceCents: 100, imageUrl: null })
    await updateMenuItem(item.id, { isAvailable: false })

    expect(await countUnsyncedMenu()).toBe(2)
    expect(await getAllCategories()).toHaveLength(1)
    expect(await getAllMenuItems()).toHaveLength(1)
  })
})
