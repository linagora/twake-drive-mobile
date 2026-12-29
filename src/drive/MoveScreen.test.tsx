import React from 'react'
import { render } from '@testing-library/react-native'

const mockPush = jest.fn()
const mockPicker = jest.fn()
let mockCtx: Record<string, unknown> = {}

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => false })
}))
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
jest.mock('@/drive/moveContext', () => ({ useMoveContext: () => mockCtx }))
jest.mock('@/files/sharedDriveReplication', () => ({
  getCachedSharedDrives: () => [{ driveId: 'drive-1', rootFolderId: 'drive-root' }]
}))
jest.mock('@/ui/FolderPicker', () => ({
  FolderPicker: (props: Record<string, unknown>) => {
    mockPicker(props)
    return null
  }
}))

import { MoveScreen } from './MoveScreen'

const doc = { _id: 'f1', name: 'a.txt', type: 'file', dir_id: 'sub' }
const lastPickerProps = (): Record<string, (...a: unknown[]) => void> =>
  mockPicker.mock.calls[mockPicker.mock.calls.length - 1][0]

describe('MoveScreen', () => {
  beforeEach(() => {
    mockPush.mockClear()
    mockPicker.mockClear()
  })

  it('browses the drive the item is in, up to its root, and keeps the drive while walking', () => {
    mockCtx = { idList: ['f1'], driveId: 'drive-1', firstDoc: doc, isLoading: false }
    render(<MoveScreen pathSegments={[]} />)
    expect(lastPickerProps()).toEqual(
      expect.objectContaining({
        driveId: 'drive-1',
        driveRootId: 'drive-root',
        currentFolderId: 'sub'
      })
    )
    lastPickerProps().onDrillIn({ _id: 'a1' })
    expect(mockPush).toHaveBeenCalledWith('/move/f1/a1?driveId=drive-1')
  })

  it('leaves a move in the user’s own files as it is', () => {
    mockCtx = { idList: ['f1'], firstDoc: doc, isLoading: false }
    render(<MoveScreen pathSegments={[]} />)
    expect(lastPickerProps()).toEqual(
      expect.objectContaining({ driveId: undefined, driveRootId: undefined })
    )
    lastPickerProps().onDrillIn({ _id: 'a1' })
    expect(mockPush).toHaveBeenCalledWith('/move/f1/a1')
  })
})
