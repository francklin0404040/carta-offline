import type { Category, MenuItem, CartLine } from '../db/types'
import { formatPrice } from '../services/menuService'

interface MenuListProps {
  categories: Category[]
  itemsByCategory: Record<string, MenuItem[]>
  cartLines: CartLine[]
  onAddItem: (menuItem: MenuItem) => void
  onDecreaseItem: (menuItemId: string) => void
}

export function MenuList({
  categories,
  itemsByCategory,
  cartLines,
  onAddItem,
  onDecreaseItem,
}: MenuListProps) {
  function getQuantity(menuItemId: string): number {
    return cartLines.find((line) => line.menuItem.id === menuItemId)?.quantity ?? 0
  }

  return (
    <section className="panel menu-panel">
      <h2>Menú</h2>
      {categories.map((category) => {
        const items = itemsByCategory[category.id] ?? []
        if (items.length === 0) return null

        return (
          <div key={category.id} className="category-block">
            <h3>{category.name}</h3>
            <ul className="menu-list">
              {items.map((item) => {
                const quantity = getQuantity(item.id)
                return (
                  <li key={item.id} className="menu-item">
                    {item.imageUrl && (
                      <img
                        className="menu-item__image"
                        src={item.imageUrl}
                        alt=""
                        loading="lazy"
                      />
                    )}
                    <div className="menu-item__body">
                      <div className="menu-item__header">
                        <strong>{item.name}</strong>
                        <span>{formatPrice(item.priceCents)}</span>
                      </div>
                      {item.description && <p className="muted">{item.description}</p>}
                      <div className="quantity-controls">
                        <button
                          type="button"
                          aria-label={`Quitar ${item.name}`}
                          onClick={() => onDecreaseItem(item.id)}
                          disabled={quantity === 0}
                        >
                          −
                        </button>
                        <span>{quantity}</span>
                        <button
                          type="button"
                          aria-label={`Agregar ${item.name}`}
                          onClick={() => onAddItem(item)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
