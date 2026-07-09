import { db } from '../db/dexie'
import type { Business, BusinessTheme } from '../db/types'
import { cacheBusinessLocally, getCurrentBusinessId, setCurrentBusiness } from '../lib/session'

export async function updateBusinessTheme(theme: BusinessTheme): Promise<Business> {
  const id = getCurrentBusinessId()
  await db.businesses.update(id, {
    theme,
    updatedAt: new Date().toISOString(),
    synced: false,
  })

  const updated = await db.businesses.get(id)
  if (!updated) {
    throw new Error('No se encontró el negocio actual')
  }

  setCurrentBusiness(updated)
  cacheBusinessLocally(updated)
  return updated
}

export async function countUnsyncedBusiness(): Promise<number> {
  const id = getCurrentBusinessId()
  const business = await db.businesses.get(id)
  return business && !business.synced ? 1 : 0
}
