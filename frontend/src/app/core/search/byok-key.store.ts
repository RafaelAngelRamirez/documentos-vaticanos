/**
 * Clave BYOK de síntesis. En Android vive en EncryptedSharedPreferences
 * (Android Keystore). En web, IndexedDB de este origen. Nunca localStorage,
 * nunca backup, nunca logs.
 */

import { Injectable } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

const STORE_KEY = 'dv.search.byok.v1';
const IDB_NAME = 'dv-secure-store';
const IDB_STORE = 'keys';

interface DvSecureStorePlugin {
  get(opts: { key: string }): Promise<{ value: string | null }>;
  set(opts: { key: string; value: string }): Promise<void>;
  remove(opts: { key: string }): Promise<void>;
}

const nativeStore = registerPlugin<DvSecureStorePlugin>('DvSecureStore');

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(): Promise<string | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(STORE_KEY);
    req.onsuccess = () => {
      const value = req.result;
      resolve(typeof value === 'string' && value ? value : null);
    };
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(value: string): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, STORE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbRemove(): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(STORE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

@Injectable({ providedIn: 'root' })
export class ByokKeyStore {
  async get(): Promise<string | null> {
    try {
      if (Capacitor.isNativePlatform()) {
        const row = await nativeStore.get({ key: STORE_KEY });
        const value = String(row?.value || '').trim();
        return value || null;
      }
      return await idbGet();
    } catch {
      return null;
    }
  }

  async set(raw: string): Promise<void> {
    const value = String(raw || '').trim();
    if (!value) {
      await this.clear();
      return;
    }
    if (Capacitor.isNativePlatform()) {
      await nativeStore.set({ key: STORE_KEY, value });
      return;
    }
    await idbSet(value);
  }

  async clear(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      await nativeStore.remove({ key: STORE_KEY });
      return;
    }
    await idbRemove();
  }

  mask(value: string | null): string {
    const key = String(value || '');
    if (key.length < 8) return key ? '••••' : '';
    return `${key.slice(0, 3)}…${key.slice(-2)}`;
  }
}
