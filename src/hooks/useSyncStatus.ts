import { useEffect, useState } from 'react'
import type { SyncStatus } from '../db/types'
import { getSyncStatusSnapshot, subscribeSyncStatus } from '../sync/syncEngine'

const defaultStatus: SyncStatus = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pendingCount: 0,
  state: 'idle',
  lastError: null,
  lastSyncedAt: null,
}

export function useSyncStatus(refreshKey = 0): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>(defaultStatus)

  useEffect(() => {
    return subscribeSyncStatus(setStatus)
  }, [])

  useEffect(() => {
    void getSyncStatusSnapshot().then(setStatus)
  }, [refreshKey])

  return status
}
