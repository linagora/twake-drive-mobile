import React from 'react'
import { Provider as PaperProvider } from 'react-native-paper'
import { act, fireEvent, render, screen } from '@testing-library/react-native'

const mockBack = jest.fn()
const mockPush = jest.fn()
let mockParams: { fileId: string; driveId?: string } = { fileId: 'f1' }

jest.mock('expo-router', () => ({
  __esModule: true,
  useRouter: () => ({ back: mockBack, push: mockPush, replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams
}))

const pdfFile = {
  _id: 'f1',
  name: 'demande.pdf',
  type: 'file',
  mime: 'application/pdf',
  links: { self: '/files/f1' }
}

// Drives which preview kind the screen renders. Flipped per test.
let mockKind = 'pdf'

// Drives what the file lookup resolves to. Flipped per test so the loading /
// loaded / failed branches can each be exercised.
let mockLookup: { data: unknown; fetchStatus: string } = { data: null, fetchStatus: 'loaded' }
const mockFetch = jest.fn()

const mockOpenEditor = jest.fn()
jest.mock('@/viewer/useWebEditor', () => ({ useWebEditor: () => mockOpenEditor }))
jest.mock('@/files/streamUrl', () => ({
  __esModule: true,
  getPreviewKind: () => mockKind,
  buildFileStreamSource: () => ({ uri: 'https://example.test/f1', headers: {} }),
  buildThumbnailUrl: () => null
}))

jest.mock('cozy-client', () => ({
  __esModule: true,
  useClient: () => ({}),
  useQuery: () => ({ ...mockLookup, fetch: mockFetch })
}))

jest.mock('@/client/queries', () => ({
  __esModule: true,
  fileByIdQuery: () => ({}),
  fileByIdQueryAs: () => undefined,
  TRASH_DIR_ID: 'io.cozy.files.trash-dir'
}))

// Native / heavy modules imported at load time — stub so the file resolves.
jest.mock('react-native-pdf', () => {
  const react = require('react')
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) => react.createElement('Pdf', props)
  }
})
jest.mock('expo-image', () => {
  const react = require('react')
  return {
    __esModule: true,
    Image: (props: Record<string, unknown>) => react.createElement('Image', props)
  }
})
jest.mock('expo-audio', () => ({
  __esModule: true,
  AudioModule: { setAudioModeAsync: jest.fn() },
  useAudioPlayer: () => ({ play: jest.fn(), pause: jest.fn() }),
  useAudioPlayerStatus: () => ({ isLoaded: false })
}))
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(),
  getInfoAsync: jest.fn().mockResolvedValue({ exists: false }),
  copyAsync: jest.fn()
}))
const mockOpenFileNatively = jest.fn()
jest.mock('@/files/openFile', () => ({
  openFileNatively: (...args: unknown[]) => mockOpenFileNatively(...args)
}))
jest.mock('@/files/audioSupport', () => ({ isUnsupportedAudio: () => false }))
jest.mock('@/offline/OfflineFilesStore', () => ({
  OfflineFilesStore: { isPinnedAndDownloaded: () => false }
}))
jest.mock('@/offline/FileSystemRepo', () => ({
  FileSystemRepo: { localPath: (id: string) => `file://${id}` }
}))
jest.mock('@/offline/useOfflineState', () => ({ useOfflineState: () => undefined }))
jest.mock('@/preview/VideoPreview', () => {
  const react = require('react')
  return { __esModule: true, VideoPreview: () => react.createElement('VideoPreview') }
})
jest.mock('@/ui/ZoomableImage', () => {
  const react = require('react')
  return { __esModule: true, ZoomableImage: () => react.createElement('ZoomableImage') }
})
jest.mock('@/ui/AppBar', () => {
  const react = require('react')
  return {
    __esModule: true,
    AppBar: (props: Record<string, unknown>) => react.createElement('AppBar', props)
  }
})
jest.mock('@/ui/icons/CozyIcon', () => {
  const react = require('react')
  return {
    __esModule: true,
    CozyIcon: (props: Record<string, unknown>) => react.createElement('CozyIcon', props)
  }
})

import PreviewScreen from './[fileId]'
import { NoCompatibleAppError } from '@/files/errors'
import { CHROME_VISIBLE_MS } from '@/ui/useAutoHidingChrome'

const wrap = (ui: React.ReactElement) => <PaperProvider>{ui}</PaperProvider>

describe('PreviewScreen', () => {
  beforeEach(() => {
    mockBack.mockReset()
    mockPush.mockReset()
    mockFetch.mockReset()
    mockKind = 'pdf'
    mockLookup = { data: pdfFile, fetchStatus: 'loaded' }
    mockParams = { fileId: 'f1' }
  })

  it('names a PDF and takes the user back from the floating chrome', () => {
    render(wrap(<PreviewScreen />))
    expect(screen.getByText('demande.pdf')).toBeOnTheScreen()
    fireEvent.press(screen.getByTestId('document-back-button'))
    expect(mockBack).toHaveBeenCalledTimes(1)
  })

  it('offers share, download and details over an image', () => {
    mockKind = 'image'
    render(wrap(<PreviewScreen />))
    expect(screen.getByTestId('document-share')).toBeOnTheScreen()
    expect(screen.getByTestId('document-download')).toBeOnTheScreen()
    fireEvent.press(screen.getByTestId('document-info'))
    expect(mockPush).toHaveBeenCalledWith('/metadata/f1')
  })

  it('carries the drive to the details of a file inside one', () => {
    mockKind = 'image'
    mockParams = { fileId: 'f1', driveId: 'drive-1' }
    render(wrap(<PreviewScreen />))
    fireEvent.press(screen.getByTestId('document-info'))
    expect(mockPush).toHaveBeenCalledWith('/metadata/f1?driveId=drive-1')
  })

  it('keeps the name and the way back on an image too', () => {
    mockKind = 'image'
    render(wrap(<PreviewScreen />))
    expect(screen.getByText('demande.pdf')).toBeOnTheScreen()
    expect(screen.getByTestId('document-back-button')).toBeOnTheScreen()
  })

  it('offers nothing but the way back on a file in the trash', () => {
    mockKind = 'image'
    mockLookup = { data: { ...pdfFile, trashed: true }, fetchStatus: 'loaded' }
    render(wrap(<PreviewScreen />))
    expect(screen.getByTestId('document-back-button')).toBeOnTheScreen()
    expect(screen.queryByTestId('document-share')).toBeNull()
    expect(screen.queryByTestId('document-download')).toBeNull()
    expect(screen.queryByTestId('document-info')).toBeNull()
  })

  it('keeps the first line of a text out from under the floating bar', () => {
    mockKind = 'text'
    render(wrap(<PreviewScreen />))
    expect(screen.getByTestId('document-content')).toHaveStyle({ paddingTop: 56 })
  })

  describe('over a text', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    // The room kept for the bar would otherwise stay as an empty band above the page.
    it('keeps the bar up', () => {
      mockKind = 'text'
      render(wrap(<PreviewScreen />))
      act(() => {
        jest.advanceTimersByTime(CHROME_VISIBLE_MS + 100)
      })
      expect(screen.getByTestId('document-chrome').props.pointerEvents).not.toBe('none')
    })
  })

  it('lets an image take the whole canvas under the bar', () => {
    mockKind = 'image'
    render(wrap(<PreviewScreen />))
    expect(screen.getByTestId('document-content')).toHaveStyle({ paddingTop: 0 })
  })

  // Regression: a lookup that ends without a document used to leave the screen
  // on the spinner forever, because only `loading` was treated as "not ready".
  describe('when the file lookup does not yield a document', () => {
    it('shows a retrying error state on a failed fetch', () => {
      mockLookup = { data: null, fetchStatus: 'failed' }
      render(wrap(<PreviewScreen />))
      expect(screen.getByText('drive.preview.loadFailed')).toBeOnTheScreen()
      fireEvent.press(screen.getByText('common.retry'))
      expect(mockFetch).toHaveBeenCalledTimes(1)
    })

    it('shows the error state when the fetch loaded nothing (file deleted)', () => {
      mockLookup = { data: null, fetchStatus: 'loaded' }
      render(wrap(<PreviewScreen />))
      expect(screen.getByText('drive.preview.loadFailed')).toBeOnTheScreen()
    })

    it('still shows the spinner while the fetch is in flight', () => {
      mockLookup = { data: null, fetchStatus: 'loading' }
      render(wrap(<PreviewScreen />))
      expect(screen.queryByText('drive.preview.loadFailed')).toBeNull()
    })
  })

  describe('a file only another app can open', () => {
    beforeEach(() => {
      mockKind = 'unsupported'
      mockOpenFileNatively.mockReset()
      jest.spyOn(console, 'error').mockImplementation(() => {})
    })
    afterEach(() => jest.restoreAllMocks())

    it('says no app can open it', async () => {
      mockOpenFileNatively.mockRejectedValueOnce(new NoCompatibleAppError())
      render(wrap(<PreviewScreen />))
      expect((await screen.findAllByText('drive.open.noApp')).length).toBeGreaterThan(0)
      expect(console.error).not.toHaveBeenCalled()
    })

    it('shows a translated message on any other failure', async () => {
      mockOpenFileNatively.mockRejectedValueOnce(new Error('kaboom'))
      render(wrap(<PreviewScreen />))
      expect((await screen.findAllByText('drive.preview.loadFailed')).length).toBeGreaterThan(0)
      expect(screen.queryByText('kaboom')).toBeNull()
    })
  })
})
