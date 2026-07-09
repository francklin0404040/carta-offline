import { useEffect, useRef, useState } from 'react'
import type { Category, ImageKind, MenuItem } from '../db/types'
import {
  createCategory,
  createMenuItem,
  getAllCategories,
  getAllMenuItems,
  updateCategory,
  updateMenuItem,
} from '../services/menuService'
import { uploadMenuItemPhoto } from '../services/storageService'
import { isSupabaseConfigured } from '../lib/supabase'
import { MenuItemAdminRow } from './MenuItemAdminRow'

interface MenuAdminProps {
  // Sube cada vez que el menú cambia (edición local o pull remoto). Se usa como
  // dependencia para recargar, y como señal para avisar al resto de la app.
  refreshKey: number
  onMenuChanged: () => void
}

const IMAGE_KIND_LABELS: Record<ImageKind, string> = {
  drink: 'Bebida',
  food: 'Comida',
  bakery: 'Panadería',
  dessert: 'Postre',
  other: 'Otro',
}

function pesosToCents(pesos: string): number {
  const normalized = pesos.replace(/\./g, '').replace(',', '.').trim()
  return Math.round(Number(normalized) * 100)
}

export function MenuAdmin({ refreshKey, onMenuChanged }: MenuAdminProps) {
  const [categories, setCategories] = useState<Category[]>([])
  const [items, setItems] = useState<MenuItem[]>([])

  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryImageKind, setNewCategoryImageKind] = useState<ImageKind>('other')
  const [categoryError, setCategoryError] = useState<string | null>(null)

  const [newItemName, setNewItemName] = useState('')
  const [newItemPesos, setNewItemPesos] = useState('')
  const [newItemCategoryId, setNewItemCategoryId] = useState('')
  const [itemError, setItemError] = useState<string | null>(null)
  const newItemPhotoRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false

    async function loadAll() {
      const [loadedCategories, loadedItems] = await Promise.all([
        getAllCategories(),
        getAllMenuItems(),
      ])
      if (cancelled) return

      setCategories(loadedCategories)
      setItems(loadedItems)
      // Preselecciona la primera categoría en el formulario de "nuevo ítem".
      if (loadedCategories.length > 0) {
        setNewItemCategoryId((current) => current || loadedCategories[0].id)
      }
    }

    void loadAll()

    return () => {
      cancelled = true
    }
  }, [refreshKey])

  async function handleAddCategory(event: React.FormEvent) {
    event.preventDefault()
    setCategoryError(null)
    try {
      await createCategory(newCategoryName, newCategoryImageKind)
      setNewCategoryName('')
      setNewCategoryImageKind('other')
      onMenuChanged()
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : 'No se pudo crear la categoría')
    }
  }

  async function handleToggleCategory(category: Category) {
    setCategoryError(null)
    try {
      await updateCategory(category.id, { isActive: !category.isActive })
      onMenuChanged()
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : 'No se pudo actualizar la categoría')
    }
  }

  async function handleAddItem(event: React.FormEvent) {
    event.preventDefault()
    setItemError(null)
    try {
      const item = await createMenuItem({
        categoryId: newItemCategoryId,
        name: newItemName,
        description: null,
        priceCents: pesosToCents(newItemPesos),
        imageUrl: null,
      })

      const photoFile = newItemPhotoRef.current?.files?.[0]
      if (photoFile) {
        try {
          const imageUrl = await uploadMenuItemPhoto(item.id, photoFile)
          await updateMenuItem(item.id, { imageUrl })
        } catch (photoError) {
          // El ítem ya se creó; solo la foto falló (p. ej. sin conexión). Se
          // puede agregar después desde "Cambiar foto" en la lista.
          setItemError(
            photoError instanceof Error
              ? `Ítem creado, pero la foto no se pudo subir: ${photoError.message}`
              : 'Ítem creado, pero la foto no se pudo subir',
          )
        }
      }

      setNewItemName('')
      setNewItemPesos('')
      if (newItemPhotoRef.current) {
        newItemPhotoRef.current.value = ''
      }
      onMenuChanged()
    } catch (error) {
      setItemError(error instanceof Error ? error.message : 'No se pudo crear el ítem')
    }
  }

  return (
    <div className="admin">
      <section className="panel">
        <h2>Categorías</h2>

        <form className="admin-inline-form" onSubmit={handleAddCategory}>
          <input
            type="text"
            placeholder="Nueva categoría (ej. Postres)"
            value={newCategoryName}
            onChange={(event) => setNewCategoryName(event.target.value)}
          />
          <select
            value={newCategoryImageKind}
            onChange={(event) => setNewCategoryImageKind(event.target.value as ImageKind)}
            aria-label="Tipo de comida (para la imagen por defecto)"
          >
            {(Object.keys(IMAGE_KIND_LABELS) as ImageKind[]).map((kind) => (
              <option key={kind} value={kind}>
                {IMAGE_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
          <button type="submit" className="primary-button primary-button--inline">
            Agregar
          </button>
        </form>
        {categoryError && <p className="form-error">{categoryError}</p>}

        <ul className="admin-category-list">
          {categories.map((category) => (
            <li key={category.id} className="admin-category-row">
              <span className={category.isActive ? '' : 'muted'}>
                {category.name}
                {!category.synced && <span className="badge badge--pending">Sin sincronizar</span>}
              </span>
              <button
                type="button"
                className="link-button"
                onClick={() => handleToggleCategory(category)}
              >
                {category.isActive ? 'Desactivar' : 'Activar'}
              </button>
            </li>
          ))}
          {categories.length === 0 && <p className="muted">Aún no hay categorías.</p>}
        </ul>
      </section>

      <section className="panel">
        <h2>Ítems del menú</h2>

        <form className="admin-add-item" onSubmit={handleAddItem}>
          <label className="field">
            <span>Nombre</span>
            <input
              type="text"
              placeholder="Ej. Torta de chocolate"
              value={newItemName}
              onChange={(event) => setNewItemName(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Precio (pesos)</span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Ej. 5000"
              value={newItemPesos}
              onChange={(event) => setNewItemPesos(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Categoría</span>
            <select
              value={newItemCategoryId}
              onChange={(event) => setNewItemCategoryId(event.target.value)}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Foto (opcional)</span>
            <input type="file" accept="image/*" ref={newItemPhotoRef} disabled={!isSupabaseConfigured()} />
          </label>
          <button
            type="submit"
            className="primary-button primary-button--inline"
            disabled={categories.length === 0}
          >
            Agregar ítem
          </button>
        </form>
        {itemError && <p className="form-error">{itemError}</p>}
        {categories.length === 0 && (
          <p className="muted">Crea una categoría antes de agregar ítems.</p>
        )}

        {categories.map((category) => {
          const categoryItems = items.filter((item) => item.categoryId === category.id)
          if (categoryItems.length === 0) return null

          return (
            <div key={category.id} className="admin-category-block">
              <h3>{category.name}</h3>
              <ul className="admin-item-list">
                {categoryItems.map((item) => (
                  <MenuItemAdminRow
                    key={item.id}
                    item={item}
                    categories={categories}
                    onChanged={onMenuChanged}
                  />
                ))}
              </ul>
            </div>
          )
        })}
      </section>
    </div>
  )
}
