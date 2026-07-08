import { useEffect, useState } from 'react'
import type { Category, MenuItem } from '../db/types'
import { getCategories, getMenuItemsByCategory } from '../services/menuService'

export function useMenu(refreshKey = 0) {
  const [categories, setCategories] = useState<Category[]>([])
  const [itemsByCategory, setItemsByCategory] = useState<Record<string, MenuItem[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function loadMenu() {
      try {
        setLoading(true)
        const loadedCategories = await getCategories()
        const entries = await Promise.all(
          loadedCategories.map(async (category) => {
            const items = await getMenuItemsByCategory(category.id)
            return [category.id, items] as const
          }),
        )

        if (cancelled) return

        setCategories(loadedCategories)
        setItemsByCategory(Object.fromEntries(entries))
        setError(null)
      } catch (loadError) {
        if (cancelled) return
        setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el menú')
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadMenu()

    return () => {
      cancelled = true
    }
  }, [refreshKey])

  return { categories, itemsByCategory, loading, error }
}
