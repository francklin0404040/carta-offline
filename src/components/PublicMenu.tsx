import { useEffect, useState } from 'react'
import type { BusinessTheme, Category, MenuItem } from '../db/types'
import { DEFAULT_BUSINESS_THEME } from '../db/types'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { applyTheme } from '../lib/theme'
import { formatPrice, getDefaultImageForCategory } from '../services/menuService'
import './PublicMenu.css'

interface PublicMenuProps {
  slug: string
}

type LoadState = 'loading' | 'not-found' | 'no-backend' | 'ready'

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

export function PublicMenu({ slug }: PublicMenuProps) {
  const [state, setState] = useState<LoadState>('loading')
  const [businessName, setBusinessName] = useState('')
  const [categories, setCategories] = useState<Category[]>([])
  const [itemsByCategory, setItemsByCategory] = useState<Record<string, MenuItem[]>>({})

  useEffect(() => {
    if (!isSupabaseConfigured() || !supabase) {
      setState('no-backend')
      return
    }

    let cancelled = false

    async function load() {
      const { data: businessRow } = await supabase!.from('businesses').select('*').eq('slug', slug).maybeSingle()
      if (cancelled) return
      if (!businessRow) {
        setState('not-found')
        return
      }

      applyTheme((businessRow.theme as BusinessTheme | null) ?? DEFAULT_BUSINESS_THEME)
      setBusinessName(businessRow.name as string)

      const [{ data: categoryRows }, { data: itemRows }] = await Promise.all([
        supabase!
          .from('categories')
          .select('*')
          .eq('business_id', businessRow.id)
          .eq('is_active', true)
          .order('sort_order'),
        supabase!
          .from('menu_items')
          .select('*')
          .eq('business_id', businessRow.id)
          .eq('is_available', true)
          .order('sort_order'),
      ])
      if (cancelled) return

      const loadedCategories = (categoryRows ?? []).map(remoteRowToCategory)
      const loadedItems = (itemRows ?? []).map(remoteRowToMenuItem)
      const grouped: Record<string, MenuItem[]> = {}
      for (const item of loadedItems) {
        ;(grouped[item.categoryId] ??= []).push(item)
      }

      setCategories(loadedCategories)
      setItemsByCategory(grouped)
      setState('ready')
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [slug])

  if (state === 'loading') {
    return (
      <main className="public-menu public-menu--centered">
        <p>Cargando menú…</p>
      </main>
    )
  }

  if (state === 'no-backend' || state === 'not-found') {
    return (
      <main className="public-menu public-menu--centered">
        <p className="form-error">
          {state === 'not-found' ? 'No encontramos este menú.' : 'Este menú no está disponible.'}
        </p>
      </main>
    )
  }

  return (
    <main className="public-menu">
      <header className="public-menu__header">
        <h1>{businessName}</h1>
      </header>

      {categories.map((category) => {
        const items = itemsByCategory[category.id] ?? []
        if (items.length === 0) return null

        return (
          <section key={category.id} className="public-menu__category">
            <h2>{category.name}</h2>
            <ul className="public-menu__items">
              {items.map((item) => (
                <li key={item.id} className="public-menu__item">
                  <img
                    className="public-menu__image"
                    src={item.imageUrl ?? getDefaultImageForCategory(category)}
                    alt=""
                    loading="lazy"
                  />
                  <div className="public-menu__item-body">
                    <div className="public-menu__item-header">
                      <strong>{item.name}</strong>
                      <span>{formatPrice(item.priceCents)}</span>
                    </div>
                    {item.description && <p className="public-menu__description">{item.description}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
      })}

      {categories.every((category) => (itemsByCategory[category.id] ?? []).length === 0) && (
        <p className="public-menu__empty">Este negocio todavía no tiene ítems en su menú.</p>
      )}
    </main>
  )
}
