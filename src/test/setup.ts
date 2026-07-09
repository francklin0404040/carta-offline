import 'fake-indexeddb/auto'
import { initDbForBusiness } from '../db/dexie'
import { setCurrentBusiness } from '../lib/session'
import { DEFAULT_BUSINESS_THEME } from '../db/types'

const TEST_BUSINESS_ID = 'test-business'

initDbForBusiness(TEST_BUSINESS_ID)
setCurrentBusiness({
  id: TEST_BUSINESS_ID,
  ownerId: 'test-owner',
  name: 'Negocio de prueba',
  slug: 'negocio-de-prueba',
  theme: DEFAULT_BUSINESS_THEME,
  updatedAt: new Date().toISOString(),
  synced: true,
})
