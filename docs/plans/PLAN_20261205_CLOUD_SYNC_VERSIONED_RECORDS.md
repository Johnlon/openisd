# Cloud sync: one immutable Drive file per action, 5 Dec 2026

Status: APPROVED design. Built in six slices; each slice has tests that fail before it and pass after it.

## Problem

Each synced document is one Drive file overwritten on every save. Drive offers no "write only if nobody changed it"
option. Three interleavings lose data, and a failing test shows each:

- Device A updates a document after device B saved it: A's body replaces B's save and A is told "saved".
- Device A marks a document deleted after device B saved a newer version: B's save is listed as deleted.
- Device A purges a deleted file after device B restored it at the same file id: the restored file is gone.

## Design

1. **Each action is its own file.** A save, a deletion, a restore and a conflict choice are each a new Drive file that
   names the versions the user had seen. A version stays current until a later record names it as a parent. Nothing is
   overwritten or permanently deleted; a missing file never means "deleted".
2. **Format marker.** New files carry `app` = `openisd-v2` and fresh file ids. From its code, the previous build skips a file whose `app`
   is not `openisd` without a warning and does not update or remove it. Slice 1 tests this before anything else is built.
   If the proof fails, the new format uses a separate Google identity.
3. **Local first.** Bytes, save id, parents, checksum and an upload-queue entry are written in one local transaction.
   "Saved on this device" and "Backed up to Drive" are separate messages. The second appears only after the Drive copy
   is read back and its checksum matches. Each file id is generated before the first upload and reused on retry.
4. **Change feed.** The changes token is taken before the first inventory and advanced only after the records are stored.
5. **Conflicts and deletions on screen.** Two versions of one project appear under the project's own name with a preview of
   each, the device and what changed. The user picks one or keeps both as two projects (a copy, never a move).
   Deleted projects go to "Recently deleted" with Restore. Delete while edited keeps both records.
6. **Migration.** Each device captures its local projects and Bin before its first sync. Every existing Drive file is
   imported as a version. Old files are left intact and watched, so a later save from a device still on the previous
   build is imported too.
7. **History.** Preview any version and restore it as a new save; show how much space the history uses.

## Slices

| Slice | Delivers | Proof |
|---|---|---|
| 1 | Previous build and new-format files coexist | Previous build against the Drive emulator: first list, incremental pull, expired-cursor relist, push, duplicate cleanup and purge never change or delete a new-format file |
| 2 | Immutable version files and parent links | The three failing two-device tests pass |
| 3 | Local-first save and truthful status | Tests for the two messages and for a failed upload staying queued |
| 4 | Conflict view and Recently deleted | Screens reviewed with before/after pictures; tests for choose, keep both, delete-while-edited, Restore |
| 5 | Import of existing data, watching old files | Tests for capture before first sync, import as versions, a later old-build save imported |
| 6 | History | Preview and Restore for every saved version; storage use shown; tested at 10,000 saves |

Slices 1 to 5 ship together. Slice 6 follows in the next release. Before release the two-device tests and the slice 1
proof also run once against a real Google test account; the emulator cannot show Drive's listing delay.

## What it still loses

- A change made on a device still running the previous build can be lost to another such device before an updated
  device has imported it. The app names devices that are not yet updated and says their changes are not protected.
- A save that exists only on one device (Drive full, upload failing, offline) is lost if the device is lost or its
  browser storage is cleared first. The app says "Saved only on this device" and offers Export.
- If the user deletes the app's data in their Google account, the cloud history is gone.

## Size

About 15 to 22 changed or new files and 2,000 to 3,500 lines including tests (estimate, not measured). It changes how
projects are stored in Google Drive, which is a data-model change.
