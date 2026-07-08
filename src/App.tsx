import { useCallback, useEffect, useState } from 'react'
import type { CartLine, MenuItem } from './db/types'
import { ensureMenuSeeded } from './services/menuService'
import { useMenu } from './hooks/useMenu'
import { useSyncStatus } from './hooks/useSyncStatus'
import { runSync, startSyncEngine, subscribeMenuChanges, subscribeOrderChanges } from './sync/syncEngine'
import { SyncStatusBar } from './components/SyncStatusBar'
import { MenuList } from './components/MenuList'
import { OrderPanel } from './components/OrderPanel'
import { RecentOrders } from './components/RecentOrders'
import { MenuAdmin } from './components/MenuAdmin'
import { KitchenDisplay } from './components/KitchenDisplay'
import './App.css'

type View = 'orders' | 'kitchen' | 'admin'

function App() {
  const [ready, setReady] = useState(false)
  const [bootError, setBootError] = useState<string | null>(null)
  const [cartLines, setCartLines] = useState<CartLine[]>([])
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0)
  const [menuRefreshKey, setMenuRefreshKey] = useState(0)
  const [view, setView] = useState<View>('orders')

  const syncStatus = useSyncStatus(ordersRefreshKey)
  const { categories, itemsByCategory, loading, error } = useMenu(menuRefreshKey)

  useEffect(() => {
    let cancelled = false

    async function boot() {
      try {
        await ensureMenuSeeded()
        if (!cancelled) {
          setReady(true)
        }
      } catch (bootErr) {
        if (!cancelled) {
          setBootError(bootErr instanceof Error ? bootErr.message : 'Error al iniciar')
        }
      }
    }

    void boot()

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    return startSyncEngine()
  }, [ready])

  // El pull del motor de sync avisa por aquí cuando trae ediciones remotas del
  // menú; recargamos la vista de menú y la de admin subiendo el refreshKey.
  useEffect(() => {
    return subscribeMenuChanges(() => {
      setMenuRefreshKey((key) => key + 1)
    })
  }, [])

  const handleMenuChanged = useCallback(() => {
    setMenuRefreshKey((key) => key + 1)
  }, [])

  // El pull de pedidos avisa por aquí cuando trae pedidos/estados de otro
  // dispositivo; recargamos las vistas que dependen de pedidos.
  useEffect(() => {
    return subscribeOrderChanges(() => {
      setOrdersRefreshKey((key) => key + 1)
    })
  }, [])

  const handleAddItem = useCallback((menuItem: MenuItem) => {
    setCartLines((previous) => {
      const existing = previous.find((line) => line.menuItem.id === menuItem.id)
      if (existing) {
        return previous.map((line) =>
          line.menuItem.id === menuItem.id
            ? { ...line, quantity: line.quantity + 1 }
            : line,
        )
      }
      return [...previous, { menuItem, quantity: 1 }]
    })
  }, [])

  const handleDecreaseItem = useCallback((menuItemId: string) => {
    setCartLines((previous) =>
      previous
        .map((line) =>
          line.menuItem.id === menuItemId
            ? { ...line, quantity: line.quantity - 1 }
            : line,
        )
        .filter((line) => line.quantity > 0),
    )
  }, [])

  const handleOrdersChanged = useCallback(() => {
    setOrdersRefreshKey((key) => key + 1)
  }, [])

  const handleOrderCreated = useCallback(() => {
    setCartLines([])
    handleOrdersChanged()
  }, [handleOrdersChanged])

  const handleRetrySync = useCallback(() => {
    void runSync()
  }, [])

  if (bootError) {
    return (
      <main className="app app--centered">
        <p className="form-error">{bootError}</p>
      </main>
    )
  }

  if (!ready || loading) {
    return (
      <main className="app app--centered">
        <p>Cargando menú…</p>
      </main>
    )
  }

  if (error) {
    return (
      <main className="app app--centered">
        <p className="form-error">{error}</p>
      </main>
    )
  }

  return (
    <div className="app">
      <SyncStatusBar status={syncStatus} onRetrySync={handleRetrySync} />

      <main className="app__main">
        <header className="hero">
          <h1>Carta Offline</h1>
          <p className="muted">
            Menú y pedidos funcionan sin internet. Los pedidos se sincronizan solos al volver la conexión.
          </p>
        </header>

        <nav className="tabs">
          <button
            type="button"
            className={`tab ${view === 'orders' ? 'tab--active' : ''}`}
            onClick={() => setView('orders')}
          >
            Pedidos
          </button>
          <button
            type="button"
            className={`tab ${view === 'kitchen' ? 'tab--active' : ''}`}
            onClick={() => setView('kitchen')}
          >
            Cocina
          </button>
          <button
            type="button"
            className={`tab ${view === 'admin' ? 'tab--active' : ''}`}
            onClick={() => setView('admin')}
          >
            Administrar menú
          </button>
        </nav>

        {view === 'orders' && (
          <div className="layout">
            <MenuList
              categories={categories}
              itemsByCategory={itemsByCategory}
              cartLines={cartLines}
              onAddItem={handleAddItem}
              onDecreaseItem={handleDecreaseItem}
            />
            <div className="sidebar">
              <OrderPanel cartLines={cartLines} onOrderCreated={handleOrderCreated} />
              <RecentOrders refreshKey={ordersRefreshKey} onOrderCancelled={handleOrdersChanged} />
            </div>
          </div>
        )}

        {view === 'kitchen' && (
          <KitchenDisplay refreshKey={ordersRefreshKey} onOrderChanged={handleOrdersChanged} />
        )}

        {view === 'admin' && (
          <MenuAdmin refreshKey={menuRefreshKey} onMenuChanged={handleMenuChanged} />
        )}
      </main>
    </div>
  )
}

export default App
