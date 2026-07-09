import { useState } from 'react'
import type { Category, MenuItem } from '../db/types'
import { formatPrice, getDefaultImageForCategory, updateMenuItem } from '../services/menuService'
import { uploadMenuItemPhoto } from '../services/storageService'
import { isSupabaseConfigured } from '../lib/supabase'

interface MenuItemAdminRowProps {
  item: MenuItem
  categories: Category[]
  onChanged: () => void
}

// El usuario escribe el precio en pesos (lo mismo que ve en el menú); lo
// guardamos en centavos. "3.500" o "3500" -> 350000 centavos.
function pesosToCents(pesos: string): number {
  const normalized = pesos.replace(/\./g, '').replace(',', '.').trim()
  return Math.round(Number(normalized) * 100)
}

export function MenuItemAdminRow({ item, categories, onChanged }: MenuItemAdminRowProps) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(item.name)
  const [pesos, setPesos] = useState((item.priceCents / 100).toString())
  const [description, setDescription] = useState(item.description ?? '')
  const [categoryId, setCategoryId] = useState(item.categoryId)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)

  const category = categories.find((candidate) => candidate.id === item.categoryId)

  async function handleToggleAvailability() {
    setError(null)
    try {
      await updateMenuItem(item.id, { isAvailable: !item.isAvailable })
      onChanged()
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'No se pudo actualizar el ítem')
    }
  }

  async function handlePhotoSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setPhotoError(null)
    setUploadingPhoto(true)
    try {
      const imageUrl = await uploadMenuItemPhoto(item.id, file)
      await updateMenuItem(item.id, { imageUrl })
      onChanged()
    } catch (uploadError) {
      setPhotoError(uploadError instanceof Error ? uploadError.message : 'No se pudo subir la foto')
    } finally {
      setUploadingPhoto(false)
    }
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setSaving(true)
    try {
      await updateMenuItem(item.id, {
        name,
        description: description.trim() || null,
        priceCents: pesosToCents(pesos),
        categoryId,
      })
      setEditing(false)
      onChanged()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el ítem')
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <li className="admin-item admin-item--editing">
        <form className="admin-edit-form" onSubmit={handleSave}>
          <label className="field">
            <span>Nombre</span>
            <input type="text" value={name} onChange={(event) => setName(event.target.value)} />
          </label>

          <label className="field">
            <span>Precio (pesos)</span>
            <input
              type="text"
              inputMode="numeric"
              value={pesos}
              onChange={(event) => setPesos(event.target.value)}
            />
          </label>

          <label className="field">
            <span>Descripción (opcional)</span>
            <input
              type="text"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          <label className="field">
            <span>Categoría</span>
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>

          {error && <p className="form-error">{error}</p>}

          <div className="admin-actions">
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className="link-button" onClick={() => setEditing(false)}>
              Cancelar
            </button>
          </div>
        </form>
      </li>
    )
  }

  return (
    <li className={`admin-item ${item.isAvailable ? '' : 'admin-item--unavailable'}`}>
      <img
        className="menu-item__image"
        src={item.imageUrl ?? (category ? getDefaultImageForCategory(category) : undefined)}
        alt=""
      />
      <div className="admin-item__body">
        <strong>{item.name}</strong>
        {!item.synced && <span className="badge badge--pending">Sin sincronizar</span>}
        {item.description && <p className="muted">{item.description}</p>}
      </div>
      <div className="admin-item__aside">
        <strong>{formatPrice(item.priceCents)}</strong>
        {error && <p className="form-error">{error}</p>}
        {photoError && <p className="form-error">{photoError}</p>}
        <div className="admin-actions">
          <button type="button" className="link-button" onClick={handleToggleAvailability}>
            {item.isAvailable ? 'Marcar agotado' : 'Marcar disponible'}
          </button>
          <button type="button" className="link-button" onClick={() => setEditing(true)}>
            Editar
          </button>
          <label className="link-button admin-photo-input">
            {uploadingPhoto ? 'Subiendo…' : 'Cambiar foto'}
            <input
              type="file"
              accept="image/*"
              onChange={handlePhotoSelected}
              disabled={uploadingPhoto || !isSupabaseConfigured()}
              hidden
            />
          </label>
        </div>
      </div>
    </li>
  )
}
