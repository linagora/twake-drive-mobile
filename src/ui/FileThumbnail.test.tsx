import React from 'react'
import { Image } from 'react-native'
import { render, waitFor } from '@testing-library/react-native'

const mockGet = jest.fn()
const mockCollection = jest.fn((..._args: unknown[]) => ({ get: mockGet }))
jest.mock('cozy-client', () => ({
  __esModule: true,
  useClient: () => ({
    getStackClient: () => ({
      uri: 'https://alice.example',
      collection: mockCollection
    })
  })
}))
let mockOnline = true
jest.mock('@/network/useIsOnline', () => ({ useIsOnline: () => mockOnline }))
jest.mock('@/ui/icons/FileTypeIcon', () => ({ FileTypeIcon: () => null }))

import { FileThumbnail } from './FileThumbnail'

const photo = { _id: 'img-1', name: 'sample.jpg', type: 'file' as const, class: 'image' }

test('fetches the thumbnail again once the network is back', async () => {
  mockOnline = false
  mockGet.mockRejectedValueOnce(new Error('Network request failed')).mockResolvedValue({
    data: { links: { tiny: '/files/img-1/thumbnails/tiny' } }
  })
  const view = () => <FileThumbnail file={photo} />

  const { rerender, UNSAFE_queryAllByType } = render(view())
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
  expect(UNSAFE_queryAllByType(Image)).toHaveLength(0)

  mockOnline = true
  rerender(view())
  await waitFor(() => expect(UNSAFE_queryAllByType(Image)).toHaveLength(1))
  expect(UNSAFE_queryAllByType(Image)[0].props.source).toEqual({
    uri: 'https://alice.example/files/img-1/thumbnails/tiny'
  })
})

test('does not ask the stack again for a file it refused', async () => {
  mockOnline = true
  mockGet.mockReset().mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }))
  const view = () => <FileThumbnail file={{ ...photo, _id: 'img-404' }} />

  const first = render(view())
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
  first.unmount()

  render(view())
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(mockGet).toHaveBeenCalledTimes(1)
})

test('asks the drive for the links of a file of a shared drive', async () => {
  mockOnline = true
  mockCollection.mockClear()
  const link = '/sharings/drives/drive-1/img-drive/thumbnails/secret/tiny'
  mockGet.mockReset().mockResolvedValue({ data: { links: { tiny: link } } })

  const { UNSAFE_queryAllByType } = render(
    <FileThumbnail file={{ ...photo, _id: 'img-drive' }} driveId="drive-1" />
  )

  await waitFor(() => expect(UNSAFE_queryAllByType(Image)).toHaveLength(1))
  expect(mockCollection).toHaveBeenCalledWith('io.cozy.files', { driveId: 'drive-1' })
  expect(UNSAFE_queryAllByType(Image)[0].props.source).toEqual({
    uri: `https://alice.example${link}`
  })
})

test('keeps what a drive refused apart from the same id outside it', async () => {
  mockOnline = true
  mockGet.mockReset().mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }))
  const file = { ...photo, _id: 'img-both' }

  const first = render(<FileThumbnail file={file} />)
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
  first.unmount()

  render(<FileThumbnail file={file} driveId="drive-1" />)
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2))
})
