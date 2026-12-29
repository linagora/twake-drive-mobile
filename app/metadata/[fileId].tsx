import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Image, ScrollView, StyleSheet, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Button, Divider, Portal, Snackbar, Text, useTheme } from 'react-native-paper'
import { Switch } from '@/ui/Switch'
import { format } from 'date-fns'
import { useTranslation } from 'react-i18next'
import { useClient, useQuery } from 'cozy-client'

import { ScreenContainer } from '@/ui/ScreenContainer'
import { useSideInset } from '@/ui/useSideInset'
import { LoadingState } from '@/ui/LoadingState'
import { ErrorState } from '@/ui/ErrorState'
import { FileThumbnail } from '@/ui/FileThumbnail'
import { RenameDialog } from '@/ui/RenameDialog'
import { ConfirmDeleteDialog } from '@/ui/ConfirmDeleteDialog'
import { formatFileSize } from '@/utils/formatters'
import { dateLocaleForLanguage } from '@/i18n/dateLocale'
import { useOpenFile } from '@/files/useOpenFile'
import { surfaceOpenError } from '@/files/errors'
import { renameEntry } from '@/files/renameEntry'
import { optimisticFiles } from '@/files/optimisticFiles'
import { softDeleteEntry } from '@/files/deleteFile'
import { isCozyNoteFile, isDocsNoteFile, isOfficeFile } from '@/files/fileTypes'
import { fileByIdQuery, fileByIdQueryAs, FileQueryResult } from '@/client/queries'
import { useIsOnline } from '@/network/useIsOnline'
import { useOfflineState } from '@/offline/useOfflineState'
import { useOfflineActions } from '@/offline/useOfflineActions'
import { isKeepOfflineEnabled } from '@/offline/keepOfflineFlag'
import { FileSystemRepo } from '@/offline/FileSystemRepo'
import { fileOwnerLabel } from '@/files/fileOwner'
import { useCurrentUser } from '@/account/useCurrentUser'
import { useHasWriteAccess } from '@/sharing/useHasWriteAccess'

// Brief delay so the success snackbar is visible before the modal dismisses.
const SNACKBAR_DISMISS_DELAY_MS = 600

const Row = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.row}>
    <Text variant="labelMedium" style={styles.label}>
      {label}
    </Text>
    <Text variant="bodyMedium" style={styles.value}>
      {value}
    </Text>
  </View>
)

export default function MetadataRoute() {
  const router = useRouter()
  const { t, i18n } = useTranslation()
  const theme = useTheme()
  const sideInset = useSideInset()
  const client = useClient()
  const isOnline = useIsOnline()
  const currentUser = useCurrentUser()
  const openFile = useOpenFile()
  const { fileId, driveId } = useLocalSearchParams<{ fileId: string; driveId?: string }>()

  // A file from a shared drive lives in that drive's own database, which the
  // driveId option is what reaches; until the drive has replicated, the stack
  // serves it, and naming the drive on the query is what reaches its route.
  const fileQuery = fileByIdQuery(fileId ?? '')
  const fileLookup = useQuery(driveId ? fileQuery.sharingById(driveId) : fileQuery, {
    as: driveId
      ? `${fileByIdQueryAs(fileId ?? '')}/drive/${driveId}`
      : fileByIdQueryAs(fileId ?? ''),
    enabled: !!fileId,
    ...(driveId ? { driveId } : {})
  })
  const lookupData = fileLookup.data
  const file = (Array.isArray(lookupData) ? lookupData[0] : lookupData) as
    | FileQueryResult
    | null
    | undefined

  const offlineEntry = useOfflineState(fileId ?? undefined)
  const { pin, unpin } = useOfflineActions()
  // Keeping offline goes through the user's own routes, not a drive's.
  const keepOfflineEnabled = isKeepOfflineEnabled() && !driveId
  // A drive member moves within the drive, which only a writer may do.
  const canWriteDrive = useHasWriteAccess(file?.dir_id, driveId)
  const canMove = !driveId || canWriteDrive
  const isPinned = !!offlineEntry
  const togglePin = (): void => {
    if (!file) return
    if (isPinned) void unpin(file._id)
    else pin({ _id: file._id, name: file.name, size: file.size ?? null })
  }

  const [opening, setOpening] = useState(false)
  const [openError, setOpenError] = useState<string | null>(null)
  const [renameVisible, setRenameVisible] = useState(false)
  const [deleteVisible, setDeleteVisible] = useState(false)
  const [mutating, setMutating] = useState(false)
  const [snackbar, setSnackbar] = useState<string | null>(null)

  const close = useCallback((): void => {
    if (router.canGoBack()) router.back()
  }, [router])

  // Cancelled on unmount: once the sheet is gone, its back() would pop the screen behind it.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelClose = (): void => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }
  const closeAfterSnackbar = (): void => {
    cancelClose()
    closeTimer.current = setTimeout(close, SNACKBAR_DISMISS_DELAY_MS)
  }
  useEffect(() => cancelClose, [])

  const onOpen = async (): Promise<void> => {
    if (!file) return
    // A web editor opens over the sheet: dismissing the sheet under it would drop it on iOS.
    cancelClose()
    setOpening(true)
    setOpenError(null)
    try {
      await openFile(file, { driveId, closeSheet: close })
    } catch (e) {
      surfaceOpenError(e, setOpenError, t, 'MetadataScreen')
    } finally {
      setOpening(false)
    }
  }

  const onShare = (): void => {
    if (!file) return
    router.replace(driveId ? `/share/${file._id}?driveId=${driveId}` : `/share/${file._id}`)
  }

  const onRenameSubmit = async (newName: string): Promise<void> => {
    if (!client || !file) return
    setMutating(true)
    const revert = optimisticFiles(client, [{ ...file, name: newName }])
    try {
      await renameEntry(client, file._id, newName)
      setRenameVisible(false)
      setSnackbar(
        t(file.type === 'directory' ? 'drive.rename.successFolder' : 'drive.rename.successFile')
      )
      closeAfterSnackbar()
    } catch (e) {
      revert()
      throw e
    } finally {
      setMutating(false)
    }
  }

  const onDeleteConfirm = async (): Promise<void> => {
    if (!client || !file) return
    setMutating(true)
    try {
      await softDeleteEntry(client, {
        _id: file._id,
        _rev: file._rev,
        name: file.name,
        type: file.type
      })
      setDeleteVisible(false)
      setSnackbar(
        t(file.type === 'directory' ? 'drive.delete.successFolder' : 'drive.delete.successFile')
      )
      closeAfterSnackbar()
    } catch (e) {
      setSnackbar(t('drive.delete.errorGeneric'))
    } finally {
      setMutating(false)
    }
  }

  if (fileLookup.fetchStatus === 'loading' && !file) {
    return (
      <Portal.Host>
        <ScreenContainer sheet>
          <LoadingState />
        </ScreenContainer>
      </Portal.Host>
    )
  }
  if (!file) {
    return (
      <Portal.Host>
        <ScreenContainer sheet>
          <ErrorState message={t('drive.preview.loadFailed')} onRetry={() => fileLookup.fetch()} />
        </ScreenContainer>
      </Portal.Host>
    )
  }

  return (
    <Portal.Host>
      <ScreenContainer sheet>
        <ScrollView
          style={{ marginHorizontal: sideInset }}
          contentContainerStyle={styles.container}
        >
          <View style={styles.header}>
            {isPinned && offlineEntry?.state === 'downloaded' && file.class === 'image' ? (
              <Image
                source={{ uri: FileSystemRepo.localPath(file._id) }}
                style={styles.localPreview}
                resizeMode="contain"
                accessibilityLabel={file.name}
                accessibilityIgnoresInvertColors
              />
            ) : (
              <FileThumbnail file={file} size={120} driveId={driveId} />
            )}
            <Text variant="titleMedium" style={styles.name}>
              {file.name}
            </Text>
          </View>
          {keepOfflineEnabled ? (
            <>
              <Divider />
              <View style={styles.toggleRow}>
                <Text style={styles.toggleLabel}>{t('drive.offline.keepOffline')}</Text>
                <Switch
                  value={isPinned}
                  onValueChange={togglePin}
                  disabled={!isPinned && !isOnline}
                />
              </View>
              {!isPinned && !isOnline ? (
                <Text style={[styles.toggleHelper, { color: theme.colors.outline }]}>
                  {t('drive.offline.disabledOffline')}
                </Text>
              ) : null}
            </>
          ) : null}
          <Divider />
          <Row label={t('drive.fileMeta.type')} value={file.mime ?? '—'} />
          <Row label={t('drive.fileMeta.size')} value={formatFileSize(file.size)} />
          <Row
            label={t('drive.fileMeta.modified')}
            value={
              file.updated_at
                ? format(new Date(file.updated_at), 'PPp', {
                    locale: dateLocaleForLanguage(i18n.language)
                  })
                : '—'
            }
          />
          <Row label={t('drive.fileMeta.path')} value={file.path ?? '—'} />
          <Row
            label={t('drive.fileMeta.owner')}
            value={fileOwnerLabel(file, currentUser, client?.getStackClient?.()?.uri) ?? '—'}
          />
          <View style={styles.footer}>
            <Button
              mode="contained"
              onPress={onOpen}
              loading={opening}
              disabled={opening || (!isOnline && offlineEntry?.state !== 'downloaded')}
              icon="open-in-new"
            >
              {t('drive.fileMeta.open')}
            </Button>
            {openError ? (
              <Text variant="bodySmall" style={[styles.errorText, { color: theme.colors.error }]}>
                {openError}
              </Text>
            ) : null}
            <Button mode="outlined" onPress={onShare} icon="share-variant" disabled={!isOnline}>
              {t('drive.fileMeta.share')}
            </Button>
            {canMove ? (
              <Button
                mode="outlined"
                onPress={() =>
                  router.replace(
                    driveId ? `/move/${file._id}?driveId=${driveId}` : `/move/${file._id}`
                  )
                }
                icon="folder-move-outline"
                disabled={!isOnline}
              >
                {t('drive.fileMeta.move')}
              </Button>
            ) : null}
            {/* The list of a shared drive offers neither renaming nor deleting
                on its files. */}
            {driveId ? null : (
              <>
                <Button
                  mode="outlined"
                  onPress={() => setRenameVisible(true)}
                  icon="pencil-outline"
                  disabled={!isOnline}
                >
                  {t('drive.fileMeta.rename')}
                </Button>
                <Button
                  mode="outlined"
                  onPress={() => setDeleteVisible(true)}
                  icon="trash-can-outline"
                  textColor={theme.colors.error}
                  disabled={!isOnline}
                >
                  {t('drive.fileMeta.delete')}
                </Button>
              </>
            )}
            {!isOnline ? (
              <Text variant="bodySmall" style={[styles.hint, { color: theme.colors.outline }]}>
                {t('drive.offline.requiresOnline')}
              </Text>
            ) : null}
            <Button mode="outlined" onPress={close}>
              {t('common.close')}
            </Button>
          </View>
        </ScrollView>
        <RenameDialog
          visible={renameVisible}
          initialName={file.name}
          type={file.type}
          onDismiss={() => (mutating ? undefined : setRenameVisible(false))}
          onSubmit={onRenameSubmit}
        />
        <ConfirmDeleteDialog
          visible={deleteVisible}
          target={file}
          loading={mutating}
          onConfirm={() => void onDeleteConfirm()}
          onDismiss={() => (mutating ? undefined : setDeleteVisible(false))}
        />
        <Snackbar visible={!!snackbar} onDismiss={() => setSnackbar(null)} duration={3000}>
          {snackbar ?? ''}
        </Snackbar>
      </ScreenContainer>
    </Portal.Host>
  )
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 16, paddingBottom: 32 },
  header: { alignItems: 'center', paddingVertical: 16, gap: 8 },
  localPreview: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 8,
    backgroundColor: '#00000010'
  },
  name: { textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12 },
  label: { flex: 1 },
  value: { flex: 2, textAlign: 'right' },
  footer: { marginTop: 24, gap: 8 },
  errorText: { textAlign: 'center' },
  hint: { textAlign: 'center', marginTop: 4 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8
  },
  toggleLabel: { fontSize: 14 },
  toggleHelper: { fontSize: 12, paddingBottom: 8 }
})
