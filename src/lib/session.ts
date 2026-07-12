import type { Business } from '../db/types'

// Estado de sesión a nivel de módulo — mismo patrón que sync/syncEngine.ts.
// Se fija una vez resuelto el negocio del usuario autenticado, en App.tsx.
let currentBusiness: Business | null = null

export function setCurrentBusiness(business: Business | null): void {
  currentBusiness = business
}

export function getCurrentBusiness(): Business | null {
  return currentBusiness
}

export function getCurrentBusinessId(): string {
  if (!currentBusiness) {
    throw new Error('No hay un negocio activo — inicia sesión primero.')
  }
  return currentBusiness.id
}

// Cache en localStorage (no IndexedDB: hace falta ANTES de poder abrir la
// base local por negocio) para poder arrancar sin red en un dispositivo que
// ya inició sesión antes — sin esto, cada carga de la app necesitaría
// conexión solo para saber a qué negocio pertenece la sesión.
const CACHE_KEY = 'carta-offline:business'

export function cacheBusinessLocally(business: Business): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(business))
  } catch {
    // localStorage no disponible (modo privado agresivo, cuota llena, etc.) —
    // no es crítico, solo se pierde el arranque instantáneo offline.
  }
}

export function getCachedBusiness(): Business | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? (JSON.parse(raw) as Business) : null
  } catch {
    return null
  }
}

export function clearCachedBusiness(): void {
  try {
    localStorage.removeItem(CACHE_KEY)
  } catch {
    // ignorar
  }
}

// --- Carta pública ----------------------------------------------------------
// El cliente anónimo no tiene sesión, así que no puede preguntarle a Supabase
// "¿a qué negocio pertenezco?". Guardamos el negocio por slug para poder abrir
// su base local (que se llama por businessId) sin red en visitas repetidas.
// Clave distinta a la del dueño: en el mismo navegador pueden convivir.
const PUBLIC_CACHE_PREFIX = 'carta-offline:public-business:'

export function cachePublicBusiness(slug: string, business: Business): void {
  try {
    localStorage.setItem(PUBLIC_CACHE_PREFIX + slug, JSON.stringify(business))
  } catch {
    // Sin localStorage solo se pierde el arranque offline en la primera carga.
  }
}

export function getCachedPublicBusiness(slug: string): Business | null {
  try {
    const raw = localStorage.getItem(PUBLIC_CACHE_PREFIX + slug)
    return raw ? (JSON.parse(raw) as Business) : null
  } catch {
    return null
  }
}
