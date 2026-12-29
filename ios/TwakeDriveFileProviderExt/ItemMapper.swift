import Foundation
import FileProvider
import UniformTypeIdentifiers

/// Conforms to the NSFileProviderItem protocol (pure/testable — no live extension).
/// Must be a class, not a struct: NSFileProviderItem refines NSObjectProtocol (an @objc
/// protocol), so a value type cannot conform (confirmed by xcodebuild: a `struct` here fails
/// with "non-class type 'FileProviderItem' cannot conform to class protocol
/// 'NSFileProviderItemProtocol'/'NSObjectProtocol'").
final class FileProviderItem: NSObject, NSFileProviderItem {
  let itemIdentifier: NSFileProviderItemIdentifier
  let parentItemIdentifier: NSFileProviderItemIdentifier
  let filename: String
  let contentType: UTType
  let capabilities: NSFileProviderItemCapabilities
  let documentSize: NSNumber?
  let contentModificationDate: Date?
  let itemVersion: NSFileProviderItemVersion
  var isTrashed: Bool { false }

  init(
    itemIdentifier: NSFileProviderItemIdentifier,
    parentItemIdentifier: NSFileProviderItemIdentifier,
    filename: String,
    contentType: UTType,
    capabilities: NSFileProviderItemCapabilities,
    documentSize: NSNumber?,
    contentModificationDate: Date?,
    itemVersion: NSFileProviderItemVersion
  ) {
    self.itemIdentifier = itemIdentifier
    self.parentItemIdentifier = parentItemIdentifier
    self.filename = filename
    self.contentType = contentType
    self.capabilities = capabilities
    self.documentSize = documentSize
    self.contentModificationDate = contentModificationDate
    self.itemVersion = itemVersion
  }
}

enum ItemMapper {
  static let rootDocID = "io.cozy.files.root-dir"                       // DocumentMapper.ROOT_DOC_ID
  static let trashDocID = "io.cozy.files.trash-dir"
  static let hiddenIDs: Set<String> = [trashDocID, "io.cozy.files.shared-drives-dir"]

  static func isHidden(_ id: String) -> Bool { hiddenIDs.contains(id) }

  /// The folder to move an item to once Files has moved it to `parent`, or nil to leave it.
  /// Files sends the root for an item it did not trash itself or whose folder is gone: a
  /// restored item then stays in the folder the stack put it back in, as on the web. The
  /// cost: dragging a trashed item to the root also puts it back in its folder.
  static func moveTarget(parent: NSFileProviderItemIdentifier, wasTrashed: Bool, dirId: String?) -> String? {
    if wasTrashed && parent == .rootContainer { return nil }
    let target = parent == .rootContainer ? rootDocID : parent.rawValue
    return target == dirId ? nil : target
  }

  static func identifier(for id: String) -> NSFileProviderItemIdentifier {
    switch id {
    case rootDocID: return .rootContainer
    case trashDocID: return .trashContainer
    default: return NSFileProviderItemIdentifier(id)
    }
  }

  /// The folder Files shows as the provider's "Recently Deleted", backed by the cozy trash.
  static let trashItem = FileProviderItem(
    itemIdentifier: .trashContainer,
    parentItemIdentifier: .rootContainer,
    filename: "Trash",
    contentType: .folder,
    capabilities: [.allowsReading, .allowsContentEnumerating],
    documentSize: nil,
    contentModificationDate: nil,
    itemVersion: NSFileProviderItemVersion(contentVersion: Data("trash".utf8), metadataVersion: Data("trash".utf8))
  )

  static func item(from f: CozyFile) -> FileProviderItem {
    let parent: NSFileProviderItemIdentifier = f.dirId.map { identifier(for: $0) } ?? .rootContainer
    let type: UTType = f.isDir
      ? .folder
      : (f.mime.flatMap { UTType(mimeType: $0) } ?? .data)

    // Trashed items keep .allowsTrashing: without it, Files offers no "Recover" on them
    // in Recently Deleted (seen on iOS 26.3, not documented by Apple).
    var caps: NSFileProviderItemCapabilities = [.allowsReading, .allowsDeleting, .allowsRenaming, .allowsReparenting, .allowsTrashing]
    if f.isDir {
      caps.insert(.allowsAddingSubItems)
      caps.insert(.allowsContentEnumerating)
    } else {
      caps.insert(.allowsWriting)
    }

    // Version bumps when content (updated_at/size) or metadata (name/parent) changes,
    // so the system re-materializes after our own mutations (parity with notifyChange).
    let contentVersion = Data("\(Int64(f.updatedAt.timeIntervalSince1970))|\(f.size)".utf8)
    let metadataVersion = Data("\(f.name)|\(f.dirId ?? "")".utf8)

    return FileProviderItem(
      itemIdentifier: identifier(for: f.id),
      parentItemIdentifier: parent,
      filename: f.name.isEmpty ? "Twake Drive" : f.name,
      contentType: type,
      capabilities: caps,
      documentSize: f.isDir ? nil : NSNumber(value: f.size),
      contentModificationDate: f.updatedAt.timeIntervalSince1970 > 0 ? f.updatedAt : nil,
      itemVersion: NSFileProviderItemVersion(contentVersion: contentVersion, metadataVersion: metadataVersion)
    )
  }
}
