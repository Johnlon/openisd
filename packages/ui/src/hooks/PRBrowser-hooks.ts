import type {InjectionKey, Ref} from 'vue';
import {computed, ref} from 'vue';
import {useApp} from '../logic/app.js';
import {libraryWriteReason} from '../logic/backupRefusal.js';
import {bundledPassiveRadiatorRows, type PassiveRadiatorRow, passiveRadiatorRows} from '../logic/driverDisplay.js';

export interface PRBrowserAPI {
  readonly filter: Ref<string>;
  readonly fSaved: Readonly<Ref<readonly ReturnType<typeof passiveRadiatorRows>[number][]>>;
  readonly fBundled: Readonly<Ref<readonly ReturnType<typeof passiveRadiatorRows>[number][]>>;
  /** Why the bundled section is empty when the index could not be fetched; '' otherwise. */
  readonly bundledStatus: Readonly<Ref<string>>;
  readonly savedStatus: Readonly<Ref<string>>;
  /** The Favorites button: when on, both sections show only starred radiators. */
  readonly favoritesOnly: Readonly<Ref<boolean>>;
  isFavorite(id: string): boolean;
  /** Star or unstar a radiator by its row id; kept for the next session. */
  toggleFavorite(id: string): void;
  toggleFavoritesOnly(): void;
  remove(uuid: string): void;
  close(): void;
}

export const PRBrowserKey: InjectionKey<PRBrowserAPI> = Symbol('PRBrowserAPI');

/** `savedRevision`: the passive-radiator editor's count of Save to My PRs writes; the Saved list re-reads on each. */
export function usePRBrowser(emit: (event: 'close') => void, savedRevision?: Readonly<Ref<number>>): PRBrowserAPI {
  const { myPassiveRadiators, bundledPassiveRadiators, prefs } = useApp();
  const filter = ref('');

  /** Bumped by a removal here; with the editor's `savedRevision`, what makes the Saved list re-read the library. */
  const removals = ref(0);
  const saved = computed(() => {
    void removals.value; void savedRevision?.value;
    return myPassiveRadiators.read();
  });
  const removeError = ref('');
  const savedStatus = computed(() => {
    if (removeError.value) return removeError.value;
    return saved.value.kind === 'ok' ? '' : 'Saved passive radiators could not be read.';
  });
  const savedRows = computed(() => saved.value.kind === 'ok'
    ? passiveRadiatorRows(saved.value.passiveRadiators.map(e => ({ id: e.uuid, radiator: e.passiveRadiator })))
    : []);
  // The bundled section lists the catalogue index — rows keyed by record uuid, fetched when this
  // browser opens (the repo holds them after the first time). A fetch that fails is shown in the
  // section instead of an empty list.
  const bundledRows = ref<readonly PassiveRadiatorRow[]>([]);
  const bundledStatus = ref('');
  void bundledPassiveRadiators.index().then(
    rows => { bundledRows.value = bundledPassiveRadiatorRows(rows); },
    (err: Error) => { bundledStatus.value = err.message; });

  const favorites = ref<string[]>(prefs.favoritePassiveRadiators());
  const favoritesOnly = ref(false);
  const isFavorite = (id: string): boolean => favorites.value.includes(id);
  function toggleFavorite(id: string): void {
    favorites.value = isFavorite(id) ? favorites.value.filter(k => k !== id) : [...favorites.value, id];
    prefs.setFavoritePassiveRadiators(favorites.value);
  }
  function toggleFavoritesOnly(): void {
    favoritesOnly.value = !favoritesOnly.value;
  }

  const matching = <T extends { id: string; name: string }>(rows: readonly T[], q: string): readonly T[] =>
    rows.filter(r => (!q || r.name.toLowerCase().includes(q)) && (!favoritesOnly.value || isFavorite(r.id)));

  const fSaved = computed(() => matching(savedRows.value, filter.value.trim().toLowerCase()));
  const fBundled = computed(() => matching(bundledRows.value, filter.value.trim().toLowerCase()));

  function remove(uuid: string): void {
    const result = myPassiveRadiators.remove(uuid);
    removeError.value = result === 'done' ? '' : `Radiator not deleted. ${libraryWriteReason(result)}`;
    if (result === 'done') removals.value++;
  }

  function close(): void {
    emit('close');
  }

  return {
    filter,
    fSaved,
    fBundled,
    bundledStatus,
    savedStatus,
    favoritesOnly,
    isFavorite,
    toggleFavorite,
    toggleFavoritesOnly,
    remove,
    close,
  };
}
