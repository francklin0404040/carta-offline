import type { SyncStatus } from '../db/types'
import { isSupabaseConfigured } from '../lib/supabase'

interface SyncStatusBarProps {
  status: SyncStatus
  onRetrySync: () => void
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(iso))
}

export function SyncStatusBar({ status, onRetrySync }: SyncStatusBarProps) {
  const supabaseReady = isSupabaseConfigured()

  let message = 'Todo sincronizado'
  let tone: 'ok' | 'warn' | 'error' | 'info' = 'ok'

  if (!status.isOnline) {
    message = `Sin conexión · ${status.pendingCount} pendiente(s) en cola local`
    tone = 'warn'
  } else if (!supabaseReady) {
    message = `Supabase sin configurar · ${status.pendingCount} pendiente(s) guardado(s) localmente`
    tone = 'info'
  } else if (status.state === 'syncing') {
    message = `Sincronizando… (${status.pendingCount} pendiente(s))`
    tone = 'info'
  } else if (status.pendingCount > 0) {
    message = `${status.pendingCount} pedido(s) pendiente(s) de sincronizar`
    tone = 'warn'
  } else if (status.state === 'error') {
    message = status.lastError ?? 'Error al sincronizar'
    tone = 'error'
  } else if (status.lastSyncedAt) {
    message = `Sincronizado · última vez ${formatTime(status.lastSyncedAt)}`
    tone = 'ok'
  }

  return (
    <header className={`sync-bar sync-bar--${tone}`}>
      <div className="sync-bar__content">
        <span className="sync-bar__dot" aria-hidden="true" />
        <p>{message}</p>
      </div>
      {status.isOnline && status.pendingCount > 0 && supabaseReady && (
        <button type="button" className="sync-bar__button" onClick={onRetrySync}>
          Reintentar ahora
        </button>
      )}
    </header>
  )
}
