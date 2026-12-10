/**
 * Songs the player adds from inside the game (Settings → My songs, or by dropping
 * audio files onto the window). Stored in the browser's IndexedDB, so they stay
 * after a reload and never leave the device.
 */
export interface StoredSong {
  id: string;
  name: string;
  blob: Blob;
  added: number;
}

const DB = 'pahadi-bus';
const STORE = 'songs';
const AUDIO_EXT = /\.(mp3|ogg|oga|m4a|aac|wav|flac|opus|webm)$/i;

let dbP: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbP ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser cannot store songs'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open song storage'));
  });
  dbP.catch(() => (dbP = null));
  return dbP;
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error ?? new Error('Song storage failed'));
        t.onabort = () => reject(t.error ?? new Error('Song storage full?'));
      }),
  );
}

/** "Resham_Firiri-01.mp3" → "Resham Firiri 01" */
export function songTitle(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled';
}

export function isAudioFile(f: File): boolean {
  return f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);
}

/** All saved songs, alphabetical. */
export async function listSongs(): Promise<StoredSong[]> {
  const all = ((await tx<StoredSong[]>('readonly', (s) => s.getAll() as IDBRequest<StoredSong[]>)) ?? []).slice();
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

/** Save audio files; non-audio files are skipped. Returns how many were added. */
export async function addSongs(files: Iterable<File>): Promise<number> {
  const list = [...files].filter(isAudioFile);
  if (!list.length) return 0;
  const now = Date.now();
  await tx('readwrite', (s) => {
    list.forEach((f, k) => {
      const id = `${now.toString(36)}-${k}-${Math.random().toString(36).slice(2, 8)}`;
      s.put({ id, name: songTitle(f.name), blob: f, added: now + k } satisfies StoredSong);
    });
  });
  return list.length;
}

export async function removeSong(id: string): Promise<void> {
  await tx('readwrite', (s) => {
    s.delete(id);
  });
}
