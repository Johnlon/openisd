# Cloud Sync — Developer Guide

## Direction: one immutable file per action (approved, not yet built)

Today each synced document is one mutable Drive file that is overwritten on every save. Drive has no
"write only if unchanged" option, so two devices saving close together can each be told "saved" while one
save is silently replaced, a restored project can be marked deleted, or a deleted file can be purged while
another device is using it. The sections below describe the build as it is today and change slice by slice.

The approved replacement is in `docs/plans/PLAN_20261205_CLOUD_SYNC_VERSIONED_RECORDS.md`:

- A save, a deletion, a restore and a conflict choice are each a new Drive file that names the versions it
  follows. Nothing is overwritten and nothing is permanently deleted. A missing file never means "deleted".
- A save is stored on the device first with an upload queue. "Saved on this device" and "Backed up to Drive" are
  separate messages, and the second appears only after the Drive copy is read back and checked.
- Two versions of one project appear under the project's own name with a preview of each; nothing is chosen for the
  user. Deleted projects go to "Recently deleted" with Restore.
- New files carry `app` = `openisd-v2` which, from its code, the previous build skips (slice 1 tests this); existing files are imported as
  versions and old files stay in place and are watched.

## What syncs

| Local key | Doc kind | Syncs | Conflict rule |
|---|---|---|---|
| `openisd_projects` (entries `{id, text, modified}`) | `project`, one doc per entry, body = `.owpr` text | yes | keep both |
| `openisd_my_drivers` (envelope `{uuid, record}`) | `driver`, one doc per entry | yes | keep both |
| `openisd_my_passive_radiators` | `pr`, one doc per entry | yes | keep both |
| `openisd_app_settings` | `settings`, one doc | yes | Lamport `seq`, tie → writer id |
| `openisd_favourite_drivers`, `openisd_favourite_passive_radiators` | `favourites`, one doc | yes | Lamport `seq`, tie → writer id |
| `openisd_project_bin` (marks `{id, at_ms, by, hash}`) | `projectBin`, one doc per binned project, file `bin-<uuid>.json` | yes | Lamport `seq`, tie → writer id |
| `openisd_state`, `openisd_open_sessions`, `openisd_quarantine_session` | — | no | this device's open tabs |
| `openisd_view` | — | no | panel sizes, chart ranges |
| `openisd_backup_*`, `openisd_storage_log`, layout/build stamps | — | no | this device's store history |
| `openisd_cloud_auth`, `openisd_cloud_ledger`, `openisd_cloud_ui` | — | no, and excluded from backup/export/log | tokens, sync ledger, dismissed notices |

**Not synced:** autosave of open projects (`openisd_open_sessions`), view state (`openisd_view`), backups, storage log, and all cloud-internal keys (`openisd_cloud_*`).

## The Bin

Delete moves a project to the Bin; only Delete forever and Empty Bin remove it.

- A binned project keeps its `project` doc unchanged. A separate `projectBin` mark doc says it is binned: `{at_ms, by, hash}`, where `hash` is the body hash of the project when it was binned.
- A project is in the Bin only while its mark exists AND its stored body still hashes to `mark.hash`. An edit made anywhere after binning changes the body, so the project is back on the list on every device with no write. When a pulled edit brings one back, the event log says `restored from Bin: edited on <device> ("<name>")`.
- Restore removes the mark; sync sends the mark's tombstone, so it is restored on every device.
- Delete forever / Empty Bin take one whole-store backup, then remove the project and its mark; both tombstones sync.
- No automatic purge.

## Doc kinds a build does not know

A Drive file whose `kind` appProperty this build does not know (written by a newer build) is skipped: never pulled, never deleted, never an error. The event log says `skipped N items of a newer kind` once per run. A file with no `kind` is malformed.

## Device name on Drive files

Every file written carries the appProperty `device`: the writing device's name (e.g. `Android phone`). It names the device in conflict copies and in the "restored from Bin: edited on …" event; a file written before this property shows "another device".

## Where it is stored

The user's own Google Drive **app data folder** (`drive.appdata` scope).

- The app sees only its own hidden folder — not the user's Drive files.
- The user can see the app under Drive → Settings → Manage apps, with size and "Delete hidden app data".
- No OpenISD server holds the synced data.

## When it runs

Triggers (debounced, cross-tab serialised via `navigator.locks`):

| Trigger | Debounce / gap |
|---|---|
| App open (boot) | — |
| Window focus | 30 s since last focus trigger |
| Save (project, driver, PR, settings, favourites) | 3 s |
| Reconnect (user taps strip/button) | — |
| Periodic tick while tab visible | 60 s |

The scheduler (`syncScheduler.ts`) serialises runs; at most one extra run queues while a run is in progress.

## Conflicts

- **Edit vs edit** (both devices changed the same doc): both copies kept. Remote wins the original id; local body becomes a conflict copy with a new uuid and a visible name mark, the same for a project, a driver and a passive radiator (a driver's or radiator's model carries it): `W5-1138SMF (conflict, 14 Oct 2026, Windows PC)`. The marked copy is what goes to Drive, so every device sees it marked. The status notice, its tooltip, the Cloud sync dialog and the Diagnostics event list name each item: `Driver "W5-1138SMF" kept both: yours and the copy from iPhone`.

**Activity list.** Every item a run sends, receives or keeps twice is one line, newest first, in the Cloud sync dialog ("Recent activity") and in the Diagnostics events. The last 30 entries are kept with the sync state, so they survive a reload:

- `14:56  ↑ Project "Sub 12" sent`
- `14:56  ↓ Driver "RS225" received`
- `14:56  ↓ Project "Sub 12" moved to Bin on iPhone`
- `14:56  ↓ Project "Sub 12" deleted on iPhone`
- `14:56  ⇅ Driver "W5-1138SMF" kept both: yours and the copy from iPhone; yours is "W5-1138SMF (conflict, 14 Oct 2026, Windows PC)"`

A Bin mark is named by its project. A deletion is named from the name the ledger last saw for that item. "run ended: synced" stays its own Diagnostics line, without counts. Text: `packages/design/cloud/syncActivity.ts`.
- **Edit vs delete**: edit wins (pushes as update, effectively undeleting).
- **Delete vs delete**: ledger row dropped.
- **Settings / favourites** (singleton docs): Lamport clock decides. Higher `seq` wins; tie → higher `writer` id wins. Wall clock never decides.

Conflict copies appear in the Cloud sync dialog until the user presses **Open** on a row (which opens that project/driver and marks the conflict seen).

## Backups before destructive writes

Before a sync run removes or replaces a local doc, it takes a **whole-store backup** once per run (`StorageBackup.guard('sync', …)`); the backup records the reason "Before sync". The newest 3 backups are kept, plus the newest backup of each older layout (the pre-upgrade copy), which only the space-pressure last resort may drop. If no room for the backup, the removing step is refused (status `refused: noRoom`); pushes still happen. Options → Backups lists them.

## Module map

| File | Job |
|---|---|
| `design/cloud/syncStatus.ts` | `SyncStatus` and `ConflictCopy`: what the app shows. |
| `design/cloud/syncDisplay.ts` | Turns status and remembered notices into the words, glyph, strip, hint, conflict notice and dialog model for both skins. |
| `design/cloud/cloudUiState.ts` | `CloudUiState` (launches, hint dismissed, conflicts seen), parsed from storage. |
| `design/cloud/syncDoc.ts` | Doc identity (`DocId`), id brands, canonical body hash, Drive file names. |
| `design/cloud/syncRules.ts` | The resolution table for one doc; Lamport compare; tombstone purge age. |
| `design/cloud/cloudTypes.ts` | `CloudMeta`, `WriteMeta`, `CloudError`, `CloudResult`, the `Http` port types. |
| `design/cloud/driveJson.ts` | Parses Drive JSON replies into typed models, refusing anything else. |
| `design/cloud/sha256.ts` | SHA-256 for the body hash. |
| `design/cloud/conflictNames.ts` | Names a keep-both copy with device and time. |
| `design/cloud/deviceName.ts` | `DeviceName`: this device in plain words ("Android phone", "Mac"), from the user agent, for conflict copy names. |
| `design/cloud/docMigrate.ts` | Wraps and unwraps a doc body with its layout; per-doc layout steps. |
| `design/cloud/storedGrant.ts` | `StoredGrant`, parsed at the boundary. |
| `design/cloud/oauthRedirect.ts` | Builds the Google authorize URL; parses and recognises the `#access_token=` return. |
| `persistence/cloud/cloudStore.ts` | The `CloudStore` and `CloudSession` ports. |
| `persistence/cloud/http.ts` | The `Http` port over `fetch`. |
| `persistence/cloud/drive/driveStore.ts` | `CloudStore` over Drive v3 `appDataFolder` and the changes API. |
| `persistence/cloud/auth/tokenStore.ts` | This device's grant under `openisd_cloud_auth`. |
| `persistence/cloud/auth/implicitSession.ts` | Phase 1 `CloudSession`: 1 h token, one silent `prompt=none` renewal on open, Reconnect mid-session. |
| `persistence/cloud/auth/redirectGuard.ts` | Saves the open work and records the project before a redirect to Google; restores it after. |
| `persistence/cloud/auth/googleRevoker.ts` | Revokes the token on Disconnect. |
| `persistence/cloud/localDocs.ts` | The `LocalDocs` port: one local store key as a list of docs. |
| `persistence/cloud/docs/projectDocs.ts` | `openisd_projects` as `LocalDocs`. |
| `persistence/cloud/docs/savedEntryDocs.ts` | `openisd_my_drivers` and `openisd_my_passive_radiators` as `LocalDocs`. |
| `persistence/cloud/docs/singletonDocs.ts` | Options and favourites as one `LocalDocs` each. |
| `persistence/cloud/syncLedger.ts` | Per-doc sync memory under `openisd_cloud_ledger`: revisions, hashes, cursor, device id, Lamport clock, conflicts. |
| `persistence/cloud/syncRun.ts` | `SyncEngine` and `RunOutcome` types. |
| `persistence/cloud/syncEngine.ts` | One run: pull, resolve each doc, push, update the ledger. |
| `persistence/cloud/syncScheduler.ts` | Turns open, focus, save, reconnect and the visible tick into debounced runs, one at a time across tabs. |
| `persistence/cloud/cloudSync.ts` | The facade the UI uses: status, conflicts, connect, reconnect, disconnect, sync now. |
| `persistence/cloud/cloudUiStore.ts` | Stores `CloudUiState` under `openisd_cloud_ui`. |
| `ui/logic/cloudSyncWiring.ts` | Builds the session, store, ledger, docs, engine, scheduler and `CloudSync` from the composition root's parts. |
| `ui/hooks/CloudSync-hooks.ts` | Provides `CloudSync` to the skins; `useCloudSyncUi` gives both skins the same display and actions. |
| `ui/ui/components/CloudSyncBadge.vue`, `CloudSyncDialog.vue` | The icon and the dialog body, shared by both skins. |

## How to turn it on in a build

Set `VITE_GOOGLE_CLIENT_ID` to the OAuth Web client id from Google Cloud Console. The id is public; phase 1 uses no secret.

- Unset or empty: `main.ts` builds no `CloudSync`, and no sync UI renders anywhere (icon, menu entry, dialog, strip, hint). A browser spec pins this.
- Set: the icon, menu entry, dialog, strip, hint and conflict notice appear, and the app syncs once the user connects.
