/**
 * Aida IndexedDB storage module
 * Keeps all food/product records and compressed photos privately on-device.
 */

const DB_NAME = 'AidaDB';
const DB_VERSION = 1;
const STORE_NAME = 'entries';

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
        store.createIndex('category', 'category', { unique: false });
        store.createIndex('verdict', 'verdict', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `aida_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function getAllEntries() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();

    req.onsuccess = () => {
      const items = Array.isArray(req.result) ? req.result : [];
      items.sort((a, b) => {
        const byDate = (b.createdAt || 0) - (a.createdAt || 0);
        if (byDate !== 0) return byDate;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getEntry(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);

    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveEntry(entry) {
  const db = await openDB();
  const now = Date.now();
  const normalized = {
    id: entry.id || generateId(),
    name: String(entry.name || '').trim(),
    store: String(entry.store || '').trim(),
    category: entry.category || 'Other',
    verdict: ['good', 'okay', 'avoid'].includes(entry.verdict) ? entry.verdict : 'good',
    notes: String(entry.notes || '').trim(),
    photo: typeof entry.photo === 'string' && entry.photo.startsWith('data:image/') ? entry.photo : null,
    createdAt: Number(entry.createdAt) || now,
    updatedAt: now
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(normalized);

    req.onsuccess = () => resolve(normalized);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteEntry(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearAllEntries() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.clear();

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/**
 * Bulk import entries from a JSON backup.
 * @param {Array} rawEntries
 * @param {'merge'|'replace'} mode
 * @returns {Promise<{imported: number, skipped: number}>}
 */
export async function importEntries(rawEntries, mode = 'merge') {
  if (!Array.isArray(rawEntries)) {
    throw new Error('Backup file does not contain a valid entries array.');
  }

  const validCategories = new Set(['Dim Sum', 'Supermarket', 'Restaurant', 'Snacks', 'Other']);
  const validVerdicts = new Set(['good', 'okay', 'avoid']);

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    if (mode === 'replace') {
      store.clear();
    }

    let imported = 0;
    let skipped = 0;
    const now = Date.now();

    for (const item of rawEntries) {
      if (!item || typeof item !== 'object' || !String(item.name || '').trim()) {
        skipped += 1;
        continue;
      }

      const normalized = {
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : generateId(),
        name: String(item.name).trim(),
        store: String(item.store || '').trim(),
        category: validCategories.has(item.category) ? item.category : 'Other',
        verdict: validVerdicts.has(item.verdict) ? item.verdict : 'good',
        notes: String(item.notes || '').trim(),
        photo: typeof item.photo === 'string' && item.photo.startsWith('data:image/') ? item.photo : null,
        createdAt: Number(item.createdAt) || now,
        updatedAt: Number(item.updatedAt) || Number(item.createdAt) || now
      };

      store.put(normalized);
      imported += 1;
    }

    tx.oncomplete = () => resolve({ imported, skipped });
    tx.onerror = () => reject(tx.error || new Error('Import transaction failed'));
  });
}

export function estimateEntriesSizeBytes(entries) {
  try {
    return new Blob([JSON.stringify(entries)]).size;
  } catch {
    return 0;
  }
}
