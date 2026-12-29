import { useCallback, useEffect, useState } from 'react'
import { useClient } from 'cozy-client'

import { querySharedDriveFolder, SharedDriveFile } from '@/files/sharedDrives'

export interface DriveFolderListing {
  folder: { _id: string; name: string; dir_id?: string } | null
  children: SharedDriveFile[]
  status: 'loading' | 'loaded' | 'failed'
  reload: () => void
}

/**
 * A folder of a shared drive the user is a member of, and its children: from
 * the drive's local replica once it exists, from the stack's drive route before.
 * Without a drive, nothing is read.
 */
export const useDriveFolder = (
  driveId: string | undefined,
  folderId: string
): DriveFolderListing => {
  const client = useClient()
  const [folder, setFolder] = useState<DriveFolderListing['folder']>(null)
  const [children, setChildren] = useState<SharedDriveFile[]>([])
  const [status, setStatus] = useState<DriveFolderListing['status']>(driveId ? 'loading' : 'loaded')

  const reload = useCallback(() => {
    if (!client || !driveId || !folderId) return
    setStatus('loading')
    querySharedDriveFolder(client, { driveId, owner: false }, folderId)
      .then(res => {
        setFolder(res.folder)
        setChildren(res.children)
        setStatus('loaded')
      })
      .catch(e => {
        console.error('[FolderPicker] querySharedDriveFolder failed', e)
        setStatus('failed')
      })
  }, [client, driveId, folderId])

  useEffect(reload, [reload])

  return { folder, children, status, reload }
}
