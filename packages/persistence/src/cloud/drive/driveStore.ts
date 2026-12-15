import type {AccessToken, CloudRun, CloudSession, CloudStore, OpenCloudRun, VersionAppendReceipt, VersionHistory, VersionReadReceipt, VersionStore} from '../cloudStore.js';
import type {CloudIdentity} from '../accountNamer.js';
import type {
  CloudChange, CloudChanges, CloudDoc, CloudError, CloudFileList, CloudMeta, CloudOperation, CloudResult, VersionDraft, VersionRecord, WriteMeta,
} from '@openisd/design/cloud';
import type { Http, HttpRequest } from '../http.js';
import {
  ChangeCursor, cloudFaultOf, type DocId, docFileName, FileId, parseAboutUser, parseChangeList, parseErrorResponse, parseFileList, parseFileMetadata,
  buildVersionRecord, parseStartPageToken, parseVersionRecord, parseWriteReply, RevisionId, versionTips,
} from '@openisd/design/cloud';
import { parseVersionFileList, parseVersionFileReply, type DriveVersionFile } from '../../../../design/cloud/driveJson.js';

export interface DriveStoreDeps {
  readonly http: Http;
  readonly session: CloudSession;
  readonly baseUrl?: string;
  readonly uploadUrl?: string;
}

const DEFAULT_BASE_URL = 'https://www.googleapis.com';
const DEFAULT_UPLOAD_URL = 'https://www.googleapis.com/upload';
const MULTIPART_BOUNDARY = '-------OpenISDCloudSyncBoundary';

function getHeader(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v;
    }
  }
  return undefined;
}

function parseRetryAfterMs(headers: Record<string, string> | undefined): number {
  const header = getHeader(headers, 'retry-after');
  if (header === undefined) {
    return 1000;
  }
  const val = parseFloat(header);
  if (!Number.isNaN(val) && val > 0) {
    return Math.round(val * 1000);
  }
  return 1000;
}

type HttpDispatchResult =
  | { readonly kind: 'ok'; readonly status: number; readonly text: string; readonly headers?: Record<string, string> }
  | CloudError;

async function dispatch(
  http: Http,
  token: string,
  operation: CloudOperation,
  req: HttpRequest,
): Promise<HttpDispatchResult> {
  const headers = { ...req.headers, Authorization: `Bearer ${token}` };
  const res = await http.send({
    method: req.method,
    url: req.url,
    headers,
    body: req.body
  });
  if ('kind' in res) {
    switch (res.kind) {
      case 'offline':
        return { kind: 'offline' };
      case 'unreachable':
        return { kind: 'faulted', fault: cloudFaultOf(operation, 0, res.reason, '') };
    }
  }
  if (res.status >= 400 || res.status < 200) {
    const retryAfter = parseRetryAfterMs(res.headers);
    const err = parseErrorResponse(res.status, res.text, retryAfter);
    return err.kind === 'failed' ? { kind: 'faulted', fault: cloudFaultOf(operation, res.status, err.reason, res.text) } : err;
  }
  return {
    kind: 'ok',
    status: res.status,
    text: res.text,
    headers: res.headers
  };
}

/** A parsed reply, or the parser's refusal as a fault that keeps the reply it refused. */
function readReply<T>(operation: CloudOperation, res: { readonly status: number; readonly text: string }, parsed: CloudResult<T>): CloudResult<T> {
  if (parsed.kind !== 'malformed') return parsed;
  return { kind: 'faulted', fault: cloudFaultOf(operation, res.status, parsed.reason, res.text) };
}

function encodeMultipart(metadata: object, body: string, mediaType: string): string {
  return `--${MULTIPART_BOUNDARY}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${MULTIPART_BOUNDARY}\r\n` +
    `Content-Type: ${mediaType}; charset=UTF-8\r\n\r\n` +
    `${body}\r\n` +
    `--${MULTIPART_BOUNDARY}--`;
}

function sameProperties(left: DriveVersionFile, right: DriveVersionFile): boolean {
  const entries = Object.entries(left.appProperties);
  return entries.length === Object.keys(right.appProperties).length &&
    entries.every(([key, value]) => right.appProperties[key] === value);
}

type Send = (operation: CloudOperation, request: HttpRequest) => Promise<HttpDispatchResult>;
type DriveClient = CloudStore & { readonly versions: VersionStore };

function unauthorised(): CloudError {
  return { kind: 'unauthorised' };
}

export function createDriveStore(deps: DriveStoreDeps): DriveClient & CloudIdentity & { captureRun(): OpenCloudRun } {
  const { http, session } = deps;
  const baseUrl = deps.baseUrl ?? DEFAULT_BASE_URL;
  const uploadUrl = deps.uploadUrl ?? DEFAULT_UPLOAD_URL;

  async function emailOf(token: string): Promise<CloudResult<string>> {
    const url = `${baseUrl}/drive/v3/about?fields=user(emailAddress)`;
    const reply = await dispatch(http, token, 'about', { method: 'GET', url });
    return reply.kind === 'ok' ? readReply('about', reply, parseAboutUser(reply.text)) : reply;
  }

  function withAccess<T>(use: (current: AccessToken) => T): T | Promise<T> {
    const current = session.accessToken();
    return 'kind' in current ? use(current) : current.then(use);
  }

  async function verifyIdentity(auth: Extract<AccessToken, { kind: 'unverified' }>): Promise<CloudResult<string>> {
    const identity = await emailOf(auth.token);
    return withAccess(current => {
      if ((current.kind !== 'ok' && current.kind !== 'unverified') || current.token !== auth.token) {
        return unauthorised();
      }
      if (identity.kind !== 'ok') return identity;
      return auth.verify(identity.value) ? identity : unauthorised();
    });
  }

  function captureRun(): OpenCloudRun {
    const captured = session.accessToken();
    return async () => {
      const initial = await captured;
      if (initial.kind !== 'ok' && initial.kind !== 'unverified') {
        return initial.kind === 'offline' ? { kind: 'offline' } : unauthorised();
      }
      const token = initial.token;
      const verified = await withAccess<CloudResult<string> | Promise<CloudResult<string>>>(current => {
        if ((current.kind !== 'ok' && current.kind !== 'unverified') || current.token !== token) return unauthorised();
        return current.kind === 'unverified' ? verifyIdentity(current) : { kind: 'ok', value: token };
      });
      if (verified.kind !== 'ok') return verified;

      let interrupted = false;
      function whileCurrent<T>(complete: () => T, onInterrupted: () => T): T | Promise<T> {
        if (interrupted) return onInterrupted();
        function withToken(latest: AccessToken): T {
          if (latest.kind !== 'ok' || latest.token !== token) interrupted = true;
          return interrupted ? onInterrupted() : complete();
        }
        const latest = session.accessToken();
        // In the browser, checking storage and starting a request do not yield.
        return 'kind' in latest ? withToken(latest) : latest.then(withToken);
      }

      const cloud = createDriveClient(baseUrl, uploadUrl, async (operation, request) => whileCurrent(
        async () => {
          const reply = await dispatch(http, token, operation, request);
          return whileCurrent(() => reply, unauthorised);
        },
        async () => unauthorised(),
      ));
      return whileCurrent<CloudResult<CloudRun>>(
        () => ({ kind: 'ok', value: { cloud, versions: cloud.versions, whileCurrent } }), unauthorised,
      );
    };
  }

  return {
    ...createDriveClient(baseUrl, uploadUrl, async (operation, request) => {
      const auth = await session.accessToken();
      if (auth.kind === 'offline') return { kind: 'offline' };
      if (auth.kind === 'unverified') {
        const identity = await verifyIdentity(auth);
        if (identity.kind !== 'ok') return identity;
        const current = await session.accessToken();
        if (current.kind !== 'ok' || current.token !== auth.token) return unauthorised();
      } else if (auth.kind !== 'ok') return unauthorised();
      return dispatch(http, auth.token, operation, request);
    }),
    captureRun,
    async signedInEmail() {
      const auth = await session.accessToken();
      if (auth.kind === 'unverified') return verifyIdentity(auth);
      if (auth.kind !== 'ok') return auth.kind === 'offline' ? { kind: 'offline' } : unauthorised();
      const email = await emailOf(auth.token);
      const current = await session.accessToken();
      return current.kind === 'ok' && current.token === auth.token ? email : unauthorised();
    },
  };
}

function createDriveClient(baseUrl: string, uploadUrl: string, send: Send): DriveClient {
  const filesUrl = `${baseUrl}/drive/v3/files`;
  const versionFields = 'id,name,appProperties';

  function versionFault(operation: CloudOperation, reason: string): CloudError {
    return { kind: 'faulted', fault: cloudFaultOf(operation, 200, reason, '') };
  }

  async function listVersionFiles(): Promise<CloudResult<readonly DriveVersionFile[]>> {
    const files = new Map<string, DriveVersionFile>();
    const seenTokens = new Set<string>();
    let next: string | null = null;
    do {
      const page = next === null ? '' : `&pageToken=${encodeURIComponent(next)}`;
      const url = `${filesUrl}?spaces=appDataFolder&fields=nextPageToken,files(${versionFields})${page}`;
      const res = await send('list', { method: 'GET', url });
      if (res.kind !== 'ok') return res;
      const parsed = readReply('list', res, parseVersionFileList(res.text));
      if (parsed.kind !== 'ok') return parsed;
      for (const file of parsed.value.files) {
        const prior = files.get(file.fileId.value);
        if (prior && !sameProperties(prior, file)) {
          return versionFault('list', `Conflicting metadata for file ${file.fileId.value}`);
        }
        files.set(file.fileId.value, file);
      }
      next = parsed.value.next;
      if (next !== null) {
        if (seenTokens.has(next)) return versionFault('list', 'Repeated version inventory page token');
        seenTokens.add(next);
      }
    } while (next !== null);
    return { kind: 'ok', value: [...files.values()] };
  }

  async function readVersionMedia(file: DriveVersionFile): Promise<CloudResult<VersionRecord>> {
    const url = `${filesUrl}/${encodeURIComponent(file.fileId.value)}?alt=media`;
    const res = await send('read', { method: 'GET', url });
    if (res.kind !== 'ok') return res;
    const parsed = parseVersionRecord(res.text, file.appProperties);
    // Media can contain user documents. Keep the failing file ID and reason in the fault.
    if (parsed.kind !== 'ok') return versionFault('read', `File ${file.fileId.value}: ${parsed.reason}`);
    return parsed;
  }

  async function readVersion(fileId: FileId): Promise<CloudResult<VersionReadReceipt>> {
    const url = `${filesUrl}/${encodeURIComponent(fileId.value)}?fields=${versionFields}`;
    const res = await send('read', { method: 'GET', url });
    if (res.kind !== 'ok') return res;
    const parsed = readReply('read', res, parseVersionFileReply(res.text));
    if (parsed.kind !== 'ok') return parsed;
    if (parsed.value.fileId.value !== fileId.value) return versionFault('read', 'Version file ID disagrees with request');
    const record = await readVersionMedia(parsed.value);
    if (record.kind !== 'ok') return record;
    return { kind: 'ok', value: { record: record.value, fileIds: [fileId] } };
  }

  async function listVersions(): Promise<CloudResult<readonly VersionHistory[]>> {
    const inventory = await listVersionFiles();
    if (inventory.kind !== 'ok') return inventory;
    const versions = new Map<string, { record: VersionRecord; fileIds: FileId[] }>();
    for (const file of inventory.value) {
      const read = await readVersionMedia(file);
      if (read.kind !== 'ok') return read;
      const prior = versions.get(file.version.value);
      if (!prior) {
        versions.set(file.version.value, { record: read.value, fileIds: [file.fileId] });
      } else {
        if (JSON.stringify(prior.record) !== JSON.stringify(read.value)) {
          return versionFault('list', `Conflicting records share version ID ${file.version.value}`);
        }
        prior.fileIds.push(file.fileId);
      }
    }

    const documents = new Map<string, VersionReadReceipt[]>();
    for (const version of versions.values()) {
      const key = JSON.stringify(version.record.doc);
      const history = documents.get(key);
      if (history) history.push(version);
      else documents.set(key, [version]);
    }
    const histories: VersionHistory[] = [];
    for (const history of documents.values()) {
      const doc = history[0].record.doc;
      const tips = versionTips(doc, history.map(entry => entry.record));
      if (tips.kind !== 'ok') return versionFault('list', `${JSON.stringify(doc)}: ${tips.reason}`);
      histories.push({ doc, tips: tips.value, versions: history });
    }
    return { kind: 'ok', value: histories };
  }

  // A lost response can conceal a successful create. Inventory all pages and check every
  // physical copy of this logical version before returning a receipt.
  async function findAppendedVersion(expected: VersionRecord): Promise<CloudResult<VersionAppendReceipt | null>> {
    const inventory = await listVersionFiles();
    if (inventory.kind !== 'ok') return inventory;
    let receipt: VersionAppendReceipt | null = null;
    for (const file of inventory.value) {
      if (file.version.value !== expected.version.value) continue;
      const read = await readVersionMedia(file);
      if (read.kind !== 'ok') return read;
      if (JSON.stringify(read.value) !== JSON.stringify(expected)) {
        return versionFault('create', `Stored envelope differs for version ${expected.version.value}`);
      }
      receipt ??= { version: expected.version, fileId: file.fileId };
    }
    return { kind: 'ok', value: receipt };
  }

  async function appendVersion(draft: VersionDraft): Promise<CloudResult<VersionAppendReceipt>> {
    const built = buildVersionRecord(draft);
    if (built.kind !== 'ok') return built;
    const { metadata, media } = built.value;
    const url = `${uploadUrl}/drive/v3/files?uploadType=multipart&fields=${versionFields}`;
    const res = await send('create', {
      method: 'POST',
      url,
      headers: { 'Content-Type': `multipart/related; boundary=${MULTIPART_BOUNDARY}` },
      body: encodeMultipart(metadata, media, 'application/json'),
    });
    if (res.kind === 'faulted' && res.fault.status === 0) {
      const expected = parseVersionRecord(media, metadata.appProperties);
      if (expected.kind !== 'ok') return expected;
      const recovered = await findAppendedVersion(expected.value);
      if (recovered.kind !== 'ok') return recovered;
      return recovered.value === null ? res : { kind: 'ok', value: recovered.value };
    }
    if (res.kind !== 'ok') return res;
    const reply = readReply('create', res, parseVersionFileReply(res.text));
    if (reply.kind !== 'ok') return reply;
    const checked = readReply('create', res, parseVersionRecord(media, reply.value.appProperties));
    if (checked.kind !== 'ok') return checked;
    return { kind: 'ok', value: { version: checked.value.version, fileId: reply.value.fileId } };
  }

  async function listAll(): Promise<CloudResult<CloudFileList>> {
    const allDocs: CloudMeta[] = [];
    let skipped = 0;
    let pageToken: string | undefined = undefined;

    while (true) {
      const pageParam = pageToken !== undefined ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const url = `${baseUrl}/drive/v3/files?spaces=appDataFolder&fields=nextPageToken,files(id,name,headRevisionId,appProperties)${pageParam}`;
      const res = await send('list', { method: 'GET', url });
      if (res.kind !== 'ok') {
        return res;
      }
      const parsed = readReply('list', res, parseFileList(res.text));
      if (parsed.kind !== 'ok') {
        return parsed;
      }
      for (const doc of parsed.value.docs) {
        allDocs.push(doc);
      }
      skipped += parsed.value.skipped;
      if (parsed.value.next === null) {
        break;
      }
      pageToken = parsed.value.next.value;
    }

    return { kind: 'ok', value: { docs: allDocs, next: null, skipped } };
  }

  async function changesSince(cursor: ChangeCursor): Promise<CloudResult<CloudChanges>> {
    const allChanged: CloudChange[] = [];
    let skipped = 0;
    let currentCursor = cursor.value;

    while (true) {
      const url = `${baseUrl}/drive/v3/changes?spaces=appDataFolder&pageToken=${encodeURIComponent(currentCursor)}&fields=nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,headRevisionId,appProperties))`;
      const res = await send('changes', { method: 'GET', url });
      if (res.kind !== 'ok') {
        return res;
      }
      const parsed = readReply('changes', res, parseChangeList(res.text));
      if (parsed.kind !== 'ok') {
        return parsed;
      }
      for (const ch of parsed.value.changed) {
        allChanged.push(ch);
      }
      skipped += parsed.value.skipped;
      if (parsed.value.kind === 'done') {
        return {
          kind: 'ok',
          value: {
            kind: 'done',
            changed: allChanged,
            newStart: parsed.value.newStart,
            skipped
          }
        };
      }
      currentCursor = parsed.value.next.value;
    }
  }

  async function startCursor(): Promise<CloudResult<ChangeCursor>> {
    const url = `${baseUrl}/drive/v3/changes/startPageToken?spaces=appDataFolder`;
    const res = await send('startCursor', { method: 'GET', url });
    if (res.kind !== 'ok') {
      return res;
    }
    return readReply('startCursor', res, parseStartPageToken(res.text));
  }

  async function read(fileId: FileId): Promise<CloudResult<CloudDoc>> {
    const metaUrl = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}?fields=id,name,headRevisionId,appProperties`;
    const metaRes = await send('read', { method: 'GET', url: metaUrl });
    if (metaRes.kind !== 'ok') {
      return metaRes;
    }
    const metaParsed = readReply('read', metaRes, parseFileMetadata(metaRes.text));
    if (metaParsed.kind !== 'ok') {
      return metaParsed;
    }

    const mediaUrl = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}?alt=media`;
    const mediaRes = await send('read', { method: 'GET', url: mediaUrl });
    if (mediaRes.kind !== 'ok') {
      return mediaRes;
    }

    return {
      kind: 'ok',
      value: {
        meta: metaParsed.value,
        body: mediaRes.text
      }
    };
  }

  async function create(id: DocId, body: string, meta: WriteMeta): Promise<CloudResult<CloudMeta>> {
    const appProperties: Record<string, string> = {
      app: 'openisd',
      kind: id.kind,
      layout: String(meta.layout),
      seq: String(meta.seq),
      writer: meta.writer,
      device: meta.device,
      hash: meta.hash.value
    };
    if ('uuid' in id) {
      appProperties.uuid = id.uuid;
    }
    if (meta.parentRevision !== null) {
      appProperties.parentRevision = meta.parentRevision.value;
    }

    const metadata = {
      name: docFileName(id),
      parents: ['appDataFolder'],
      appProperties
    };

    const multipartBody = encodeMultipart(metadata, body, 'text/plain');

    const url = `${uploadUrl}/drive/v3/files?uploadType=multipart&fields=id,name,headRevisionId,appProperties`;
    const res = await send('create', {
      method: 'POST',
      url,
      headers: {
        'Content-Type': `multipart/related; boundary=${MULTIPART_BOUNDARY}`
      },
      body: multipartBody
    });
    if (res.kind !== 'ok') {
      return res;
    }
    return readReply('create', res, parseWriteReply(res.text));
  }

  async function update(
    fileId: FileId,
    expectedRevision: RevisionId,
    body: string,
    meta: WriteMeta
  ): Promise<CloudResult<CloudMeta>> {
    const headUrl = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}?fields=id,name,headRevisionId,appProperties`;
    const headRes = await send('update', { method: 'GET', url: headUrl });
    if (headRes.kind !== 'ok') {
      return headRes;
    }
    const headParsed = readReply('update', headRes, parseFileMetadata(headRes.text));
    if (headParsed.kind !== 'ok') {
      return headParsed;
    }
    const head = headParsed.value;
    if (head.revision.value !== expectedRevision.value) {
      return { kind: 'moved', head };
    }

    const appProperties: Record<string, string> = {
      app: 'openisd',
      kind: head.id.kind,
      layout: String(meta.layout),
      seq: String(meta.seq),
      writer: meta.writer,
      device: meta.device,
      hash: meta.hash.value,
      parentRevision: meta.parentRevision !== null ? meta.parentRevision.value : expectedRevision.value
    };
    if ('uuid' in head.id) {
      appProperties.uuid = head.id.uuid;
    }

    const metadata = {
      appProperties
    };

    const multipartBody = encodeMultipart(metadata, body, 'text/plain');

    const updateUrl = `${uploadUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}?uploadType=multipart&fields=id,name,headRevisionId,appProperties`;
    const res = await send('update', {
      method: 'PATCH',
      url: updateUrl,
      headers: {
        'Content-Type': `multipart/related; boundary=${MULTIPART_BOUNDARY}`
      },
      body: multipartBody
    });
    if (res.kind !== 'ok') {
      return res;
    }
    return readReply('update', res, parseWriteReply(res.text));
  }

  async function tombstone(
    fileId: FileId,
    expectedRevision: RevisionId,
    meta: WriteMeta
  ): Promise<CloudResult<CloudMeta>> {
    const headUrl = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}?fields=id,name,headRevisionId,appProperties`;
    const headRes = await send('tombstone', { method: 'GET', url: headUrl });
    if (headRes.kind !== 'ok') {
      return headRes;
    }
    const headParsed = readReply('tombstone', headRes, parseFileMetadata(headRes.text));
    if (headParsed.kind !== 'ok') {
      return headParsed;
    }
    const head = headParsed.value;
    if (head.revision.value !== expectedRevision.value) {
      return { kind: 'moved', head };
    }

    const appProperties: Record<string, string> = {
      app: 'openisd',
      kind: head.id.kind,
      layout: String(meta.layout),
      seq: String(meta.seq),
      writer: meta.writer,
      device: meta.device,
      hash: meta.hash.value,
      parentRevision: meta.parentRevision !== null ? meta.parentRevision.value : expectedRevision.value,
      deleted: '1'
    };
    if ('uuid' in head.id) {
      appProperties.uuid = head.id.uuid;
    }

    const patchUrl = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}?fields=id,name,headRevisionId,appProperties`;
    const res = await send('tombstone', {
      method: 'PATCH',
      url: patchUrl,
      headers: {
        'Content-Type': 'application/json; charset=UTF-8'
      },
      body: JSON.stringify({ appProperties })
    });
    if (res.kind !== 'ok') {
      return res;
    }
    return readReply('tombstone', res, parseWriteReply(res.text));
  }

  async function removeFile(fileId: FileId): Promise<CloudResult<void>> {
    const url = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}`;
    const metadata = await send('removeDuplicate', {
      method: 'GET', url: `${url}?fields=id,name,headRevisionId,appProperties`,
    });
    if (metadata.kind !== 'ok') return metadata;
    const legacy = readReply('removeDuplicate', metadata, parseFileMetadata(metadata.text));
    if (legacy.kind !== 'ok') return legacy;
    if (legacy.value.fileId.value !== fileId.value) {
      return versionFault('removeDuplicate', 'Legacy file ID disagrees with request');
    }
    const res = await send('removeDuplicate', { method: 'DELETE', url });
    if (res.kind !== 'ok') {
      return res;
    }
    return { kind: 'ok', value: undefined };
  }

  async function purge(fileId: FileId): Promise<CloudResult<void>> {
    const headUrl = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}?fields=id,name,headRevisionId,appProperties`;
    const headRes = await send('purge', { method: 'GET', url: headUrl });
    if (headRes.kind !== 'ok') {
      return headRes;
    }
    const headParsed = readReply('purge', headRes, parseFileMetadata(headRes.text));
    if (headParsed.kind !== 'ok') {
      return headParsed;
    }
    if (!headParsed.value.deleted) {
      return { kind: 'faulted', fault: cloudFaultOf('purge', 400, 'File is not tombstoned', '') };
    }

    const deleteUrl = `${baseUrl}/drive/v3/files/${encodeURIComponent(fileId.value)}`;
    const res = await send('purge', {
      method: 'DELETE',
      url: deleteUrl
    });
    if (res.kind !== 'ok') {
      return res;
    }
    return { kind: 'ok', value: undefined };
  }

  return {
    versions: { append: appendVersion, list: listVersions, read: readVersion },
    removeFile,
    listAll,
    changesSince,
    startCursor,
    read,
    create,
    update,
    tombstone,
    purge
  };
}
