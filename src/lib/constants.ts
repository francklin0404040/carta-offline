// ID fijo del negocio demo — coincide con supabase/schema.sql
export const DEMO_BUSINESS_ID = '00000000-0000-4000-8000-000000000001'

// Intervalo base de polling cuando hay conexión (ms)
export const SYNC_POLL_INTERVAL_MS = 10_000

// Espera máxima entre reintentos tras un error (ms)
export const SYNC_MAX_BACKOFF_MS = 60_000
