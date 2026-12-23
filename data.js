export const DB_NAME = 'sevkiyat_paneli_db';
export const DB_VERSION = 1;
export const APP_VERSION = '1.0.0';

export const DEFAULT_PRODUCTS = [
  'CONNEX', 'ÜÇGEN', 'SAC', 'HAMBURGER', 'SANDVİÇ', 'LAVAŞ',
  'KANEPE', 'BAZLAMA', 'RULO', 'AÇMA', 'HAŞHAŞ', 'GALETA EL YAPIMI'
];

export const SULTANGAZI_A = [
  'MAVI MARMARA', 'AHI EVRAN', 'GÖNEN', 'ESENTEPE', 'MEVLANA',
  'SANKO', 'SAĞLIK OCAĞI', 'GÖÇMENLER', 'DURAK', 'NENE HATUN',
  'SELÇUKLU', 'İKLİM', 'MEKK KONUTLARI', 'DOST', 'YUNUS EMRE',
  'ÇAVUŞBAŞI', 'GAZİ', 'ASLANGAZİ', 'HEYKEL', 'HUZUREVLERİ',
  'ZÜBEYDE', 'SEKİZEVLER', 'KARDELEN', '75.YIL', 'DÖRTYOL'
];

export const SULTANGAZI_B = [
  'ÜÇTEPE', 'ENDER', 'GÜZELTEPE', 'EMNİYETTEPE', 'SANTRAL',
  'OSMANLI PARK', 'MAREŞAL', 'ALİBEYKÖY', 'NAMIK KEMAL', 'TAŞDELEN',
  '100.YIL', 'ŞENGÜZEL', 'VEYSEL KARANİ', 'YENİ NESİL', 'FETİH',
  'ALPEREN', 'YEŞİLPINAR', 'CANAN SOKAK', 'KARADENİZ', 'ZÜMRE', 'HİLAL'
];

export const DEFAULT_SETTINGS = {
  accentColor: '#00a884',
  fontSize: 'normal',
  animations: true,
  haptics: false,
  sound: false,
  wakeLock: false,
  theme: 'dark',
  highContrast: false,
  startTab: 'notlar',
  autoBackupEnabled: false,
  autoBackupFreq: 'daily',
  lastManualBackup: null,
  lastAutoBackupAt: null,
  activePackageId: null,
  profile: { firstName: '', lastName: '', photo: null },
  recordsState: { subTab: 'sevkiyat', viewMode: 'weekly', filter: 'TÜMÜ', selectedDate: null, month: null }
};

let dbPromise = null;

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('packages')) db.createObjectStore('packages', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('routes')) {
        const s = db.createObjectStore('routes', { keyPath: 'id' });
        s.createIndex('packageId', 'packageId', { unique: false });
      }
      if (!db.objectStoreNames.contains('stores')) {
        const s = db.createObjectStore('stores', { keyPath: 'id' });
        s.createIndex('packageId', 'packageId', { unique: false });
      }
      if (!db.objectStoreNames.contains('products')) db.createObjectStore('products', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('notes')) {
        const s = db.createObjectStore('notes', { keyPath: 'id' });
        s.createIndex('packageId', 'packageId', { unique: false });
      }
      if (!db.objectStoreNames.contains('gunSonu')) db.createObjectStore('gunSonu', { keyPath: 'date' });
      if (!db.objectStoreNames.contains('prim')) db.createObjectStore('prim', { keyPath: 'date' });
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('errorLogs')) db.createObjectStore('errorLogs', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function getAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function putItem(storeName, item) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve(item);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteItem(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function logError(context, message) {
  try {
    await putItem('errorLogs', { id: uid('err'), context, message: String(message || 'Bilinmeyen hata'), at: new Date().toISOString() });
    const logs = await getAll('errorLogs');
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const log of logs) {
      if (new Date(log.at).getTime() < cutoff) await deleteItem('errorLogs', log.id);
    }
  } catch (_) {}
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem('sp_settings');
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      profile: { ...DEFAULT_SETTINGS.profile, ...(parsed.profile || {}) },
      recordsState: { ...DEFAULT_SETTINGS.recordsState, ...(parsed.recordsState || {}) }
    };
  } catch (_) {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  localStorage.setItem('sp_settings', JSON.stringify(settings));
}

export async function seedInitialDataIfEmpty() {
  const existingPackages = await getAll('packages');
  const existingProducts = await getAll('products');

  if (existingProducts.length === 0) {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('products', 'readwrite');
      const store = tx.objectStore('products');
      ['genel', 'gunSonu', 'siparis'].forEach((group) => {
        DEFAULT_PRODUCTS.forEach((name, idx) => {
          store.put({ id: uid('prd'), group, name, order: idx });
        });
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  if (existingPackages.length === 0) {
    const pkgId = 'pkg_sultangazi';
    const routeAId = 'rt_sultangazi_a';
    const routeBId = 'rt_sultangazi_b';
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['packages', 'routes', 'stores'], 'readwrite');
      tx.objectStore('packages').put({ id: pkgId, name: 'Sultangazi', createdAt: new Date().toISOString() });
      tx.objectStore('routes').put({ id: routeAId, packageId: pkgId, name: 'A ROTASI', order: 0 });
      tx.objectStore('routes').put({ id: routeBId, packageId: pkgId, name: 'B ROTASI', order: 1 });

      SULTANGAZI_A.forEach((name, idx) => {
        tx.objectStore('stores').put({ id: uid('st'), packageId: pkgId, routeId: routeAId, name, address: '', phone: '', order: idx });
      });
      SULTANGAZI_B.forEach((name, idx) => {
        tx.objectStore('stores').put({ id: uid('st'), packageId: pkgId, routeId: routeBId, name, address: '', phone: '', order: idx });
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    return pkgId;
  }
  return existingPackages[0].id;
}

export async function exportAllDataSnapshot(settings) {
  const [packages, routes, stores, products, notes, gunSonu, prim] = await Promise.all([
    getAll('packages'), getAll('routes'), getAll('stores'), getAll('products'),
    getAll('notes'), getAll('gunSonu'), getAll('prim')
  ]);
  return {
    schemaVersion: DB_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
    data: { packages, routes, stores, products, notes, gunSonu, prim }
  };
}

export function validateBackupSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  if (!snapshot.data || typeof snapshot.data !== 'object') return false;
  const required = ['packages', 'routes', 'stores', 'products', 'notes', 'gunSonu', 'prim'];
  return required.every((k) => Array.isArray(snapshot.data[k]));
}

export async function restoreSnapshotAtomically(snapshot) {
  if (!validateBackupSnapshot(snapshot)) throw new Error('Geçersiz veya bozuk yedek dosyası.');
  const safety = await exportAllDataSnapshot(loadSettings());
  const storesToReplace = ['packages', 'routes', 'stores', 'products', 'notes', 'gunSonu', 'prim'];
  const db = await openDB();

  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(storesToReplace, 'readwrite');
      for (const name of storesToReplace) {
        const os = tx.objectStore(name);
        os.clear();
        for (const item of snapshot.data[name]) os.put(item);
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    if (snapshot.settings) saveSettings({ ...structuredClone(DEFAULT_SETTINGS), ...snapshot.settings });
  } catch (err) {
    await new Promise((resolve) => {
      const tx = db.transaction(storesToReplace, 'readwrite');
      for (const name of storesToReplace) {
        const os = tx.objectStore(name);
        os.clear();
        for (const item of safety.data[name]) os.put(item);
      }
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
    throw err;
  }
}

export async function saveAutoBackup(settings) {
  const snapshot = await exportAllDataSnapshot(settings);
  const record = { id: uid('abk'), createdAt: new Date().toISOString(), snapshot };
  const trySave = async () => putItem('backups', record);
  try {
    await trySave();
  } catch (_) {
    const existing = (await getAll('backups')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (existing.length > 0) {
      await deleteItem('backups', existing[0].id);
      await trySave();
    } else {
      throw new Error('Depolama alanı yetersiz.');
    }
  }
  const all = (await getAll('backups')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  while (all.length > 12) {
    const oldest = all.shift();
    await deleteItem('backups', oldest.id);
  }
  return record;
}

export async function wipeAllAppDataKeepBackups() {
  const db = await openDB();
  const names = ['packages', 'routes', 'stores', 'products', 'notes', 'gunSonu', 'prim', 'drafts'];
  await new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const n of names) tx.objectStore(n).clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  localStorage.removeItem('sp_settings');
}
