import {describe, expect, it} from 'vitest';
import {
  buildVersionRecord, parseVersionRecord, VersionId, versionTips,
  type VersionDocId, type VersionDraft, type VersionRecord, type VersionResult,
} from '../../cloud/index.js';

function unwrap<T>(result: VersionResult<T>): T {
  if (result.kind !== 'ok') throw new Error(result.reason);
  return result.value;
}

function id(n: number): VersionId {
  const value = VersionId.of(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
  if (!value) throw new Error('Invalid fixture ID');
  return value;
}

const project: VersionDocId = {kind: 'project', uuid: id(100).value};
const payload = '{ "text": "雪" }\n';

function save(n: number, parents: readonly VersionId[]): VersionDraft {
  return {
    version: id(n), doc: project, layout: 1, action: 'save', parents,
    writer: 'writer', device: 'Laptop', seq: n, state: 'live', source: null, payload,
  };
}

function verified(draft: VersionDraft): VersionRecord {
  const {metadata, media} = unwrap(buildVersionRecord(draft));
  return unwrap(parseVersionRecord(media, metadata.appProperties));
}

describe('version record wire format', () => {
  it('always builds private properties and fresh-create metadata for keyed and singleton kinds', () => {
    const {metadata} = unwrap(buildVersionRecord(save(1, [])));
    expect(metadata).toEqual({
      name: `openisd-v2-${id(1).value}.json`,
      parents: ['appDataFolder'],
      appProperties: {app: 'openisd-v2', format: '2', version: id(1).value, kind: 'project', uuid: project.uuid},
    });
    const singleton = unwrap(buildVersionRecord({...save(1, []), doc: {kind: 'settings'}}));
    expect(singleton.metadata.appProperties).toEqual({
      app: 'openisd-v2', format: '2', version: id(1).value, kind: 'settings',
    });
    expect(unwrap(parseVersionRecord(singleton.media, singleton.metadata.appProperties)).doc).toEqual({kind: 'settings'});
  });

  it('round trips the fixed tuple checksum and preserves exact payload text', () => {
    const input = save(1, []);
    const record = verified(input);
    expect(record).toEqual({
      ...input, format: 2, checksum: 'abe94c6af44adc3b03e560392cbfbdcb41e1f8df7c39d81137b75b283ff1372b',
    });
  });

  it('rejects tampering with payload bytes or checksum', () => {
    const {metadata, media} = unwrap(buildVersionRecord(save(1, [])));
    for (const tampered of [media.replace('雪', '雨'), media.replace('abe94c6a', 'ABE94C6A')]) {
      expect(parseVersionRecord(tampered, metadata.appProperties)).toMatchObject({
        kind: 'malformed', reason: 'Invalid version checksum',
      });
    }
  });

  it('writes sorted unique parents and rejects unordered or repeated wire parents', () => {
    const record = verified(save(3, [id(2), id(1), id(2)]));
    expect(record.parents).toEqual([id(1), id(2)]);
    const {metadata} = unwrap(buildVersionRecord(record));
    for (const parents of [[id(2), id(1)], [id(1), id(1)]]) {
      expect(parseVersionRecord(JSON.stringify({...record, parents}), metadata.appProperties))
        .toMatchObject({kind: 'malformed', reason: 'Invalid version fields'});
    }
  });

  it('rejects invalid media shapes and a legacy Bin document kind', () => {
    const record = verified(save(1, []));
    const {metadata} = unwrap(buildVersionRecord(record));
    expect(parseVersionRecord('{', metadata.appProperties)).toMatchObject({kind: 'malformed'});
    for (const overrides of [
      {format: '2'}, {format: 3}, {version: 'bad'}, {parents: null}, {layout: 0},
      {seq: Number.MAX_SAFE_INTEGER + 1}, {writer: ''}, {device: null}, {action: 'save', source: id(2)},
      {state: 'deleted'}, {payload: 42}, {source: undefined}, {doc: {kind: 'projectBin', uuid: project.uuid}},
      {doc: {kind: 'settings', uuid: project.uuid}}, {doc: {kind: 'project'}}, {extra: true},
    ]) {
      expect(parseVersionRecord(JSON.stringify({...record, ...overrides}), metadata.appProperties))
        .toMatchObject({kind: 'malformed'});
    }
  });

  it('rejects missing properties and mismatches in each metadata identity field', () => {
    const {metadata: {appProperties}, media} = unwrap(buildVersionRecord(save(1, [])));
    for (const properties of [undefined, null, [], {}, {...appProperties, app: 'openisd'},
      {...appProperties, format: '1'}, {...appProperties, version: id(2).value},
      {...appProperties, kind: 'driver'}, {...appProperties, uuid: id(101).value},
      {...appProperties, uuid: undefined}, {...appProperties, extra: 'text'}]) {
      expect(parseVersionRecord(media, properties)).toMatchObject({
        kind: 'malformed', reason: 'Version metadata disagrees with media',
      });
    }
  });
});

describe('document tips', () => {
  const root = verified(save(1, []));
  const a = verified(save(2, [root.version]));
  const b = verified({...save(3, [root.version]), seq: a.seq});
  const c = verified({...save(4, [a.version, b.version]), action: 'choose', source: a.version});

  it('keeps both siblings in all six input orders, even with equal payloads and clocks', () => {
    for (const history of [[root, a, b], [root, b, a], [a, root, b], [a, b, root], [b, root, a], [b, a, root]]) {
      expect(unwrap(versionTips(project, history))).toEqual([a.version, b.version]);
    }
  });

  it('keeps only a choice that parents both tips', () => {
    expect(unwrap(versionTips(project, [c, root, a, b]))).toEqual([c.version]);
  });

  it('keeps a later branch from the root or from a chosen tip alongside the choice', () => {
    for (const parent of [root, a]) {
      const d = verified(save(5, [parent.version]));
      expect(unwrap(versionTips(project, [d, c, b, a, root]))).toEqual([c.version, d.version]);
    }
  });

  it('counts independently verified duplicates once', () => {
    const duplicate = verified(save(2, [root.version]));
    expect(unwrap(versionTips(project, [a, duplicate, root]))).toEqual([a.version]);
  });

  it('rejects cycles even alongside a healthy tip', () => {
    const x = verified(save(4, [id(5)]));
    const y = verified(save(5, [id(4)]));
    expect(versionTips(project, [x, root, y])).toMatchObject({kind: 'malformed', reason: 'Cycle in version history'});
  });

  it('rejects a self-parent in the builder, media parser, and tip calculation', () => {
    const selfParent = {...root, parents: [root.version]};
    const {metadata} = unwrap(buildVersionRecord(root));
    expect(buildVersionRecord(selfParent)).toMatchObject({kind: 'malformed'});
    expect(parseVersionRecord(JSON.stringify(selfParent), metadata.appProperties)).toMatchObject({kind: 'malformed'});
    expect(versionTips(project, [selfParent])).toMatchObject({kind: 'malformed', reason: 'Version is its own parent'});
  });

  it('rejects two verified contents under one version ID', () => {
    const changed = verified({...save(2, [root.version]), payload: 'other'});
    expect(versionTips(project, [root, a, changed])).toMatchObject({
      kind: 'malformed', reason: 'Conflicting records share a version ID',
    });
  });

  it('rejects a missing parent and a parent supplied from another document', () => {
    const other = verified({...save(1, []), doc: {...project, uuid: id(101).value}});
    expect(versionTips(project, [a])).toMatchObject({kind: 'malformed', reason: 'Missing parent version'});
    expect(versionTips(project, [a, other])).toMatchObject({kind: 'malformed', reason: 'Record belongs to another document'});
  });

  it('keeps delete parents and lets restore name the deletion and an older live source', () => {
    const draft = {...save(4, [a.version]), action: 'delete', state: 'deleted', payload: null} satisfies VersionDraft;
    const deleted = verified(draft);
    expect(deleted.parents).toEqual([a.version]);
    expect(unwrap(versionTips(project, [root, a, deleted]))).toEqual([deleted.version]);
    const restored = verified({...save(5, [deleted.version]), action: 'restore', source: root.version});
    expect(restored.parents).toEqual([deleted.version]);
    expect(restored.source).toEqual(root.version);
    expect(unwrap(versionTips(project, [restored, deleted, root, a]))).toEqual([restored.version]);
  });

  it('preserves a live tip used only as a restore source', () => {
    const deleted = verified({...save(4, [a.version]), action: 'delete', state: 'deleted', payload: null});
    const restored = verified({...save(5, [deleted.version]), action: 'restore', source: b.version});
    expect(unwrap(versionTips(project, [restored, deleted, b, a, root]))).toEqual([b.version, restored.version]);
  });

  it('rejects a restore without a deletion parent and a choice that changes the source payload', () => {
    const restored = verified({...save(5, [a.version]), action: 'restore', source: root.version});
    const changed = verified({...save(6, [a.version, b.version]), action: 'choose', source: b.version, payload: 'other'});
    for (const record of [restored, changed]) {
      expect(versionTips(project, [root, a, b, record])).toMatchObject({
        kind: 'malformed', reason: 'Invalid source version',
      });
    }
  });
});
