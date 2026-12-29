import React, { useState } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Appbar, Button, Portal, Text, useTheme } from 'react-native-paper'
import { useTranslation } from 'react-i18next'
import { useClient, useQuery } from 'cozy-client'

import { CozyIcon } from '@/ui/icons/CozyIcon'
import { ScreenContainer } from '@/ui/ScreenContainer'
import { useSheetTopInset } from '@/ui/sheetInset'
import { LoadingState } from '@/ui/LoadingState'
import { EmptyState } from '@/ui/EmptyState'
import { ErrorState } from '@/ui/ErrorState'
import { CreateFolderDialog } from '@/ui/CreateFolderDialog'
import { createFolder } from '@/files/createFolder'
import { isFirstLoad } from '@/client/queryLoading'
import {
  FileQueryResult,
  ROOT_DIR_ID,
  fileByIdQuery,
  fileByIdQueryAs,
  folderFilesQuery,
  folderFilesQueryAs,
  folderSubfoldersQuery,
  folderSubfoldersQueryAs
} from '@/client/queries'

import { useSideInset } from '@/ui/useSideInset'
import { sortFileList } from '@/files/sortFileList'
import { FolderPickerRow, FolderPickerRowItem } from './FolderPickerRow'
import { useDriveFolder } from './useDriveFolder'

const FOOTER_PADDING = 16

export interface FolderPickerSelection {
  _id: string
  name: string
}

export interface FolderPickerProps {
  currentFolderId: string
  title: string
  excludeIds: Set<string>
  confirmLabel: string
  isBusy: boolean
  onDrillIn: (item: FolderPickerRowItem) => void
  /** Takes the picker to the folder holding the one it is showing. */
  onNavigateUp: (parentId: string) => void
  onConfirm: (folder: FolderPickerSelection) => void
  onCancel: () => void
  /** Browses this shared drive instead of the user's own files. */
  driveId?: string
  /** Root folder of that drive: the picker goes no higher. */
  driveRootId?: string
}

export const FolderPicker = ({
  currentFolderId,
  title,
  excludeIds,
  confirmLabel,
  isBusy,
  onDrillIn,
  onNavigateUp,
  onConfirm,
  onCancel,
  driveId,
  driveRootId
}: FolderPickerProps) => {
  const { t } = useTranslation()
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const sideInset = useSideInset()
  const headerTopInset = useSheetTopInset()
  const client = useClient()
  const [creatingFolder, setCreatingFolder] = useState(false)

  const ownFiles = !driveId
  const folderLookup = useQuery(fileByIdQuery(currentFolderId), {
    as: fileByIdQueryAs(currentFolderId),
    enabled: ownFiles
  })
  const subfoldersQuery = useQuery(folderSubfoldersQuery(currentFolderId), {
    as: folderSubfoldersQueryAs(currentFolderId),
    enabled: ownFiles
  })
  const filesQuery = useQuery(folderFilesQuery(currentFolderId), {
    as: folderFilesQueryAs(currentFolderId),
    enabled: ownFiles
  })
  const drive = useDriveFolder(driveId, currentFolderId)

  const folderDoc = (
    ownFiles
      ? Array.isArray(folderLookup.data)
        ? folderLookup.data[0]
        : folderLookup.data
      : drive.folder
  ) as Pick<FileQueryResult, 'name' | 'dir_id'> | null | undefined
  const subfolders = ownFiles
    ? ((subfoldersQuery.data as FileQueryResult[] | null | undefined) ?? [])
    : drive.children.filter(c => c.type === 'directory')
  const files = ownFiles
    ? ((filesQuery.data as FileQueryResult[] | null | undefined) ?? [])
    : drive.children.filter(c => c.type === 'file')
  const items: FolderPickerRowItem[] = sortFileList([
    ...subfolders.map(d => ({ _id: d._id, name: d.name, type: 'directory' as const })),
    ...files.map(f => ({ _id: f._id, name: f.name, type: 'file' as const, mime: f.mime }))
  ])

  const isLoading = ownFiles
    ? isFirstLoad(folderLookup, subfoldersQuery)
    : drive.status === 'loading'
  const hasError = ownFiles
    ? folderLookup.fetchStatus === 'failed' || subfoldersQuery.fetchStatus === 'failed'
    : drive.status === 'failed'

  const folderName =
    ownFiles && currentFolderId === ROOT_DIR_ID ? t('drive.myDrive') : (folderDoc?.name ?? '')
  const canNavigateUp = ownFiles
    ? currentFolderId !== ROOT_DIR_ID
    : !!driveRootId && currentFolderId !== driveRootId && !!folderDoc?.dir_id

  const handleDrillIn = (item: FolderPickerRowItem): void => {
    if (item.type !== 'directory') return
    onDrillIn(item)
  }

  const handleCreateFolder = async (name: string): Promise<void> => {
    if (!client) throw new Error('No client')
    const created = await createFolder(client, name, currentFolderId, driveId)
    setCreatingFolder(false)
    // Auto-drill into the new folder via the router
    onDrillIn({ _id: created._id, name: created.name, type: 'directory' })
    if (ownFiles) void subfoldersQuery.fetch()
    else drive.reload()
  }

  const confirmDisabled = isBusy || excludeIds.has(currentFolderId)

  return (
    // Portal.Host scopes Paper's <Portal> (used by CreateFolderDialog) to the
    // picker's view tree. Without it, the dialog mounts into the app-level
    // PortalHost (below the iOS native pageSheet), and the user only sees the
    // dimmed backdrop without the dialog itself.
    <Portal.Host>
      <ScreenContainer>
        <Appbar.Header statusBarHeight={headerTopInset}>
          {canNavigateUp ? (
            <Appbar.Action
              isLeading
              animated={false}
              icon={p => (
                <CozyIcon name="previous" size={p?.size ?? 24} color={theme.colors.onSurface} />
              )}
              onPress={() => onNavigateUp(folderDoc?.dir_id ?? ROOT_DIR_ID)}
              accessibilityLabel={t('common.back')}
              testID="folder-picker-up"
            />
          ) : null}
          <Appbar.Content title={title} testID="folder-picker-title" />
          <Appbar.Action
            icon={p => <CozyIcon name="folderAdd" size={p?.size ?? 24} color={p?.color} />}
            accessibilityLabel={t('drive.move.newFolder')}
            onPress={() => setCreatingFolder(true)}
          />
        </Appbar.Header>
        <View testID="folder-picker-body" style={[styles.body, { marginHorizontal: sideInset }]}>
          <Text variant="titleSmall" numberOfLines={1} style={styles.folderName}>
            {folderName}
          </Text>
          {hasError ? (
            <ErrorState
              message={t('drive.preview.loadFailed')}
              onRetry={() => {
                if (!ownFiles) return drive.reload()
                void folderLookup.fetch()
                void subfoldersQuery.fetch()
                void filesQuery.fetch()
              }}
            />
          ) : isLoading ? (
            <LoadingState />
          ) : items.length === 0 ? (
            <EmptyState message={t('drive.emptyFolder')} />
          ) : (
            <FlatList
              data={items}
              keyExtractor={i => i._id}
              renderItem={({ item }) => (
                <FolderPickerRow
                  item={item}
                  disabled={item.type === 'file' || excludeIds.has(item._id)}
                  onPress={handleDrillIn}
                  testID={`folder-picker-row:${item.name}`}
                />
              )}
            />
          )}
        </View>
        <View
          testID="folder-picker-footer"
          style={[
            styles.footer,
            {
              backgroundColor: theme.colors.surfaceVariant,
              borderTopColor: theme.colors.outline,
              paddingBottom: insets.bottom + 12,
              paddingHorizontal: FOOTER_PADDING + sideInset
            }
          ]}
        >
          <Button mode="outlined" onPress={onCancel} style={styles.footerButton}>
            {t('common.cancel')}
          </Button>
          <Button
            mode="contained"
            testID="folder-picker-confirm"
            disabled={confirmDisabled}
            loading={isBusy}
            onPress={() => onConfirm({ _id: currentFolderId, name: folderName })}
            style={styles.footerButton}
          >
            {confirmLabel}
          </Button>
        </View>
        <CreateFolderDialog
          visible={creatingFolder}
          onDismiss={() => setCreatingFolder(false)}
          onSubmit={handleCreateFolder}
        />
      </ScreenContainer>
    </Portal.Host>
  )
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth
  },
  footerButton: { flex: 1 },
  folderName: { paddingHorizontal: 16, paddingVertical: 8 }
})
