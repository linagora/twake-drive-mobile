import { renderHook, waitFor } from '@testing-library/react-native'

const mockQueryFolder = jest.fn()
jest.mock('@/files/sharedDrives', () => ({
  querySharedDriveFolder: (...args: unknown[]) => mockQueryFolder(...args)
}))
const client = {}
jest.mock('cozy-client', () => ({ useClient: () => client }))

import { useDriveFolder } from './useDriveFolder'

describe('useDriveFolder', () => {
  beforeEach(() => mockQueryFolder.mockReset())

  it('reads the folder through the drive, as a member', async () => {
    mockQueryFolder.mockResolvedValue({
      folder: { _id: 'sub', name: 'Sub-A', dir_id: 'root' },
      children: [{ _id: 'f', name: 'a.txt', type: 'file' }]
    })
    const { result } = renderHook(() => useDriveFolder('drive-1', 'sub'))
    await waitFor(() => expect(result.current.status).toBe('loaded'))
    expect(mockQueryFolder).toHaveBeenCalledWith(
      client,
      { driveId: 'drive-1', owner: false },
      'sub'
    )
    expect(result.current.folder).toEqual({ _id: 'sub', name: 'Sub-A', dir_id: 'root' })
    expect(result.current.children).toHaveLength(1)
  })

  it('reports a failed read', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    mockQueryFolder.mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useDriveFolder('drive-1', 'sub'))
    await waitFor(() => expect(result.current.status).toBe('failed'))
  })

  it('reads nothing without a drive', () => {
    const { result } = renderHook(() => useDriveFolder(undefined, 'sub'))
    expect(mockQueryFolder).not.toHaveBeenCalled()
    expect(result.current.status).toBe('loaded')
  })
})
