import { fromUtf8, randomBytes, utf8 } from "../shared/bytes";

/**
 * What the phone app keeps (its sign-in, its remembered device's secret, its pair's keys), in the
 * browser's IndexedDB, each value encrypted with a key of the app's own that the browser holds as a
 * non-extractable CryptoKey: script can use it but never read it out, so a copy of the storage
 * alone opens nothing. A browser with no IndexedDB (a private window) keeps it in memory, for as
 * long as the page is open.
 */

const DB = "oneprofile";
const STORE = "kept";

/** The key every value is encrypted with, made once and kept, non-extractable, beside them. */
const KEY_NAME = "key";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class Kept {
  private db: Promise<IDBDatabase | null>;
  private key: Promise<CryptoKey> | null = null;
  private readonly memory = new Map<string, unknown>();

  constructor() {
    this.db = new Promise((resolve) => {
      try {
        const open = indexedDB.open(DB, 1);
        open.onupgradeneeded = () => open.result.createObjectStore(STORE);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async raw(name: string): Promise<unknown> {
    const db = await this.db;
    if (!db) return this.memory.get(name);
    return request(db.transaction(STORE).objectStore(STORE).get(name));
  }

  private async put(name: string, value: unknown): Promise<void> {
    const db = await this.db;
    if (!db) return void this.memory.set(name, value);
    await request(db.transaction(STORE, "readwrite").objectStore(STORE).put(value, name));
  }

  private cryptoKey(): Promise<CryptoKey> {
    this.key ??= (async () => {
      const found = (await this.raw(KEY_NAME)) as CryptoKey | undefined;
      if (found) return found;
      const made = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await this.put(KEY_NAME, made);
      return made;
    })();
    return this.key;
  }

  /** The value kept as `name`, or null for none (or one that no longer opens). */
  async get<T>(name: string): Promise<T | null> {
    const sealed = (await this.raw(name)) as { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer } | undefined;
    if (!sealed) return null;
    try {
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv }, await this.cryptoKey(), sealed.data);
      return JSON.parse(fromUtf8(new Uint8Array(plain))) as T;
    } catch {
      return null;
    }
  }

  /** Keeps `value` as `name`, encrypted; null forgets it. */
  async set(name: string, value: unknown): Promise<void> {
    if (value === null) {
      const db = await this.db;
      if (!db) return void this.memory.delete(name);
      await request(db.transaction(STORE, "readwrite").objectStore(STORE).delete(name));
      return;
    }
    const iv = randomBytes(12);
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await this.cryptoKey(), utf8(JSON.stringify(value)));
    await this.put(name, { iv, data });
  }
}
