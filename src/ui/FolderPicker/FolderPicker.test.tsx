import { Appbar } from 'react-native-paper'
import { Platform, StatusBar, StyleSheet } from 'react-native'
import * as SafeArea from 'react-native-safe-area-context'
import React from 'react'
import { Provider as PaperProvider } from 'react-native-paper'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockUseQuery = jest.fn()

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))

jest.mock('cozy-client', () => ({
  __esModule: true,
  useClient: () => ({}),
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  Q: () => ({
    getById: () => ({}),
    where: () => ({
      partialIndex: () => ({
        indexFields: () => ({
          sortBy: () => ({ limitBy: () => ({}) })
        })
      })
    })
  })
}))

const mockUseDriveFolder = jest.fn()
jest.mock('./useDriveFolder', () => ({
  useDriveFolder: (...args: unknown[]) => mockUseDriveFolder(...args)
}))

jest.mock('@/files/createFolder', () => ({
  createFolder: jest.fn().mockResolvedValue({ _id: 'new-id', name: 'New', type: 'directory' })
}))

import { createFolder } from '@/files/createFolder'
import { ROOT_DIR_ID } from '@/client/queries'
import { FolderPicker } from './FolderPicker'

const wrap = (ui: React.ReactElement) => <PaperProvider>{ui}</PaperProvider>

const subfolder = (id: string, name: string) => ({
  _id: id,
  name,
  type: 'directory' as const
})

const file = (id: string, name: string) => ({
  _id: id,
  name,
  type: 'file' as const
})

const setupQueries = (folderName: string, children: ReadonlyArray<unknown>): void => {
  // 1st call: fileByIdQuery (the folder doc itself)
  // 2nd call: folderSubfoldersQuery
  // 3rd call: folderFilesQuery (we still show them disabled)
  const sequence = [
    {
      data: {
        _id: 'src',
        name: folderName,
        type: 'directory',
        dir_id: 'parent-of-src',
        path: '/' + folderName
      },
      fetchStatus: 'loaded',
      fetch: jest.fn()
    },
    {
      data: (children as any[]).filter((c: any) => c.type === 'directory'),
      fetchStatus: 'loaded',
      fetch: jest.fn()
    },
    {
      data: (children as any[]).filter((c: any) => c.type === 'file'),
      fetchStatus: 'loaded',
      fetch: jest.fn()
    }
  ]
  let i = 0
  mockUseQuery.mockImplementation(() => sequence[Math.min(i++, sequence.length - 1)])
}

const defaultProps = {
  currentFolderId: 'src',
  title: 'Move',
  excludeIds: new Set<string>(),
  confirmLabel: 'Move here',
  isBusy: false,
  onDrillIn: jest.fn(),
  onNavigateUp: jest.fn(),
  onConfirm: jest.fn(),
  onCancel: jest.fn()
}

describe('FolderPicker', () => {
  beforeEach(() => {
    mockUseQuery.mockReset()
    mockUseDriveFolder.mockReturnValue({
      folder: null,
      children: [],
      status: 'loaded',
      reload: jest.fn()
    })
    ;(createFolder as jest.Mock).mockClear()
    defaultProps.onDrillIn.mockReset()
    defaultProps.onNavigateUp.mockReset()
    defaultProps.onConfirm.mockReset()
    defaultProps.onCancel.mockReset()
  })

  it('renders its title, the current folder name and its subfolders', () => {
    setupQueries('Work', [subfolder('a', 'Q1'), subfolder('b', 'Q2')])
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" />))
    expect(screen.getByText('Move')).toBeOnTheScreen()
    expect(screen.getByText('Work')).toBeOnTheScreen()
    expect(screen.getByText('Q1')).toBeOnTheScreen()
    expect(screen.getByText('Q2')).toBeOnTheScreen()
  })

  it('disables "Move here" when current folder is in excludeIds', () => {
    setupQueries('Work', [])
    render(
      wrap(<FolderPicker {...defaultProps} currentFolderId="src" excludeIds={new Set(['src'])} />)
    )
    const button = screen.getByRole('button', { name: 'Move here' })
    expect(button.props.accessibilityState?.disabled).toBe(true)
  })

  it('calls onConfirm with the current folder on tap', () => {
    setupQueries('Work', [])
    const onConfirm = jest.fn()
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" onConfirm={onConfirm} />))
    fireEvent.press(screen.getByText('Move here'))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ _id: 'src', name: 'Work' }))
  })

  it('expose le testID du bouton de confirmation pour Maestro', () => {
    setupQueries('Work', [])
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" />))
    expect(screen.getByTestId('folder-picker-confirm')).toBeOnTheScreen()
  })

  it('calls onCancel when the Cancel button is tapped', () => {
    setupQueries('Work', [])
    const onCancel = jest.fn()
    render(wrap(<FolderPicker {...defaultProps} onCancel={onCancel} />))
    fireEvent.press(screen.getByText('common.cancel'))
    expect(onCancel).toHaveBeenCalled()
  })

  it('keeps its rows and buttons clear of a navigation bar on the side', () => {
    jest
      .spyOn(SafeArea, 'useSafeAreaInsets')
      .mockReturnValue({ top: 0, bottom: 0, left: 0, right: 48 })
    setupQueries('Work', [subfolder('a', 'Q1')])
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" />))
    expect(StyleSheet.flatten(screen.getByTestId('folder-picker-body').props.style)).toMatchObject({
      marginHorizontal: 48
    })
    expect(
      StyleSheet.flatten(screen.getByTestId('folder-picker-footer').props.style)
    ).toMatchObject({ paddingHorizontal: 16 + 48 })
    jest.restoreAllMocks()
  })

  it('orders folders, then files, by name as the drive does, accents included', () => {
    setupQueries('Work', [
      subfolder('a', 'Photos'),
      subfolder('b', 'Été 2026'),
      subfolder('c', 'documents'),
      file('f', 'zeta.txt'),
      file('g', 'Écrit.txt')
    ])
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" />))
    const rows = screen.getAllByTestId(/^folder-picker-row:(?!.*-content$)/)
    expect(rows.map(row => row.props.testID.replace('folder-picker-row:', ''))).toEqual([
      'documents',
      'Été 2026',
      'Photos',
      'Écrit.txt',
      'zeta.txt'
    ])
  })

  it('lists the files of the folder, so the user can tell where they are', () => {
    setupQueries('Work', [subfolder('a', 'Q1'), file('f', 'budget.xlsx')])
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" />))
    expect(screen.getByText('budget.xlsx')).toBeOnTheScreen()
  })

  it('does not walk into a file: only a folder can receive the move', () => {
    setupQueries('Work', [file('f', 'budget.xlsx')])
    const onDrillIn = jest.fn()
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" onDrillIn={onDrillIn} />))
    fireEvent.press(screen.getByText('budget.xlsx'))
    expect(onDrillIn).not.toHaveBeenCalled()
  })

  it('calls onDrillIn when a folder row is tapped', () => {
    setupQueries('Work', [subfolder('a', 'Q1')])
    const onDrillIn = jest.fn()
    render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" onDrillIn={onDrillIn} />))
    fireEvent.press(screen.getByText('Q1'))
    expect(onDrillIn).toHaveBeenCalledWith({ _id: 'a', name: 'Q1', type: 'directory' })
  })

  it('offers no way up from the root of the drive, and names it', () => {
    setupQueries('Work', [])
    render(wrap(<FolderPicker {...defaultProps} currentFolderId={ROOT_DIR_ID} />))
    expect(screen.queryByTestId('folder-picker-up')).toBeNull()
    expect(screen.getByText('drive.myDrive')).toBeOnTheScreen()
  })

  it('climbs to the folder holding this one, wherever the picker opened', () => {
    setupQueries('Work', [])
    const onNavigateUp = jest.fn()
    render(wrap(<FolderPicker {...defaultProps} onNavigateUp={onNavigateUp} />))
    fireEvent.press(screen.getByTestId('folder-picker-up'))
    expect(onNavigateUp).toHaveBeenCalledWith('parent-of-src')
  })

  it('opens the create-folder dialog when the "+ New folder" button is tapped', () => {
    setupQueries('Work', [])
    render(wrap(<FolderPicker {...defaultProps} />))
    fireEvent.press(screen.getByLabelText('drive.move.newFolder'))
    // CreateFolderDialog renders a title whose translation key is returned as-is.
    expect(screen.getByText('drive.createFolder.title')).toBeOnTheScreen()
  })

  describe('inside a shared drive', () => {
    const driveProps = { ...defaultProps, driveId: 'drive-1', driveRootId: 'drive-root' }
    const listDrive = (folder: { _id: string; name: string; dir_id?: string }) =>
      mockUseDriveFolder.mockReturnValue({
        folder,
        children: [subfolder('a', 'Plans'), file('f', 'notes.txt')],
        status: 'loaded',
        reload: jest.fn()
      })

    beforeEach(() => {
      mockUseDriveFolder.mockReset()
      setupQueries('Mine', [subfolder('mine', 'Not in the drive')])
    })

    it('lists the drive folder, not the user’s own folder of that id', () => {
      listDrive({ _id: 'sub', name: 'Sub-A', dir_id: 'drive-root' })
      render(wrap(<FolderPicker {...driveProps} currentFolderId="sub" />))
      expect(mockUseDriveFolder).toHaveBeenCalledWith('drive-1', 'sub')
      expect(screen.getByText('Sub-A')).toBeOnTheScreen()
      expect(screen.getByText('Plans')).toBeOnTheScreen()
      expect(screen.getByText('notes.txt')).toBeOnTheScreen()
      expect(screen.queryByText('Not in the drive')).toBeNull()
    })

    it('climbs to the folder holding this one inside the drive', () => {
      listDrive({ _id: 'sub', name: 'Sub-A', dir_id: 'drive-root' })
      render(wrap(<FolderPicker {...driveProps} currentFolderId="sub" />))
      fireEvent.press(screen.getByTestId('folder-picker-up'))
      expect(driveProps.onNavigateUp).toHaveBeenCalledWith('drive-root')
    })

    it('stops at the root of the drive, which stays a destination', () => {
      listDrive({ _id: 'drive-root', name: 'Plans drive', dir_id: 'bob-root' })
      render(wrap(<FolderPicker {...driveProps} currentFolderId="drive-root" />))
      expect(screen.queryByTestId('folder-picker-up')).toBeNull()
      expect(screen.getByText('Plans drive')).toBeOnTheScreen()
      fireEvent.press(screen.getByTestId('folder-picker-confirm'))
      expect(driveProps.onConfirm).toHaveBeenCalledWith({ _id: 'drive-root', name: 'Plans drive' })
    })

    it('creates a new folder inside the drive', async () => {
      listDrive({ _id: 'sub', name: 'Sub-A', dir_id: 'drive-root' })
      render(wrap(<FolderPicker {...driveProps} currentFolderId="sub" />))
      fireEvent.press(screen.getByLabelText('drive.move.newFolder'))
      fireEvent.changeText(screen.getByTestId('create-folder-name-input'), 'New')
      fireEvent.press(screen.getByTestId('create-folder-submit'))
      await waitFor(() =>
        expect(createFolder).toHaveBeenCalledWith(expect.anything(), 'New', 'sub', 'drive-1')
      )
    })
  })

  describe('the header and the status bar', () => {
    afterEach(() => {
      Platform.OS = 'ios'
    })

    it('leaves the top inset to the pageSheet on iOS', () => {
      setupQueries('Work', [])
      render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" />))
      expect(screen.UNSAFE_getByType(Appbar.Header).props.statusBarHeight).toBe(0)
    })

    it('keeps the header clear of the status bar on Android, which draws edge to edge', () => {
      Platform.OS = 'android'
      StatusBar.currentHeight = 24
      setupQueries('Work', [])
      render(wrap(<FolderPicker {...defaultProps} currentFolderId="src" />))
      expect(screen.UNSAFE_getByType(Appbar.Header).props.statusBarHeight).toBeGreaterThan(0)
    })
  })
})
