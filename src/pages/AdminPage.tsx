import { useCallback, useEffect, useState } from 'react'
import type { Business, CartLine, MenuItem } from '../db/types'
import { ensureMenuSeeded } from '../services/menuService'
import { useMenu } from '../hooks/useMenu'
import { useSyncStatus } from '../hooks/useSyncStatus'
import {
  runSync,
  startSyncEngine,
  subscribeBusinessChanges,
  subscribeMenuChanges,
  subscribeOrderChanges,
} from '../sync/syncEngine'
import { db, initDbForBusiness } from '../db/dexie'
import { getBusinessForCurrentUser, getCurrentSession, onAuthStateChange, signOut } from '../lib/auth'
import { cacheBusinessLocally, clearCachedBusiness, getCachedBusiness, setCurrentBusiness } from '../lib/session'
import { applyTheme } from '../lib/theme'
import { isSupabaseConfigured } from '../lib/supabase'
import { SyncStatusBar } from '../components/SyncStatusBar'
import { MenuList } from '../components/MenuList'
import { OrderPanel } from '../components/OrderPanel'
import { RecentOrders } from '../components/RecentOrders'
import { MenuAdmin } from '../components/MenuAdmin'
import { KitchenDisplay } from '../components/KitchenDisplay'
import { ThemeSettings } from '../components/ThemeSettings'
import { AuthScreen } from '../components/AuthScreen'
import '../App.css'

type View = 'orders' | 'kitchen' | 'admin' | 'appearance'
type AuthStatus = 'loading' | 'signed-out' | 'needs-connection' | 'no-backend' | 'ready'

async function bootstrapBusiness(business: Business): Promise<void> {
  initDbForBusiness(business.id)
  const local = await db.businesses.get(business.id)
  const active = local && local.updatedAt > business.updatedAt ? local : business
  await db.businesses.put(active)
  setCurrentBusiness(active)
  cacheBusinessLocally(active)
  applyTheme(active.theme)
}

export function AdminPage() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading')
  const [business, setBusiness] = useState<Business | null>(null)
  const [ready, setReady] = useState(false)
  const [bootError, setBootError] = useState<string | null>(null)
  const [cartLines, setCartLines] = useState<CartLine[]>([])
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0)
  const [menuRefreshKey, setMenuRefreshKey] = useState(0)
  const [view, setView] = useState<View>('orders')

  const syncStatus = useSyncStatus(ordersRefreshKey)
  const { categories, itemsByCategory, loading, error } = useMenu(menuRefreshKey)

  // Resuelve la sesión y el negocio activo. Si no hay Supabase configurado,
  // no hay auth que resolver — se deja pasar directo (modo local puro).
  useEffect(() => {
    let cancelled = false

    async function resolveSession() {
      if (!isSupabaseConfigured()) {
        setAuthStatus('no-backend')
        return
      }

      const session = await getCurrentSession()
      if (!session) {
        if (!cancelled) setAuthStatus('signed-out')
        return
      }

      const cached = getCachedBusiness()
      if (cached && cached.ownerId === session.user.id) {
        await bootstrapBusiness(cached)
        if (!cancelled) {
          setBusiness(cached)
          setAuthStatus('ready')
        }
        return
      }

      if (!navigator.onLine) {
        if (!cancelled) setAuthStatus('needs-connection')
        return
      }

      try {
        const fetched = await getBusinessForCurrentUser()
        if (!fetched) {
          if (!cancelled) setAuthStatus('signed-out')
          return
        }
        await bootstrapBusiness(fetched)
        if (!cancelled) {
          setBusiness(fetched)
          setAuthStatus('ready')
        }
      } catch (sessionError) {
        if (!cancelled) {
          setBootError(sessionError instanceof Error ? sessionError.message : 'No se pudo cargar tu negocio')
        }
      }
    }

    void resolveSession()

    const unsubscribe = isSupabaseConfigured()
      ? onAuthStateChange((event) => {
          if (event === 'SIGNED_OUT') {
            setCurrentBusiness(null)
            clearCachedBusiness()
            setBusiness(null)
            setReady(false)
            setAuthStatus('signed-out')
          }
        })
      : () => {}

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  async function handleSignedUp(newBusiness: Business) {
    await bootstrapBusiness(newBusiness)
    setBusiness(newBusiness)
    setAuthStatus('ready')
  }

  async function handleSignOut() {
    await signOut()
  }

  useEffect(() => {
    if (authStatus !== 'ready') return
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
  }, [authStatus])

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

  // Si el tema o nombre del negocio cambió desde otro dispositivo, el pull
  // avisa por aquí para refrescar el estado local y reaplicar el tema.
  useEffect(() => {
    return subscribeBusinessChanges((updated) => {
      setBusiness(updated)
      applyTheme(updated.theme)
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

  const handleBusinessThemeChanged = useCallback((updated: Business) => {
    setBusiness(updated)
    applyTheme(updated.theme)
  }, [])

  if (authStatus === 'loading') {
    return (
      <main className="app app--centered">
        <p>Cargando…</p>
      </main>
    )
  }

  if (authStatus === 'no-backend') {
    return (
      <main className="app app--centered">
        <p className="form-error">
          Falta configurar Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) — sin esto no hay
          dónde iniciar sesión ni guardar tu negocio.
        </p>
      </main>
    )
  }

  if (authStatus === 'needs-connection') {
    return (
      <main className="app app--centered">
        <p className="form-error">
          Necesitas conexión la primera vez que inicias sesión en este dispositivo.
        </p>
      </main>
    )
  }

  if (authStatus === 'signed-out') {
    return <AuthScreen onSignedUp={handleSignedUp} />
  }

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
          <div className="hero__row">
            <div>
              <h1>{business?.name ?? 'Carta Offline'}</h1>
              <p className="muted">
                Menú y pedidos funcionan sin internet. Los pedidos se sincronizan solos al volver la conexión.
              </p>
              {business && (
                <p className="muted">
                  Carta para clientes:{' '}
                  <a href={`/menu/${business.slug}`} target="_blank" rel="noreferrer">
                    /menu/{business.slug}
                  </a>
                </p>
              )}
            </div>
            <button type="button" className="link-button" onClick={handleSignOut}>
              Cerrar sesión
            </button>
          </div>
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
          <button
            type="button"
            className={`tab ${view === 'appearance' ? 'tab--active' : ''}`}
            onClick={() => setView('appearance')}
          >
            Apariencia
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

        {view === 'appearance' && business && (
          <ThemeSettings business={business} onThemeChanged={handleBusinessThemeChanged} />
        )}
      </main>
    </div>
  )
}
