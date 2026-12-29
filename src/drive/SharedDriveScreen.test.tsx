import React from 'react'
import { act, render, waitFor } from '@testing-library/react-native'

const mockUseFileRowActions = jest.fn()
let mockCanWrite = true

const mockListeners = new Map<string, Set<() => void>>()
const mockClient = {
  on: (event: string, listener: () => void) => {
    if (!mockListeners.has(event)) mockListeners.set(event, new Set())
    mockListeners.get(event)?.add(listener)
  },
  removeListener: (event: string, listener: () => void) =>
    mockListeners.get(event)?.delete(listener)
}

jest.mock('expo-router', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
  useLocalSearchParams: () => ({ path: ['drive-1', 'sub'] })
}))
jest.mock('cozy-client', () => ({ useClient: () => mockClient }))
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
jest.mock('@/ui/AppBar', () => ({ AppBar: () => null }))
jest.mock('@/drive/CreateMenu', () => ({ CreateMenu: () => null }))
jest.mock('@/ui/FileListView', () => ({ FileListView: () => null }))
jest.mock('@/ui/FileRow', () => ({ FileRow: () => null }))
jest.mock('@/ui/FolderRow', () => ({ FolderRow: () => null }))
jest.mock('@/ui/ScreenContainer', () => ({
  ScreenContainer: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))
jest.mock('@/ui/useGuardedPush', () => ({ useGuardedPush: () => jest.fn() }))
jest.mock('@/ui/useTabBack', () => ({ useTabBack: () => jest.fn() }))
jest.mock('@/auth/useAuth', () => ({ useAuth: () => ({ logout: jest.fn() }) }))
jest.mock('@/network/useIsOnline', () => ({ useIsOnline: () => true }))
jest.mock('@/sharing/useHasWriteAccess', () => ({ useHasWriteAccess: () => mockCanWrite }))
jest.mock('@/files/sharedDrives', () => ({
  querySharedDriveFolder: jest.fn().mockResolvedValue({ folder: null, children: [] }),
  sharedDriveRowId: (d: { driveId: string }) => d.driveId
}))
jest.mock('@/files/sharedDriveReplication', () => ({
  getCachedSharedDrives: () => [
    { driveId: 'drive-1', name: 'Plans', rootFolderId: 'root', owner: false }
  ],
  registerSharedDrive: jest.fn().mockResolvedValue(undefined),
  syncSharedDrives: jest.fn().mockResolvedValue([])
}))
jest.mock('@/files/useFileRowActions', () => ({
  useFileRowActions: (options: unknown) => {
    mockUseFileRowActions(options)
    return { fileProps: () => ({}), folderProps: () => ({}), dialogs: null, notify: jest.fn() }
  }
}))

import { SharedDriveScreen } from './SharedDriveScreen'
import { querySharedDriveFolder } from '@/files/sharedDrives'

describe('SharedDriveScreen folder listing', () => {
  it('lists the folder again once a replication ends, so a move shows up', async () => {
    const { unmount } = render(<SharedDriveScreen basePath="/shared/drive" />)
    await waitFor(() => expect(querySharedDriveFolder).toHaveBeenCalled())
    ;(querySharedDriveFolder as jest.Mock).mockClear()

    act(() => mockListeners.get('pouchlink:sync:end')?.forEach(listener => listener()))

    await waitFor(() =>
      expect(querySharedDriveFolder).toHaveBeenCalledWith(
        mockClient,
        { driveId: 'drive-1', owner: false },
        'sub'
      )
    )
    unmount()
    expect(mockListeners.get('pouchlink:sync:end')?.size ?? 0).toBe(0)
  })
})

describe('SharedDriveScreen row actions', () => {
  beforeEach(() => mockUseFileRowActions.mockClear())

  it('offers moving within the drive to a member who can write to it', () => {
    mockCanWrite = true
    render(<SharedDriveScreen basePath="/shared/drive" />)
    expect(mockUseFileRowActions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        driveId: 'drive-1',
        can: { rename: false, delete: false, move: true }
      })
    )
  })

  it('does not offer moving to a read-only member', () => {
    mockCanWrite = false
    render(<SharedDriveScreen basePath="/shared/drive" />)
    expect(mockUseFileRowActions).toHaveBeenLastCalledWith(
      expect.objectContaining({ can: { rename: false, delete: false, move: false } })
    )
  })
})
