import React from 'react'
import { render } from '@testing-library/react-native'

const mockFileRow = jest.fn()
const mockFileGridItem = jest.fn()
const mockIsGrid = jest.fn<boolean, []>()

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('@/auth/useAuth', () => ({ useAuth: () => ({ logout: jest.fn() }) }))
jest.mock('@/files/useOpenFile', () => ({ useOpenFile: () => jest.fn() }))
jest.mock('@/files/useFileRowActions', () => ({
  useFileRowActions: () => ({ fileProps: () => ({}), folderProps: () => ({}), dialogs: null })
}))
jest.mock('@/ui/useGridLayout', () => ({
  useGridLayout: () => ({ isGrid: mockIsGrid(), numColumns: 2 })
}))
jest.mock('@/ui/AppBar', () => ({ AppBar: () => null }))
jest.mock('@/ui/FileListToolbar', () => ({ FileListToolbar: () => null }))
jest.mock('@/ui/ScreenContainer', () => ({
  ScreenContainer: ({ children }: { children: React.ReactNode }) => children
}))
jest.mock('@/ui/FileListView', () => ({
  FileListView: ({
    items,
    renderItem
  }: {
    items: unknown[]
    renderItem: (info: { item: unknown }) => React.ReactElement
  }) => {
    const { Fragment, createElement } = require('react')
    return items.map((item, i) => createElement(Fragment, { key: i }, renderItem({ item })))
  }
}))
jest.mock('@/ui/FileRow', () => ({
  FileRow: (props: unknown) => {
    mockFileRow(props)
    return null
  }
}))
jest.mock('@/ui/FileGridItem', () => ({
  FileGridItem: (props: unknown) => {
    mockFileGridItem(props)
    return null
  }
}))

import { PersonalRecentsList } from './PersonalRecentsList'

const driveFile = {
  _id: 'file-1',
  _type: 'io.cozy.files',
  name: 'photo.jpg',
  type: 'file',
  class: 'image',
  driveId: 'drive-1'
}

const renderList = (): void => {
  render(
    <PersonalRecentsList
      rows={[driveFile] as never}
      isLoading={false}
      isRefreshing={false}
      isOffline={false}
      error={null}
      onRetry={jest.fn()}
      onRefresh={jest.fn()}
      onEndReached={jest.fn()}
    />
  )
}

beforeEach(() => jest.clearAllMocks())

describe('PersonalRecentsList', () => {
  it('hands the drive of a shared drive file to its row', () => {
    mockIsGrid.mockReturnValue(false)
    renderList()
    expect(mockFileRow).toHaveBeenCalledWith(expect.objectContaining({ driveId: 'drive-1' }))
  })

  it('hands the drive of a shared drive file to its grid tile', () => {
    mockIsGrid.mockReturnValue(true)
    renderList()
    expect(mockFileGridItem).toHaveBeenCalledWith(expect.objectContaining({ driveId: 'drive-1' }))
  })
})
