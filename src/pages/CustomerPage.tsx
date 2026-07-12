import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { Business, CartLine, MenuItem, SyncStatus } from '../db/types'
import { initPublicDbForBusiness } from '../db/dexie'
import { useMenu } from '../hooks/useMenu'
import { cachePublicBusiness, getCachedPublicBusiness, setCurrentBusiness } from '../lib/session'
import { isSupabaseConfigured } from '../lib/supabase'
import { applyTheme } from '../lib/theme'
import { fetchPublicBusiness, syncPublicMenuToDexie } from '../services/publicMenuService'
import {
  runPublicSync,
  startPublicSyncEngine,
  subscribePublicMenuChanges,
  subscribePublicSyncStatus,
} from '../sync/publicSync'
import { MenuList } from '../components/MenuList'
import { OrderPanel } from '../components/OrderPanel'
import { SyncStatusBar } from '../components/SyncStatusBar'
import '../App.css'

// Negocio que se muestra en la raíz `/`. La app es multi-tenant (cada cuenta
// tiene su slug), así que `/` por sí sola no sabe qué carta mostrar: esta
// variable de entorno la fija. La ruta `/menu/:slug` sigue funcionando y tiene
// prioridad, para QRs de varios negocios sobre el mismo despliegue.
const CONFIGURED_SLUG = import.meta.env.VITE_BUSINESS_SLUG as string | undefined

type LoadState =
  | 'loading'
  | 'no-slug'
  | 'no-backend'
  | 'needs-connection'
  | 'not-found'
  | 'error'
  | 'ready'

export function CustomerPage() {
  const { slug: slugFromUrl } = useParams<{ slug?: string }>()
  const slug = slugFromUrl ?? CONFIGURED_SLUG

  const [state, setState] = useState<LoadState>('loading')
  const [business, setBusiness] = useState<Business | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [menuRefreshKey, setMenuRefreshKey] = useState(0)
  const [cartLines, setCartLines] = useState<CartLine[]>([])
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)

  const { categories, itemsByCategory, loading } = useMenu(menuRefreshKey)

  // Resuelve el negocio y deja lista su base local. El orden importa: primero
  // intentamos el cache (arranca sin red en visitas repetidas) y solo si no hay
  // nada pedimos la carta a Supabase.
  useEffect(() => {
    let cancelled = false

    async function bootstrap() {
      if (!isSupabaseConfigured()) {
        setState('no-backend')
        return
      }
      if (!slug) {
        setState('no-slug')
        return
      }

      const cached = getCachedPublicBusiness(slug)
      if (cached) {
        initPublicDbForBusiness(cached.id)
        setCurrentBusiness(cached)
        applyTheme(cached.theme)
        if (cancelled) return
        setBusiness(cached)
        setState('ready')
        setMenuRefreshKey((key) => key + 1)
        return
      }

      // Primera visita en este dispositivo: no hay nada cacheado que mostrar.
      // Ninguna PWA puede servir datos que nunca descargó.
      if (!navigator.onLine) {
        setState('needs-connection')
        return
      }

      try {
        const fetched = await fetchPublicBusiness(slug)
        if (cancelled) return
        if (!fetched) {
          setState('not-found')
          return
        }

        initPublicDbForBusiness(fetched.id)
        setCurrentBusiness(fetched)
        cachePublicBusiness(slug, fetched)
        applyTheme(fetched.theme)
        await syncPublicMenuToDexie(fetched.id)
        if (cancelled) return

        setBusiness(fetched)
        setState('ready')
        setMenuRefreshKey((key) => key + 1)
      } catch (bootError) {
        if (cancelled) return
        setErrorMessage(bootError instanceof Error ? bootError.message : 'No se pudo cargar la carta')
        setState('error')
      }
    }

    void bootstrap()

    return () => {
      cancelled = true
    }
  }, [slug])

  useEffect(() => {
    if (state !== 'ready' || !business) return
    return startPublicSyncEngine(business.id)
  }, [state, business])

  useEffect(() => {
    return subscribePublicSyncStatus(setSyncStatus)
  }, [])

  // El sync refresca la carta en segundo plano (precios, ítems agotados).
  useEffect(() => {
    return subscribePublicMenuChanges(() => {
      setMenuRefreshKey((key) => key + 1)
    })
  }, [])

  const handleAddItem = useCallback((menuItem: MenuItem) => {
    setConfirmation(null)
    setCartLines((previous) => {
      const existing = previous.find((line) => line.menuItem.id === menuItem.id)
      if (existing) {
        return previous.map((line) =>
          line.menuItem.id === menuItem.id ? { ...line, quantity: line.quantity + 1 } : line,
        )
      }
      return [...previous, { menuItem, quantity: 1 }]
    })
  }, [])

  const handleDecreaseItem = useCallback((menuItemId: string) => {
    setCartLines((previous) =>
      previous
        .map((line) =>
          line.menuItem.id === menuItemId ? { ...line, quantity: line.quantity - 1 } : line,
        )
        .filter((line) => line.quantity > 0),
    )
  }, [])

  // El pedido ya quedó guardado en IndexedDB (createOrderLocally). Empujarlo
  // ahora es solo un atajo: si no hay red, el motor lo reintenta al reconectar.
  const handleOrderCreated = useCallback(() => {
    setCartLines([])
    setConfirmation(
      navigator.onLine
        ? '¡Pedido enviado! Ya lo recibió la cocina.'
        : 'Pedido guardado. Se enviará solo cuando vuelva la conexión.',
    )
    void runPublicSync()
  }, [])

  const handleRetrySync = useCallback(() => {
    void runPublicSync()
  }, [])

  if (state === 'loading' || (state === 'ready' && loading)) {
    return (
      <main className="app app--centered">
        <p>Cargando carta…</p>
      </main>
    )
  }

  if (state === 'no-slug') {
    return (
      <main className="app app--centered">
        <p className="form-error">
          Falta configurar VITE_BUSINESS_SLUG para saber qué carta mostrar en la raíz. Mientras
          tanto, entra por /menu/tu-slug.
        </p>
      </main>
    )
  }

  if (state === 'no-backend') {
    return (
      <main className="app app--centered">
        <p className="form-error">Esta carta no está disponible.</p>
      </main>
    )
  }

  if (state === 'needs-connection') {
    return (
      <main className="app app--centered">
        <p className="form-error">
          Necesitas conexión la primera vez que abres esta carta. Después funciona sin internet.
        </p>
      </main>
    )
  }

  if (state === 'not-found') {
    return (
      <main className="app app--centered">
        <p className="form-error">No encontramos este menú.</p>
      </main>
    )
  }

  if (state === 'error') {
    return (
      <main className="app app--centered">
        <p className="form-error">{errorMessage}</p>
      </main>
    )
  }

  // Al cliente solo le mostramos la barra de sync cuando le dice algo útil:
  // que está sin conexión o que su pedido sigue en cola.
  const showSyncBar =
    syncStatus !== null &&
    (!syncStatus.isOnline || syncStatus.pendingCount > 0 || syncStatus.state === 'error')

  return (
    <div className="app">
      {showSyncBar && <SyncStatusBar status={syncStatus} onRetrySync={handleRetrySync} />}

      <main className="app__main">
        <header className="hero">
          <h1>{business?.name ?? 'Carta'}</h1>
          <p className="muted">Elige lo que quieras y haz tu pedido desde la mesa.</p>
        </header>

        {confirmation && <p className="sync-bar sync-bar--ok">{confirmation}</p>}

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
          </div>
        </div>
      </main>
    </div>
  )
}
