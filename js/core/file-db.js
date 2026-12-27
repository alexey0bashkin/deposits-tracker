const DB_NAME = 'dt_file_handles_v1';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'primary_db_file';

function openHandleDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB недоступен'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Ошибка открытия IndexedDB'));
  });
}

async function idbGet(key) {
  const db = await openHandleDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openHandleDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(key) {
  const db = await openHandleDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export function isFileDbSupported() {
  return typeof window.showOpenFilePicker === 'function' && typeof window.showSaveFilePicker === 'function';
}

export async function ensureReadWritePermission(handle, { interactive = false } = {}) {
  if (!handle) return false;
  const opts = { mode: 'readwrite' };
  if (typeof handle.queryPermission === 'function') {
    const state = await handle.queryPermission(opts);
    if (state === 'granted') return true;
  }
  if (!interactive || typeof handle.requestPermission !== 'function') return false;
  return (await handle.requestPermission(opts)) === 'granted';
}

export class LinkedFileDB {
  constructor() {
    this.handle = null;
    this.fileName = '';
    this.status = 'unlinked'; // unlinked | ready | needs-permission | saving | saved | error | unsupported
    this.lastError = '';
    this.lastSavedAt = '';
    this._writeQueue = Promise.resolve();
    this._debounceTimer = null;
  }

  getInfo() {
    return {
      supported: isFileDbSupported(),
      linked: Boolean(this.handle),
      fileName: this.fileName,
      status: isFileDbSupported() ? this.status : 'unsupported',
      lastError: this.lastError,
      lastSavedAt: this.lastSavedAt
    };
  }

  async restoreSavedHandle() {
    if (!isFileDbSupported()) {
      this.status = 'unsupported';
      return null;
    }
    try {
      const saved = await idbGet(HANDLE_KEY);
      if (!saved) return null;
      this.handle = saved;
      this.fileName = saved.name || 'capital-db.json';
      const ok = await ensureReadWritePermission(saved, { interactive: false });
      this.status = ok ? 'ready' : 'needs-permission';
      return saved;
    } catch {
      return null;
    }
  }

  async openExistingFile() {
    if (!isFileDbSupported()) throw new Error('Прямая работа с файлом на диске поддерживается только в Chrome/Edge/Яндекс.Браузере на ПК');
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [{ description: 'JSON база Капитал', accept: { 'application/json': ['.json'] } }]
    });
    const ok = await ensureReadWritePermission(handle, { interactive: true });
    if (!ok) throw new Error('Не выдано разрешение на запись в файл');

    const file = await handle.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text);

    this.handle = handle;
    this.fileName = handle.name || file.name || 'capital-db.json';
    this.status = 'ready';
    this.lastError = '';
    await idbSet(HANDLE_KEY, handle);
    return { parsed, fileName: this.fileName };
  }

  async createAndLinkFile(backupObj, suggestedName = 'capital-db.json') {
    if (!isFileDbSupported()) throw new Error('Прямая работа с файлом на диске поддерживается только в Chrome/Edge/Яндекс.Браузере на ПК');
    const handle = await window.showSaveFilePicker({
      suggestedName,
      types: [{ description: 'JSON база Капитал', accept: { 'application/json': ['.json'] } }]
    });
    const ok = await ensureReadWritePermission(handle, { interactive: true });
    if (!ok) throw new Error('Не выдано разрешение на запись в файл');

    this.handle = handle;
    this.fileName = handle.name || suggestedName;
    await idbSet(HANDLE_KEY, handle);
    await this.writeNow(backupObj, { interactive: true });
    return this.fileName;
  }

  async unlinkFile() {
    clearTimeout(this._debounceTimer);
    this.handle = null;
    this.fileName = '';
    this.status = isFileDbSupported() ? 'unlinked' : 'unsupported';
    this.lastError = '';
    await idbDelete(HANDLE_KEY);
  }

  async writeNow(backupObj, { interactive = false } = {}) {
    if (!this.handle) return false;
    const payload = JSON.stringify(backupObj, null, 2);

    this._writeQueue = this._writeQueue
      .catch(() => {})
      .then(async () => {
        this.status = 'saving';
        const ok = await ensureReadWritePermission(this.handle, { interactive });
        if (!ok) {
          this.status = 'needs-permission';
          throw new Error('Нужно разрешить запись в привязанный файл');
        }
        const writable = await this.handle.createWritable();
        await writable.write(payload);
        await writable.close();
        this.lastSavedAt = new Date().toISOString();
        this.lastError = '';
        this.status = 'saved';
      });

    try {
      await this._writeQueue;
      return true;
    } catch (err) {
      this.lastError = err?.message || 'Ошибка записи в файл';
      if (this.status !== 'needs-permission') this.status = 'error';
      throw err;
    }
  }

  scheduleWrite(backupObj, delayMs = 700, onDone = null) {
    if (!this.handle) return;
    clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(async () => {
      try {
        await this.writeNow(backupObj, { interactive: false });
        onDone?.(null);
      } catch (err) {
        onDone?.(err);
      }
    }, delayMs);
  }
}
