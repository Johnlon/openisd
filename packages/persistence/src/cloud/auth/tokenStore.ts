import {
  parseStoredGrant,
  type StoredGrant,
} from '@openisd/design/cloud';

export interface AuthStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove?(key: string): void;
}

export interface TokenStore {
  read(): SessionGrant;
  write(grant: SessionGrant): void;
}

type SessionGrant = Exclude<StoredGrant, { kind: 'token' }> |
  (Extract<StoredGrant, { kind: 'token' }> & { readonly needsIdentity?: true });

export const OPENISD_CLOUD_AUTH_KEY = 'openisd_cloud_auth';

export function createTokenStore(storage: AuthStorage): TokenStore {
  return {
    read(): SessionGrant {
      try {
        const text = storage.get(OPENISD_CLOUD_AUTH_KEY);
        const grant = parseStoredGrant(text);
        if (grant.kind !== 'token' || text === null) return grant;
        const raw: unknown = JSON.parse(text);
        return typeof raw === 'object' && raw !== null && 'needsIdentity' in raw && raw.needsIdentity === true
          ? { ...grant, needsIdentity: true }
          : grant;
      } catch {
        return { kind: 'none' };
      }
    },
    write(grant: SessionGrant): void {
      try {
        storage.set(OPENISD_CLOUD_AUTH_KEY, JSON.stringify(grant));
      } catch {
        /* storage full or unavailable */
      }
    },
  };
}
