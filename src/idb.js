// A small key-value layer over IndexedDB. One database for the app; data in it stays in this browser on this phone.
const NAME = 'nazar', VERSION = 2, STORES = ['voice', 'rec'];
let opening = null;

function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('No storage in this browser')); return; }
      const rq = indexedDB.open(NAME, VERSION);
      rq.onupgradeneeded = () => { for (const s of STORES) if (!rq.result.objectStoreNames.contains(s)) rq.result.createObjectStore(s); };
      rq.onsuccess = () => {
        const db = rq.result;
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      rq.onerror = () => reject(rq.error);
      rq.onblocked = () => reject(new Error('Storage is busy in another tab'));
    });
    opening.catch(() => { opening = null; });
  }
  return opening;
}

function run(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), rq = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(rq?.result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Storage failed'));
  }));
}

export const idb = {
  get: (store, key) => run(store, 'readonly', s => s.get(key)),
  all: store => run(store, 'readonly', s => s.getAll()),
  put: (store, key, value) => run(store, 'readwrite', s => s.put(value, key)),
  del: (store, key) => run(store, 'readwrite', s => s.delete(key)),
  clear: store => run(store, 'readwrite', s => s.clear()),
};
