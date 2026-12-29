import React from 'react'
import { render, fireEvent, waitFor } from '@testing-library/react-native'
import { Provider as PaperProvider } from 'react-native-paper'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import i18n from '@/i18n'
import { SnackbarHost, SnackbarOutlet } from '@/ui/SnackbarHost'

const mockBack = jest.fn()
let mockParams: { ids: string; driveId?: string } = { ids: 'f1' }
const mockUseQuery = jest.fn()

// The nested Stack stands in for the picker: one button that moves into a folder.
jest.mock('expo-router', () => ({
  __esModule: true,
  useRouter: () => ({ back: mockBack, canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
  Stack: () => {
    const { Button } = require('react-native-paper')
    const ctx = require('@/drive/moveContext').useMoveContext()
    return <Button onPress={() => ctx.onConfirm({ _id: 'dest1', name: 'Docs' })}>Move here</Button>
  }
}))

jest.mock('cozy-client', () => ({
  __esModule: true,
  useClient: () => ({}),
  useQuery: (...args: unknown[]) => mockUseQuery(...args)
}))
jest.mock('@/client/queries', () => ({
  filesByIdsQuery: jest.fn(() => ({ ids: true })),
  filesByIdsQueryAs: jest.fn(() => 'by-ids'),
  fileByIdQuery: (id: string) => ({ id, sharingById: (sharingId: string) => ({ id, sharingId }) }),
  fileByIdQueryAs: (id: string) => `file-${id}`
}))
jest.mock('@/files/moveEntry', () => ({ moveEntry: jest.fn().mockResolvedValue(undefined) }))
const mockOptimistic = jest.fn(() => jest.fn())
jest.mock('@/files/optimisticFiles', () => ({
  optimisticFiles: (...args: unknown[]) => mockOptimistic(...(args as []))
}))

import { moveEntry } from '@/files/moveEntry'
import MoveLayout from './_layout'

const Harness = ({ open }: { open: boolean }) => (
  <PaperProvider>
    <SafeAreaProvider>
      <SnackbarHost>
        <SnackbarOutlet />
        {open && <MoveLayout />}
      </SnackbarHost>
    </SafeAreaProvider>
  </PaperProvider>
)

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

beforeEach(() => {
  mockParams = { ids: 'f1' }
  mockBack.mockClear()
  mockOptimistic.mockClear()
  ;(moveEntry as jest.Mock).mockReset().mockResolvedValue(undefined)
  mockUseQuery.mockReturnValue({
    data: [{ _id: 'f1', name: 'a.txt', type: 'file', dir_id: 'root' }],
    fetchStatus: 'loaded',
    fetch: jest.fn()
  })
})

test('the move confirmation outlives the sheet it closes', async () => {
  const { getByText, rerender } = render(<Harness open />)
  fireEvent.press(getByText('Move here'))
  await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1))
  rerender(<Harness open={false} />)
  expect(getByText('File moved')).toBeTruthy()
})

describe('in a shared drive', () => {
  beforeEach(() => {
    mockParams = { ids: 'f1', driveId: 'drive-1' }
  })

  test('reads the item through its drive and moves it there', async () => {
    const { getByText } = render(<Harness open />)
    expect(mockUseQuery).toHaveBeenCalledWith(
      { id: 'f1', sharingId: 'drive-1' },
      expect.objectContaining({ driveId: 'drive-1' })
    )
    fireEvent.press(getByText('Move here'))
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1))
    expect(moveEntry).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ _id: 'f1', name: 'a.txt', dir_id: 'root' }),
      'dest1',
      { force: true, driveId: 'drive-1' }
    )
    expect(mockOptimistic).not.toHaveBeenCalled()
  })

  test('says the drive does not let the user move, and keeps the picker open', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    ;(moveEntry as jest.Mock).mockRejectedValue(Object.assign(new Error('nope'), { status: 403 }))
    const { getByText, findByText } = render(<Harness open />)
    fireEvent.press(getByText('Move here'))
    expect(await findByText(i18n.t('drive.move.errorNoAccess'))).toBeTruthy()
    expect(mockBack).not.toHaveBeenCalled()
  })

  test('falls back to the generic message for any other refusal', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    ;(moveEntry as jest.Mock).mockRejectedValue(Object.assign(new Error('nope'), { status: 412 }))
    const { getByText, findByText } = render(<Harness open />)
    fireEvent.press(getByText('Move here'))
    expect(await findByText('Move failed')).toBeTruthy()
    expect(mockBack).not.toHaveBeenCalled()
  })
})
