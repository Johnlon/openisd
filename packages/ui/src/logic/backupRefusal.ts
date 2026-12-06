import {NO_ROOM_TO_BACK_UP, type SavedWriteFailure} from '@openisd/persistence';

export function libraryWriteReason(failure: SavedWriteFailure): string {
  switch (failure) {
    case 'readFailed': return 'Saved library could not be read.';
    case 'storageFull': return 'Browser storage is full.';
    case 'writeFailed': return 'Browser storage could not be written.';
    case 'noRoom': return NO_ROOM_TO_BACK_UP;
    case 'refused': return 'The saved library could not be changed.';
  }
}
