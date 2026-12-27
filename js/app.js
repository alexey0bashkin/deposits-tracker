import {
  encryptData, decryptData, hasVault, readVault, writeVault,
  hasBiometrics, enableBiometrics, disableBiometrics, unlockWithBiometrics
} from './core/security.js';
import {
  calculateAccount, formatMoney, formatDate, getAnnualTaxLimit
} from './core/calculations.js';
import { makeBackup, validateBackup, mergeData, downloadJSON } from './core/backup.js';
import { makeICS, downloadICS } from './core/calendar.js';
import { LinkedFileDB } from './core/file-db.js';
import {
  $, $$, uid, today, esc, toast, TYPE_NAMES, normalizePin, blankData
} from './core/utils.js';
import {
  appLogoSVG, navItems, renderKeypadHTML, closeAllDropdowns,
  enhanceSelects, bindModalGestures
} from './ui/components.js';
import {
  dashboardView, accountsView, peopleView, personDetailView,
  banksView, historyView, calendarView, settingsView
} from './ui/views.js';
import { createModalController } from './ui/modals.js';
import { hidePreloader } from './ui/preloader.js';

const fileDB = new LinkedFileDB();

const COLOR_PALETTE = [
  '#2563eb', '#0ea5e9', '#10b981', '#8b5cf6',
  '#f59e0b', '#ef4444', '#ec4899', '#334155'
];

function normalizeHexColor(val, fallback = '#2563eb') {
  const s = String(val || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return ('#' + s.slice(1).split('').map(ch => ch + ch).join('')).toLowerCase();
  }
  return fallback;
}

function renderColorPickerHTML(currentColor = '#2563eb', inputId = 'color-input', inputName = 'color') {
  const safeColor = normalizeHexColor(currentColor, '#2563eb');
  const isPreset = COLOR_PALETTE.some(c => c.toLowerCase() === safeColor);

  return `
    <div class="color-picker-box" data-color-picker="${esc(inputId)}" style="display:flex;flex-direction:column;gap:10px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <label style="display:inline-flex;align-items:center;gap:8px;padding:6px 10px;border-radius:12px;background:var(--surface2);border:1px solid var(--border);cursor:pointer">
          <input type="color" data-custom-color value="${esc(safeColor)}" aria-label="Выбрать любой цвет" style="width:32px;height:32px;border:0;padding:0;background:none;cursor:pointer">
          <span class="small">Любой цвет</span>
        </label>
        <input type="text" data-hex-input value="${esc(safeColor)}" maxlength="7" placeholder="#2563eb" aria-label="HEX-код цвета" style="width:104px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">
      </div>

      <div class="profile-colors" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        ${COLOR_PALETTE.map(c => `
          <button type="button" class="profile-color-dot ${isPreset && safeColor === c.toLowerCase() ? 'active' : ''}" data-pick-color="${c}" style="background:${c}" title="${c}" aria-label="Цвет ${c}"></button>
        `).join('')}
      </div>
    </div>
    <input type="hidden" id="${esc(inputId)}" name="${esc(inputName)}" value="${esc(safeColor)}">
  `;
}

function bindColorPicker(container, inputId, onChange = null) {
  if (!container) return;
  const wrap = container.querySelector(`[data-color-picker="${inputId}"]`);
  const hidden = container.querySelector(`#${inputId}`);
  if (!wrap || !hidden) return;

  const presetBtns = [...wrap.querySelectorAll('[data-pick-color]')];
  const customInput = wrap.querySelector('[data-custom-color]');
  const hexInput = wrap.querySelector('[data-hex-input]');

  const applyColor = (raw, { syncHex = true, syncPicker = true } = {}) => {
    const color = normalizeHexColor(raw, '');
    if (!color) return;

    hidden.value = color;
    if (syncPicker && customInput) customInput.value = color;
    if (syncHex && hexInput && document.activeElement !== hexInput) hexInput.value = color;

    presetBtns.forEach(b => {
      b.classList.toggle('active', b.dataset.pickColor.toLowerCase() === color);
    });

    if (typeof onChange === 'function') onChange(color);
  };

  presetBtns.forEach(btn => {
    btn.onclick = () => applyColor(btn.dataset.pickColor);
  });

  if (customInput) {
    const onPicker = () => applyColor(customInput.value, { syncHex: true, syncPicker: false });
    customInput.addEventListener('input', onPicker);
    customInput.addEventListener('change', onPicker);
  }

  if (hexInput) {
    hexInput.addEventListener('input', () => {
      const val = hexInput.value.trim();
      const withHash = val.startsWith('#') ? val : `#${val}`;
      if (/^#[0-9a-fA-F]{6}$/.test(withHash)) {
        applyColor(withHash, { syncHex: false, syncPicker: true });
      }
    });
    hexInput.addEventListener('blur', () => {
      const normalized = normalizeHexColor(hexInput.value, hidden.value || '#2563eb');
      applyColor(normalized);
    });
  }
}

async function saveBlobWithPicker(blob, fileName, { description = 'Файл', accept = {}, fallback = null } = {}) {
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [{ description, accept }]
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (err) {
      if (err?.name === 'AbortError') return false;
      console.warn('[saveBlobWithPicker] fallback:', err);
    }
  }
  if (typeof fallback === 'function') {
    fallback();
    return true;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
  return true;
}

async function safeExportPDFReport(currentData) {
  try {
    const { exportPDFReport } = await import('./core/report.js');
    return await exportPDFReport(currentData, { saveFile: saveBlobWithPicker });
  } catch (err) {
    console.warn('[app.js] PDF-модуль недоступен:', err);
    toast(err?.message || 'PDF-экспорт временно недоступен');
  }
}

const SESSION_PIN_KEY = 'dt_session_pin';
const LAST_ACTIVITY_KEY = 'dt_last_activity_at';
const IDLE_LOCK_MS = 15 * 60 * 1000;
const PAGE_STORAGE_KEY = 'dt_active_page';
const PERSON_STORAGE_KEY = 'dt_selected_person_id';
const SCROLL_STORAGE_KEY = 'dt_scroll_by_route_v1';
const HISTORY_PAGE_SIZE = 10;
const ALLOWED_PAGES = new Set([
  'dashboard', 'accounts', 'people', 'person',
  'banks', 'history', 'calendar', 'settings'
]);

const ROUTES = [
  { pattern: /^\/?$/, page: 'dashboard' },
  { pattern: /^\/dashboard\/?$/, page: 'dashboard' },
  { pattern: /^\/accounts\/?$/, page: 'accounts' },
  { pattern: /^\/people\/?$/, page: 'people' },
  { pattern: /^\/person\/([^/]+)\/?$/, page: 'person', param: 'personId' },
  { pattern: /^\/banks\/?$/, page: 'banks' },
  { pattern: /^\/history\/?$/, page: 'history' },
  { pattern: /^\/calendar\/?$/, page: 'calendar' },
  { pattern: /^\/settings\/?$/, page: 'settings' }
];

function getLockTimeoutMs() {
  const mins = Number(data?.settings?.security?.autoLock ?? 15);
  return mins > 0 ? mins * 60000 : IDLE_LOCK_MS;
}

function touchActivity() {
  const now = Date.now();
  lastActivity = now;
  try { localStorage.setItem(LAST_ACTIVITY_KEY, String(now)); } catch {}
}

function isIdleExpired() {
  let saved = 0;
  try { saved = Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0; } catch {}
  const last = Math.max(saved, lastActivity || 0);
  if (!last) return false;
  return Date.now() - last >= getLockTimeoutMs();
}

function buildHash(targetPage, personId = null) {
  if (targetPage === 'person' && personId) {
    return `#/person/${encodeURIComponent(personId)}`;
  }
  return targetPage === 'dashboard' ? '#/dashboard' : `#/${targetPage}`;
}

function parseHashRoute(hash = location.hash) {
  if (!hash) return null;
  const clean = hash.replace(/^#/, '');
  const path = clean.startsWith('/') ? clean : `/${clean}`;
  for (const r of ROUTES) {
    const m = path.match(r.pattern);
    if (m) {
      return {
        page: r.page,
        personId: r.param ? decodeURIComponent(m[1]) : null
      };
    }
  }
  return { page: 'dashboard', personId: null };
}

const scrollByRoute = loadScrollMap();
let scrollSaveRaf = 0;
let suppressHashChange = false;

function loadScrollMap() {
  const map = new Map();
  try {
    const raw = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        const num = Number(v);
        if (Number.isFinite(num) && num >= 0) map.set(k, num);
      }
    }
  } catch {}
  return map;
}

function flushScrollMapToSession() {
  try {
    const obj = {};
    for (const [k, v] of scrollByRoute.entries()) obj[k] = v;
    sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(obj));
  } catch {}
}

function loadSavedPage() {
  try {
    const saved = localStorage.getItem(PAGE_STORAGE_KEY);
    return ALLOWED_PAGES.has(saved) ? saved : 'dashboard';
  } catch {
    return 'dashboard';
  }
}

function loadSavedPersonId() {
  try {
    return localStorage.getItem(PERSON_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function getInitialRoute() {
  const fromHash = parseHashRoute();
  if (fromHash) return fromHash;
  return { page: loadSavedPage(), personId: loadSavedPersonId() };
}

function persistActiveRoute(nextPage, nextPersonId = null) {
  try {
    if (ALLOWED_PAGES.has(nextPage)) {
      localStorage.setItem(PAGE_STORAGE_KEY, nextPage);
    }
    if (nextPage === 'person' && nextPersonId) {
      localStorage.setItem(PERSON_STORAGE_KEY, nextPersonId);
    } else if (nextPage !== 'person') {
      localStorage.removeItem(PERSON_STORAGE_KEY);
    }
  } catch {}
}

function syncHash(targetPage, personId = null, { replace = false } = {}) {
  const nextHash = buildHash(targetPage, personId);
  if (location.hash === nextHash) return;
  suppressHashChange = true;
  if (replace) {
    history.replaceState(null, '', nextHash);
  } else {
    location.hash = nextHash;
  }
  setTimeout(() => { suppressHashChange = false; }, 0);
}

function getRouteKey(targetPage = page, targetPersonId = selectedPersonId) {
  return targetPage === 'person' && targetPersonId
    ? `person:${targetPersonId}`
    : targetPage;
}

function getScrollTopNow() {
  const main = document.querySelector('.main');
  const winTop = Math.max(
    window.scrollY || 0,
    document.documentElement.scrollTop || 0,
    document.body?.scrollTop || 0
  );
  if (main && main.scrollHeight > main.clientHeight + 2) {
    return Math.max(main.scrollTop || 0, winTop);
  }
  return winTop;
}

function saveCurrentScroll(persistSession = false) {
  const key = getRouteKey();
  const top = Math.max(0, Math.round(getScrollTopNow()));
  scrollByRoute.set(key, top);
  if (persistSession) flushScrollMapToSession();
}

function scheduleSaveCurrentScroll() {
  if (scrollSaveRaf) return;
  scrollSaveRaf = requestAnimationFrame(() => {
    scrollSaveRaf = 0;
    saveCurrentScroll(false);
  });
}

function applyScrollTop(top) {
  const safeTop = Math.max(0, Number(top) || 0);
  const main = document.querySelector('.main');
  if (main) main.scrollTop = safeTop;
  window.scrollTo(0, safeTop);
  document.documentElement.scrollTop = safeTop;
  if (document.body) document.body.scrollTop = safeTop;
}

function restoreScrollForRoute(targetPage = page, targetPersonId = selectedPersonId) {
  const key = getRouteKey(targetPage, targetPersonId);
  const targetTop = scrollByRoute.get(key) ?? 0;
  applyScrollTop(targetTop);
  requestAnimationFrame(() => {
    applyScrollTop(targetTop);
    requestAnimationFrame(() => applyScrollTop(targetTop));
  });
}

function normalizeAlarmTime(raw) {
  const s = String(raw || '').trim();
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(s) ? s : '09:00';
}

function setSessionPin(pin) {
  try {
    if (pin) sessionStorage.setItem(SESSION_PIN_KEY, pin);
    else sessionStorage.removeItem(SESSION_PIN_KEY);
  } catch {}
}

function getSessionPin() {
  try {
    return sessionStorage.getItem(SESSION_PIN_KEY) || '';
  } catch {
    return '';
  }
}

function formatBackupDateTime(iso) {
  if (!iso) return 'не указано';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const datePart = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(d);
  const timePart = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit'
  }).format(d);
  return `${datePart} в ${timePart}`;
}

function extractBackupMeta(parsed, fileName = '') {
  const d = parsed?.data || {};
  const rawProfileName = String(d?.settings?.profile?.name || '').trim();
  const profileName = rawProfileName || 'Без имени (Профиль)';
  const profileColor = d?.settings?.profile?.color || '#2563eb';
  const exportedIso = parsed?.exportedAt || d?.settings?.lastBackupAt || d?.settings?.updatedAt || '';
  const exportedText = formatBackupDateTime(exportedIso);
  const banksCount = (d.banks || []).length;
  const ownersCount = (d.owners || []).length;
  const accountsCount = (d.accounts || []).length;
  const txCount = (d.transactions || []).length;

  return {
    fileName,
    profileName,
    profileInitial: (Array.from(rawProfileName || 'П')[0] || 'П').toUpperCase(),
    profileColor,
    exportedIso,
    exportedText,
    banksCount,
    ownersCount,
    accountsCount,
    txCount,
    statsText: `людей: ${ownersCount}, банков: ${banksCount}, счетов: ${accountsCount}, операций: ${txCount}`
  };
}

function renderBackupMetaCardHTML(meta) {
  return `
    <div style="padding:12px 14px;border-radius:14px;background:var(--surface2);border:1px solid var(--border);margin-bottom:12px;text-align:left">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <span class="profile-avatar" style="width:32px;height:32px;font-size:14px;flex:none;background:${esc(meta.profileColor)}">${esc(meta.profileInitial)}</span>
        <div style="min-width:0">
          <div style="font-weight:600;font-size:14px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(meta.profileName)}</div>
          ${meta.fileName ? `<div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(meta.fileName)}</div>` : ''}
        </div>
      </div>
      <div class="small" style="display:flex;flex-direction:column;gap:4px;color:var(--text)">
        <div><span class="muted">Создан:</span> <b>${esc(meta.exportedText)}</b></div>
        <div><span class="muted">Данные:</span> ${esc(meta.statsText)}</div>
      </div>
    </div>
  `;
}

const initialRoute = getInitialRoute();

let data = null,
  password = '',
  isSessionUnlocked = false,
  page = initialRoute.page,
  selectedPersonId = initialRoute.personId,
  modalStack = [],
  searchTerm = '',
  filterType = 'all',
  filterOwner = 'all',
  sortBy = 'balanceDesc',
  bankSearchTerm = '',
  bankSortBy = 'balanceDesc',
  peopleSearchTerm = '',
  peopleFilterStatus = 'all',
  peopleSortBy = 'balanceDesc',
  historySearchTerm = '',
  historyFilterType = 'all',
  historySortBy = 'dateDesc',
  historyLimit = HISTORY_PAGE_SIZE,
  calMonth = today().slice(0, 7),
  calSelectedDate = null,
  calSearchTerm = '',
  calFilterType = 'all',
  calFilterBank = 'all',
  calSortBy = 'dateAsc',
  viewMode = localStorage.getItem('dt_view_mode') === 'list' ? 'list' : 'cards',
  lockTimer = null,
  lastActivity = Date.now(),
  hideBalances = localStorage.getItem('dt_hide_balances') === '1',
  isAuthenticating = false,
  lockKeyHandler = null,
  globalInstalled = false,
  swipeInstalled = false;

let vaultWritePromise = Promise.resolve();
let calcCache = null;

function invalidateCalcCache() {
  calcCache = null;
}

function setPage(nextPage, nextPersonId = undefined, { updateHash = true, replaceHash = false } = {}) {
  saveCurrentScroll(false);
  page = ALLOWED_PAGES.has(nextPage) ? nextPage : 'dashboard';
  if (nextPersonId !== undefined) {
    selectedPersonId = nextPersonId;
  }
  if (page === 'history') {
    historyLimit = HISTORY_PAGE_SIZE;
  }
  persistActiveRoute(page, selectedPersonId);
  if (updateHash) {
    syncHash(page, selectedPersonId, { replace: replaceHash });
  }
  flushScrollMapToSession();
}

function normalizeStateData(raw) {
  const base = raw || {};
  base.owners ??= [];
  if (!base.owners.length) {
    const pName = String(base.settings?.profile?.name || '').trim() || 'Я';
    base.owners.push({
      id: 'default_owner',
      name: pName,
      color: base.settings?.profile?.color || '#2563eb',
      comment: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }
  const validOwnerIds = new Set(base.owners.map(o => o.id));
  const fallbackOwnerId = base.owners[0].id;

  base.accounts = (base.accounts || []).map(acc => {
    if (!acc.ownerId) return { ...acc, ownerId: fallbackOwnerId };
    if (validOwnerIds.has(acc.ownerId)) return acc;
    const restored = {
      id: acc.ownerId,
      name: `Владелец ${String(acc.ownerId).slice(0, 8)}`,
      color: '#94a3b8',
      comment: 'Восстановлен автоматически',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      _restored: true
    };
    base.owners.push(restored);
    validOwnerIds.add(restored.id);
    return acc;
  });

  if (!Array.isArray(base.banks)) base.banks = [];
  if (!Array.isArray(base.transactions)) base.transactions = [];
  if (!Array.isArray(base.history)) base.history = [];
  if (!Array.isArray(base.calendarEvents)) base.calendarEvents = [];
  if (!base.settings) base.settings = blankData().settings;
  base.settings.calendar = {
    alarmDays: [14, 7, 1],
    includeDetails: true,
    alarmTime: '09:00',
    ...(base.settings.calendar || {})
  };
  base.settings.calendar.alarmTime = normalizeAlarmTime(base.settings.calendar.alarmTime);
  return base;
}

function writeVaultQueued(snapshot, pin) {
  if (!snapshot || !pin) return Promise.resolve();
  vaultWritePromise = vaultWritePromise
    .catch(() => {})
    .then(async () => {
      const encrypted = await encryptData(snapshot, pin);
      await writeVault(encrypted);
    })
    .catch(e => {
      console.error('Vault write error:', e);
      toast(e.message || 'Ошибка сохранения локального хранилища');
    });
  return vaultWritePromise;
}

function save() {
  if (!data) return Promise.resolve();
  const nowIso = new Date().toISOString();
  data = normalizeStateData(data);
  data.settings.updatedAt = nowIso;
  for (const acc of data.accounts) {
    if (!acc.updatedAt) acc.updatedAt = nowIso;
  }
  invalidateCalcCache();

  const snapshot = structuredClone(data);
  if (fileDB.handle) {
    fileDB.scheduleWrite(makeBackup(snapshot), 800, err => {
      if (err && fileDB.status === 'needs-permission') {
        toast('Нажмите «Разрешить запись», чтобы обновить файл на диске');
      } else if (err) {
        toast(err.message || 'Ошибка записи в файл на диске');
      }
      if (page === 'dashboard' || page === 'settings') {
        render({ preserveScroll: true });
      }
    });
  }

  if (password) return writeVaultQueued(snapshot, password);
  return Promise.resolve();
}

function persist() {
  render({ preserveScroll: true });
  return save();
}

function log(accountId, type, before, after, comment = '') {
  data.history.unshift({
    id: uid(),
    accountId,
    date: today(),
    type,
    amountBefore: before,
    amountAfter: after,
    comment,
    snapshot: structuredClone(data.accounts.find(a => a.id === accountId) || {}),
    createdAt: new Date().toISOString()
  });
  invalidateCalcCache();
}

function getProfileInfo() {
  const rawName = String(data?.settings?.profile?.name || '').trim();
  const displayName = rawName || 'Профиль';
  const firstChar = Array.from(rawName || 'П')[0]?.toUpperCase() || 'П';
  const color = data?.settings?.profile?.color || '#2563eb';
  return { rawName, displayName, initial: firstChar, color };
}

async function openLinkedFileDB({ fromWelcome = false } = {}) {
  try {
    const { parsed, fileName } = await fileDB.openExistingFile();
    const valid = validateBackup(parsed);
    const applyLoadedFile = async () => {
      const nextData = normalizeStateData({ ...blankData(), ...valid.data });
      nextData.onboarded = true;
      nextData.settings.updatedAt = new Date().toISOString();

      data = nextData;
      invalidateCalcCache();
      isSessionUnlocked = true;
      modalStack = [];
      touchActivity();

      if (password) {
        await writeVaultQueued(structuredClone(data), password);
        render();
        scheduleLock();
        toast(`Открыт файл: ${fileName}`);
      } else if (fromWelcome) {
        render();
        changePassword();
        toast(`Открыт файл: ${fileName}. Задайте PIN для локального сейфа`);
      } else {
        render();
        toast(`Открыт файл: ${fileName}`);
      }
    };

    if (fromWelcome || !data) {
      await applyLoadedFile();
      return;
    }

    const meta = extractBackupMeta(valid, fileName);
    const diff = computeBackupDiff(data, valid.data, 'replace');

    confirmModal({
      title: 'Открыть другой файл базы?',
      message: `Текущие данные будут заменены содержимым файла «${fileName}».`,
      details: renderBackupMetaCardHTML(meta) + renderBackupDiffHTML(diff),
      confirmLabel: 'Открыть и заменить',
      danger: true,
      onConfirm: applyLoadedFile
    });
  } catch (err) {
    if (err?.name === 'AbortError') return;
    toast(err?.message || 'Не удалось открыть файл базы');
  }
}

async function createLinkedFileDB() {
  try {
    const fileName = await fileDB.createAndLinkFile(makeBackup(data), 'capital-db.json');
    render({ preserveScroll: true });
    toast(`Файл привязан: ${fileName}`);
  } catch (err) {
    if (err?.name === 'AbortError') return;
    toast(err?.message || 'Не удалось создать файл базы');
  }
}

async function syncLinkedFileNow() {
  try {
    await fileDB.writeNow(makeBackup(data), { interactive: true });
    render({ preserveScroll: true });
    toast(`Сохранено в файл: ${fileDB.fileName}`);
  } catch (err) {
    toast(err?.message || 'Не удалось записать в файл');
  }
}

async function unlinkLinkedFileDB() {
  await fileDB.unlinkFile();
  render({ preserveScroll: true });
  toast('Файл отвязан');
}

function enterFromBackupJSON(mode = 'replace') {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    try {
      const file = input.files?.[0];
      if (!file) return;
      const parsed = validateBackup(JSON.parse(await file.text()));
      const baseLocal = data ? normalizeStateData(data) : normalizeStateData(blankData());
      const nextData = normalizeStateData(
        mode === 'merge' ? mergeData(baseLocal, parsed.data) : { ...blankData(), ...parsed.data }
      );
      nextData.onboarded = true;
      nextData.settings.updatedAt = new Date().toISOString();

      data = nextData;
      invalidateCalcCache();
      isSessionUnlocked = true;
      modalStack = [];
      touchActivity();

      if (password) {
        await writeVaultQueued(structuredClone(data), password);
        render();
        scheduleLock();
        toast('Локальная копия загружена из JSON');
      } else {
        render();
        changePassword();
        toast('JSON загружен. Задайте PIN для локального сейфа');
      }
    } catch (e) {
      toast(e?.message || 'Не удалось загрузить JSON-бэкап');
    }
  };
  input.click();
}

function renderLocalWelcomeScreen() {
  hidePreloader();
  detachLockKeys();
  const app = $('#app');
  const fileInfo = fileDB.getInfo();

  app.innerHTML = `
    <div class="lock-screen" style="display:flex;align-items:center;justify-content:center;min-height:100dvh;width:100%;padding:24px;box-sizing:border-box;">
      <div class="lock-card" style="width:min(440px,100%);margin:0 auto;text-align:center">
        <div class="brandmark" style="margin:0 auto 12px">${appLogoSVG}</div>
        <h1 style="margin:0 0 8px">Капитал</h1>
        <p class="muted" style="margin:0 0 18px;font-size:14px;line-height:1.5">
          Локальный режим: все данные хранятся на этом устройстве${fileInfo.supported ? ' или напрямую в одном JSON-файле на диске' : ''}.
        </p>
        <div style="display:flex;flex-direction:column;gap:10px">
          <button type="button" class="primary" id="welcome-new-btn" style="width:100%;justify-content:center">Создать локальный сейф</button>
          ${fileInfo.supported ? `<button type="button" id="welcome-open-file-btn" style="width:100%;justify-content:center">Открыть файл базы (.json)</button>` : ''}
          <button type="button" id="welcome-backup-btn" style="width:100%;justify-content:center">Загрузить из JSON-бэкапа</button>
        </div>
      </div>
    </div>
  `;

  $('#welcome-new-btn').onclick = () => {
    data = normalizeStateData(blankData());
    invalidateCalcCache();
    isSessionUnlocked = true;
    touchActivity();
    render();
    changePassword();
  };
  if ($('#welcome-open-file-btn')) {
    $('#welcome-open-file-btn').onclick = () => openLinkedFileDB({ fromWelcome: true });
  }
  $('#welcome-backup-btn').onclick = () => enterFromBackupJSON('replace');
}

function openProfileModal() {
  const profile = getProfileInfo();
  const lastBackup = data?.settings?.lastBackupAt;
  const fileInfo = fileDB.getInfo();

  openModal(
    'Профиль',
    `
      <div class="profile-modal-preview">
        <div class="profile-avatar-lg" id="profile-preview-avatar" style="background:${esc(profile.color)}">${esc(profile.initial)}</div>
        <div class="profile-preview-text">
          <strong id="profile-preview-name">${esc(profile.displayName)}</strong>
          <small class="muted">${fileInfo.linked ? `Файл: ${esc(fileInfo.fileName)}` : 'Локальное хранилище (localStorage)'}</small>
        </div>
      </div>

      <div class="form-grid">
        <label class="wide">Ваше имя
          <input id="profile-name-input" name="name" maxlength="40" value="${esc(profile.rawName)}" autocomplete="name">
        </label>

        <div class="wide">
          <label style="margin-bottom:6px;display:block">Цвет аватара</label>
          ${renderColorPickerHTML(profile.color, 'profile-color-input', 'color')}
        </div>

        <div class="wide" style="margin-top:4px;padding-top:14px;border-top:1px solid var(--border)">
          <label style="margin-bottom:8px;display:block">Отчёт и резервная копия</label>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
            <button type="button" id="profile-pdf-btn" class="primary" style="grid-column:1 / -1;justify-content:center">PDF-отчёт</button>
            <button type="button" id="profile-export-btn" style="justify-content:center">Сделать бэкап (JSON)</button>
            <button type="button" id="profile-import-btn" style="justify-content:center">Загрузить JSON</button>
          </div>
          <div class="muted small" style="margin-top:6px">
            ${lastBackup ? `Последний JSON-бэкап: ${esc(formatBackupDateTime(lastBackup))}` : 'ⓘ Вы ещё не создавали резервную копию.'}
          </div>
        </div>
      </div>
    `,
    'Сохранить'
  );

  const nameInput = $('#profile-name-input');
  const previewAvatar = $('#profile-preview-avatar');
  const previewName = $('#profile-preview-name');

  const syncPreview = (nextColor = null) => {
    const val = nameInput.value.trim();
    previewAvatar.textContent = (Array.from(val || 'П')[0] || 'П').toUpperCase();
    previewName.textContent = val || 'Профиль';
    previewAvatar.style.background = nextColor || $('#profile-color-input')?.value || '#2563eb';
  };

  nameInput.addEventListener('input', () => syncPreview());
  bindColorPicker($('#modal-form'), 'profile-color-input', c => syncPreview(c));

  $('#profile-pdf-btn').onclick = () => safeExportPDFReport(data);
  $('#profile-export-btn').onclick = () => exportAll();
  $('#profile-import-btn').onclick = () => {
    openModal(
      'Загрузить JSON-бэкап',
      `
        <p class="muted" style="margin:0 0 12px;line-height:1.45">Выберите способ загрузки данных из JSON-файла:</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button type="button" class="primary" id="profile-import-replace-btn" style="width:100%;justify-content:center">Заменить текущие данные</button>
          <button type="button" id="profile-import-merge-btn" style="width:100%;justify-content:center">Объединить с текущими</button>
        </div>
      `,
      'Закрыть'
    );
    $('#profile-import-replace-btn').onclick = () => { closeModal(true); importFile('replace'); };
    $('#profile-import-merge-btn').onclick = () => { closeModal(true); importFile('merge'); };
    $('#modal-form').onsubmit = e => { e.preventDefault(); closeModal(); };
  };

  $('#modal-form').onsubmit = async e => {
    e.preventDefault();
    const form = new FormData(e.target);
    data.settings.profile = {
      ...(data.settings.profile || {}),
      name: String(form.get('name') || '').trim(),
      color: String(form.get('color') || '#2563eb').trim(),
      updatedAt: new Date().toISOString()
    };
    closeModal();
    await persist();
    toast('Профиль сохранён');
  };
}

function bankName(id) {
  return data.banks.find(b => b.id === id)?.name || 'Без банка';
}

function ownerName(id) {
  const owners = data?.owners || [];
  return owners.find(o => o.id === id)?.name || owners[0]?.name || 'Без владельца';
}

function activeTaxLimit(year = new Date().getFullYear()) {
  const raw = Number(data?.settings?.taxLimit);
  const custom = raw === 150000000 ? 0 : raw;
  return getAnnualTaxLimit(year, custom);
}

function ensureCalcCache() {
  if (calcCache) return calcCache;
  const map = new Map();
  const active = [];
  for (const a of data.accounts) {
    map.set(a.id, calculateAccount(a, data.transactions));
    if (a.status === 'active') active.push(a);
  }
  calcCache = { map, active };
  return calcCache;
}

function accountCalc(a) {
  const cache = ensureCalcCache();
  if (cache.map.has(a.id)) return cache.map.get(a.id);
  const res = calculateAccount(a, data.transactions);
  cache.map.set(a.id, res);
  return res;
}

function activeAccounts() {
  return ensureCalcCache().active;
}

function generateAccountMeta(type, bankId, endDate, rate, ownerId = '') {
  const typeLabel = TYPE_NAMES[type] || 'Вклад';
  const bank = data.banks.find(b => b.id === bankId);
  const owner = (data.owners || []).find(o => o.id === ownerId);
  const tags = [typeLabel.toLowerCase()];
  if (owner?.name) tags.push(owner.name.toLowerCase());
  if (bank?.name) tags.push(bank.name.toLowerCase());
  if (endDate) tags.push(endDate.slice(0, 4));
  if (Number(rate) >= 18) tags.push('высокая ставка');
  return {
    name: bank ? `${typeLabel} · ${bank.name}` : typeLabel,
    tags: [...new Set(tags)].join(', ')
  };
}

function collectAllCalendarEvents() {
  const items = [];
  for (const a of activeAccounts()) {
    const bName = bankName(a.bankId);
    const pName = ownerName(a.ownerId);
    const calc = accountCalc(a);
    if (a.endDate) {
      items.push({
        uid: `${a.id}-end_date`, account: a, accountId: a.id, accountName: a.name,
        ownerId: a.ownerId || '', ownerName: pName, bankId: a.bankId || '', bankName: bName,
        type: 'end_date', typeLabel: 'Окончание вклада', title: `Окончание: ${a.name} (${bName})`,
        date: a.endDate, principalBalance: calc.principalBalance,
        amountText: formatMoney(calc.finalBalance, a.currency), rate: Number(a.rate || 0)
      });
    }
    if (a.interestPayment !== 'end' && a.nextInterestDate) {
      items.push({
        uid: `${a.id}-interest_payment`, account: a, accountId: a.id, accountName: a.name,
        ownerId: a.ownerId || '', ownerName: pName, bankId: a.bankId || '', bankName: bName,
        type: 'interest_payment', typeLabel: 'Выплата процентов', title: `Выплата процентов: ${a.name} (${bName})`,
        date: a.nextInterestDate, principalBalance: calc.principalBalance,
        amountText: formatMoney(calc.principalBalance, a.currency), rate: Number(a.rate || 0)
      });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

function eventRecords() {
  const now = today();
  const limit = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const out = [];
  for (const a of activeAccounts()) {
    if (a.endDate && a.endDate >= now && a.endDate <= limit) {
      out.push({ account: a, type: 'end_date', date: a.endDate, title: `Окончание: ${a.name}` });
    }
    if (a.interestPayment !== 'end' && a.nextInterestDate && a.nextInterestDate >= now && a.nextInterestDate <= limit) {
      out.push({ account: a, type: 'interest_payment', date: a.nextInterestDate, title: `Выплата процентов: ${a.name}` });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function markCalendarOutdated(accountId) {
  for (const e of data.calendarEvents.filter(x => x.accountId === accountId && x.status === 'active')) {
    const a = data.accounts.find(x => x.id === accountId);
    const date = e.type === 'end_date' ? a?.endDate : a?.nextInterestDate;
    if (date !== e.date) e.status = 'outdated';
  }
}

function openModal(title, body, submitLabel = 'Сохранить', onRestore = null) {
  saveCurrentScroll(false);
  const html = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal" id="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-handle" id="modal-handle" aria-hidden="true"><span></span></div>
        <div class="modal-header">
          <h2>${title}</h2>
          <button type="button" class="modal-close-x" data-action="close-modal" aria-label="Закрыть">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <form id="modal-form">
          ${body}
          <div class="modal-actions">
            <button type="button" data-action="close-modal">${modalStack.length > 0 ? 'Назад' : 'Отмена'}</button>
            <button type="submit" class="primary">${submitLabel}</button>
          </div>
        </form>
      </div>
    </div>
  `;
  modalStack.push({ html, onRestore });
  render({ preserveScroll: true });
}

function replaceTopModal() {
  modalStack.pop();
}

function closeModal(all = false) {
  if (all) {
    modalStack = [];
    render({ preserveScroll: true });
    return;
  }
  modalStack.pop();
  const prev = modalStack[modalStack.length - 1];
  if (prev?.onRestore) {
    modalStack.pop();
    prev.onRestore();
    return;
  }
  render({ preserveScroll: true });
}

function confirmModal({ title, message, details = '', confirmLabel = 'Подтвердить', danger = false, onConfirm }) {
  openModal(
    title,
    `
      <p style="margin:0 0 10px;line-height:1.5">${esc(message)}</p>
      ${details ? `<p class="muted small" style="margin:0;line-height:1.45">${details}</p>` : ''}
    `,
    confirmLabel
  );
  const submitBtn = $('#modal-form button[type="submit"]');
  if (danger && submitBtn) {
    submitBtn.classList.remove('primary');
    submitBtn.classList.add('danger');
  }
  $('#modal-form').onsubmit = async e => {
    e.preventDefault();
    closeModal();
    await onConfirm();
  };
}

function deleteAccountById(id, { closeAllModals = false } = {}) {
  const a = data.accounts.find(x => x.id === id);
  if (!a) return;
  const txCount = (data.transactions || []).filter(t => t.accountId === id).length;
  confirmModal({
    title: 'Удалить вклад или счёт?',
    message: `«${a.name}» будет удалён без возможности восстановления.`,
    details: txCount
      ? `Также будут удалены связанные операции (${txCount}) и записи истории по этому счёту.`
      : 'Связанные записи истории по этому счёту также будут удалены.',
    confirmLabel: 'Удалить',
    danger: true,
    onConfirm: async () => {
      data.accounts = data.accounts.filter(x => x.id !== id);
      data.transactions = (data.transactions || []).filter(t => t.accountId !== id);
      data.history = (data.history || []).filter(h => h.accountId !== id);
      data.calendarEvents = (data.calendarEvents || []).filter(ev => ev.accountId !== id);
      invalidateCalcCache();
      if (closeAllModals) closeModal(true);
      await persist();
      toast('Вклад удалён');
    }
  });
}

function getContext() {
  const activePerson = (data?.owners || []).find(o => o.id === selectedPersonId) || data?.owners?.[0] || null;
  return {
    data,
    profile: getProfileInfo(),
    fileDbInfo: fileDB.getInfo(),
    hideBalances, viewMode, filterType, filterOwner, searchTerm, sortBy,
    bankSearchTerm, bankSortBy, peopleSearchTerm, peopleFilterStatus, peopleSortBy,
    historySearchTerm, historyFilterType, historySortBy, historyLimit,
    selectedPersonId: activePerson?.id || null,
    calMonth, calSelectedDate, calSearchTerm, calFilterType, calFilterBank, calSortBy,
    save, log, persist, render, bankName, ownerName, activeTaxLimit,
    accountCalc, activeAccounts, generateAccountMeta, collectAllCalendarEvents,
    eventRecords, markCalendarOutdated, openModal, closeModal, openProfileModal,
    exportAll, importFile, renderColorPickerHTML, bindColorPicker
  };
}

const modals = createModalController({
  get data() { return data; },
  get hideBalances() { return hideBalances; },
  save, persist, log, render, bankName, ownerName,
  accountCalc, generateAccountMeta, markCalendarOutdated,
  openModal, closeModal, replaceTopModal,
  renderColorPickerHTML, bindColorPicker
});

const HEADER_META = {
  dashboard: { title: 'Обзор', eyebrow: 'Сводка портфеля' },
  accounts: { title: 'Счета и вклады', eyebrow: 'Управление активами' },
  people: { title: 'Люди', eyebrow: 'Владельцы и лимиты' },
  person: { title: 'Человек', eyebrow: 'Профиль пользователя' },
  banks: { title: 'Банки', eyebrow: 'Страхование и лимиты' },
  history: { title: 'История', eyebrow: 'Хронология событий' },
  calendar: { title: 'Календарь', eyebrow: 'Напоминания и даты' },
  settings: { title: 'Настройки', eyebrow: 'Параметры и защита' }
};

const VIEWS = {
  dashboard: dashboardView,
  accounts: accountsView,
  people: peopleView,
  person: personDetailView,
  banks: banksView,
  history: historyView,
  calendar: calendarView,
  settings: settingsView
};

function renderFileDbBarHTML() {
  const info = fileDB.getInfo();
  if (!info.supported) {
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:14px;border-radius:14px;background:var(--surface2);border:1px solid var(--border)">
        <div class="small">
          <b>Локальная копия</b>
          ${data?.settings?.lastBackupAt
            ? `<div class="muted">Последний бэкап: ${esc(formatBackupDateTime(data.settings.lastBackupAt))}</div>`
            : `<div class="muted">ⓘ Вы ещё не создавали резервную копию.</div>`}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="primary" data-action="export">Сохранить JSON-копию</button>
          <button type="button" data-action="import-replace">Загрузить JSON</button>
        </div>
      </div>
    `;
  }

  let statusText = 'Файл на диске не привязан';
  if (info.linked) {
    if (info.status === 'saving') statusText = `Сохранение в ${info.fileName}…`;
    else if (info.status === 'saved') statusText = `Сохранено в ${info.fileName}${info.lastSavedAt ? ` · ${formatBackupDateTime(info.lastSavedAt)}` : ''}`;
    else if (info.status === 'needs-permission') statusText = `Нужно разрешение на запись в ${info.fileName}`;
    else if (info.status === 'error') statusText = `Ошибка записи в ${info.fileName}: ${info.lastError || 'проверьте доступ'}`;
    else statusText = `Привязан файл: ${info.fileName}`;
  }

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:14px;border-radius:14px;background:var(--surface2);border:1px solid var(--border)">
      <div class="small">
        <b>${info.linked ? 'Файл базы данных' : 'Локальная копия'}</b>
        <div class="muted">${esc(statusText)}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${info.linked ? `
          ${info.status === 'needs-permission' || info.status === 'error'
            ? `<button type="button" class="primary" data-action="file-sync">Разрешить и сохранить</button>`
            : `<button type="button" data-action="file-sync">Сохранить в файл</button>`}
          <button type="button" data-action="file-open">Другой файл</button>
          <button type="button" data-action="file-unlink">Отвязать</button>
        ` : `
          <button type="button" class="primary" data-action="file-open">Открыть файл</button>
          <button type="button" data-action="file-link">Создать файл</button>
          <button type="button" data-action="export">JSON-копия</button>
        `}
      </div>
    </div>
  `;
}

function render({ preserveScroll = false } = {}) {
  if (!data) return;
  hidePreloader();
  data = normalizeStateData(data);
  const app = $('#app');

  if (page === 'person' && (!selectedPersonId || !(data.owners || []).some(o => o.id === selectedPersonId))) {
    setPage('people', null, { replaceHash: true });
  }

  const activePersonObj = (data.owners || []).find(o => o.id === selectedPersonId) || data.owners?.[0] || null;
  const currentMeta = page === 'person'
    ? { title: activePersonObj?.name || 'Человек', eyebrow: 'Профиль пользователя' }
    : (HEADER_META[page] || HEADER_META.dashboard);

  const nowDate = new Date();
  const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(nowDate);
  const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(nowDate);
  const todayFormatted = `${weekday[0].toUpperCase()}${weekday.slice(1)}, ${dayMonth}`;
  const profile = getProfileInfo();
  const ctx = getContext();
  const navPageForActive = page === 'person' ? 'people' : page;

  const sidebarNavHTML = navItems
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${navPageForActive === id ? 'active' : ''}">
        <span class="navicon">${icon}</span>
        ${label}
      </button>
    `)
    .join('');

  const mobileActiveIdx = Math.max(0, navItems.findIndex(([id]) => id === navPageForActive));
  const mobileNavHTML = navItems
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${navPageForActive === id ? 'active' : ''}">
        <span class="m-icon">${icon}</span>
        <span class="m-label">${label}</span>
      </button>
    `)
    .join('');

  const homeBackupBarHTML = page === 'dashboard' ? renderFileDbBarHTML() : '';

  const viewHTML = (VIEWS[page] || dashboardView)(ctx);

  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brandmark">${appLogoSVG}</div>
          <div>
            <strong>Капитал</strong>
            <small>личные накопления</small>
          </div>
        </div>
        <nav class="nav">${sidebarNavHTML}</nav>
        <button type="button" class="sidebar-profile-btn" data-action="open-profile" title="Открыть профиль">
          <span class="profile-avatar" style="background:${esc(profile.color)}">${esc(profile.initial)}</span>
          <span class="sidebar-profile-meta">
            <strong>${esc(profile.displayName)}</strong>
            <small>${profile.rawName ? 'Локальный профиль' : 'Указать имя'}</small>
          </span>
          <svg class="sidebar-profile-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 5 5 5-5 5"/></svg>
        </button>
      </aside>

      <main class="main" style="min-width:0">
        <header class="topbar">
          <div class="topbar-title-group">
            <div class="topbar-heading">
              <span class="topbar-eyebrow">${currentMeta.eyebrow}</span>
              <h1>${esc(currentMeta.title)}</h1>
            </div>
            <div class="topbar-right">
              <div class="topbar-date">
                <span class="topbar-date-dot" aria-hidden="true"></span>
                <span>${todayFormatted}</span>
              </div>
              <button type="button" class="mobile-profile-btn" data-action="open-profile" aria-label="Профиль" title="${esc(profile.displayName)}">
                <span class="profile-avatar" style="background:${esc(profile.color)}">${esc(profile.initial)}</span>
                ${profile.rawName ? `<span class="mobile-profile-name">${esc(profile.rawName)}</span>` : ''}
              </button>
            </div>
          </div>
        </header>
        <section class="content" style="min-width:0">${homeBackupBarHTML}${viewHTML}</section>
      </main>
    </div>

    <nav class="mobile-nav" aria-label="Навигация">
      <div class="mobile-nav-pill" id="mobile-nav-pill" style="--tab-count:${navItems.length};--active-idx:${mobileActiveIdx}">
        <div class="mobile-nav-indicator" id="mobile-nav-indicator" aria-hidden="true"></div>
        ${mobileNavHTML}
      </div>
    </nav>

    ${modalStack.length ? modalStack[modalStack.length - 1].html : ''}
  `;

  if (!preserveScroll) {
    restoreScrollForRoute(page, selectedPersonId);
  } else {
    const key = getRouteKey(page, selectedPersonId);
    const savedTop = scrollByRoute.get(key);
    if (typeof savedTop === 'number') applyScrollTop(savedTop);
  }

  wire();
}

function bindMobileNavSlider() {
  const pill = $('#mobile-nav-pill');
  const indicator = $('#mobile-nav-indicator');
  if (!pill || !indicator) return;

  const buttons = $$('button[data-page]', pill);
  const count = buttons.length;
  if (!count) return;

  let dragging = false, moved = false, startX = 0;
  const navPageForActive = page === 'person' ? 'people' : page;
  let previewIdx = Math.max(0, navItems.findIndex(([id]) => id === navPageForActive));

  const getIndexFromClientX = clientX => {
    const rect = pill.getBoundingClientRect();
    const innerWidth = rect.width - 8;
    const relX = Math.max(0, Math.min(innerWidth - 1, clientX - rect.left - 4));
    return Math.max(0, Math.min(count - 1, Math.floor((relX / innerWidth) * count)));
  };

  const setIndicatorPosition = (clientX, idx) => {
    const rect = pill.getBoundingClientRect();
    const innerWidth = rect.width - 8;
    const tabW = innerWidth / count;
    const clampedOffset = Math.max(0, Math.min(innerWidth - tabW, clientX - rect.left - 4 - tabW / 2));
    indicator.style.transition = 'none';
    indicator.style.transform = `translateX(${clampedOffset}px) scale(1.04)`;
    buttons.forEach((btn, i) => btn.classList.toggle('active', i === idx));
  };

  pill.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    moved = false;
    startX = e.clientX;
    pill.classList.add('is-dragging');
    try { pill.setPointerCapture(e.pointerId); } catch {}
  });

  pill.addEventListener('pointermove', e => {
    if (!dragging) return;
    if (!moved && Math.abs(e.clientX - startX) > 6) moved = true;
    if (!moved) return;
    const idx = getIndexFromClientX(e.clientX);
    if (idx !== previewIdx) {
      previewIdx = idx;
      if (navigator.vibrate) navigator.vibrate(8);
    }
    setIndicatorPosition(e.clientX, idx);
  });

  const finishDrag = () => {
    if (!dragging) return;
    dragging = false;
    pill.classList.remove('is-dragging');
    indicator.style.transition = '';
    indicator.style.transform = '';
    if (moved) {
      const targetPage = navItems[previewIdx]?.[0];
      if (targetPage && targetPage !== page) {
        modalStack = [];
        setPage(targetPage);
        render();
      } else {
        const currentIdx = Math.max(0, navItems.findIndex(([id]) => id === navPageForActive));
        buttons.forEach((btn, i) => btn.classList.toggle('active', i === currentIdx));
      }
    }
  };

  pill.addEventListener('pointerup', finishDrag);
  pill.addEventListener('pointercancel', finishDrag);
}

function wire() {
  $$('[data-alarm-day]').forEach(btn => (btn.onclick = () => btn.classList.toggle('active')));
  $$('[data-page]').forEach(b => (b.onclick = () => {
    modalStack = [];
    setPage(b.dataset.page);
    render();
  }));
  $$('[data-action]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    action(b.dataset.action, b.dataset.id, b);
  }));
  $$('[data-view-mode]').forEach(b => (b.onclick = () => {
    const mode = b.dataset.viewMode;
    if (mode === 'cards' || mode === 'list') {
      viewMode = mode;
      localStorage.setItem('dt_view_mode', viewMode);
      render({ preserveScroll: true });
    }
  }));
  $$('[data-open-person]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modalStack = [];
    setPage('person', el.dataset.openPerson);
    render();
  }));
  $$('[data-edit-person]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    modals.openPersonForm(b.dataset.editPerson);
  }));

  $$('[data-delete-person]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    const id = b.dataset.deletePerson;
    const personObj = (data.owners || []).find(x => x.id === id);
    if (!personObj) return;
    if ((data.owners || []).length <= 1) return toast('Нельзя удалить единственного владельца счетов.');
    if (data.accounts.some(a => (a.ownerId || 'default_owner') === id)) {
      return toast('К человеку привязаны счета. Сначала перенесите их на другого владельца.');
    }
    confirmModal({
      title: 'Удалить человека?',
      message: `Владелец «${personObj.name}» будет удалён из списка.`,
      confirmLabel: 'Удалить',
      danger: true,
      onConfirm: async () => {
        data.owners = data.owners.filter(x => x.id !== id);
        scrollByRoute.delete(`person:${id}`);
        if (selectedPersonId === id) selectedPersonId = data.owners[0]?.id || null;
        if (page === 'person') setPage('people', null, { replaceHash: true });
        await persist();
        toast('Человек удалён');
      }
    });
  }));

  $$('[data-account]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openDetailView(el.dataset.account);
  }));
  $$('[data-edit-account]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    modals.openAccountForm(b.dataset.editAccount);
  }));
  $$('[data-delete-account]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    deleteAccountById(b.dataset.deleteAccount, { closeAllModals: false });
  }));

  $$('[data-history-item]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openHistoryDetailView(el.dataset.historyItem);
  }));
  $$('[data-delete-history]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    const histId = b.dataset.deleteHistory;
    const hObj = (data.history || []).find(x => x.id === histId);
    if (!hObj) return;
    confirmModal({
      title: 'Удалить запись из истории?',
      message: `Запись от ${formatDate(hObj.date)}${hObj.comment ? ` («${hObj.comment}»)` : ''} будет удалена из журнала.`,
      confirmLabel: 'Удалить',
      danger: true,
      onConfirm: async () => {
        data.history = (data.history || []).filter(x => x.id !== histId);
        await persist();
        toast('Запись удалена');
      }
    });
  }));

  $$('[data-edit-bank]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    modals.openBankForm(b.dataset.editBank);
  }));
  $$('[data-open-bank]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openBankAccountsModal(el.dataset.openBank);
  }));
  $$('[data-delete-bank]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    const id = b.dataset.deleteBank;
    const bankObj = data.banks.find(x => x.id === id);
    if (!bankObj) return;
    if (data.accounts.some(a => a.bankId === id)) return toast('К банку привязаны счета. Сначала перенесите их.');
    confirmModal({
      title: 'Удалить банк?',
      message: `Банк «${bankObj.name}» будет удалён из списка.`,
      confirmLabel: 'Удалить',
      danger: true,
      onConfirm: async () => {
        data.banks = data.banks.filter(x => x.id !== id);
        await persist();
        toast('Банк удалён');
      }
    });
  }));

  $$('[data-tx]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    modals.openTransactionForm(b.dataset.tx, b.dataset.txtype);
  }));
  $$('[data-calendar-add]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    calendarExport(b.dataset.calendarAdd, b.dataset.caltype);
  }));
  $$('[data-cal-date]').forEach(b => (b.onclick = () => {
    const clicked = b.dataset.calDate;
    calSelectedDate = calSelectedDate === clicked ? null : clicked;
    render({ preserveScroll: true });
  }));
  $$('[data-cal-nav]').forEach(b => (b.onclick = () => {
    const dir = b.dataset.calNav;
    if (dir === 'today') {
      calMonth = today().slice(0, 7);
      calSelectedDate = null;
    } else if (dir === 'all-month') {
      calSelectedDate = null;
    } else {
      const [y, m] = calMonth.split('-').map(Number);
      const d = new Date(y, m - 1 + (dir === 'next' ? 1 : -1), 1);
      calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      calSelectedDate = null;
    }
    render({ preserveScroll: true });
  }));

  const bindSearch = (selector, setter) => {
    const el = $(selector);
    if (!el) return;
    el.oninput = e => {
      setter(e.target.value);
      const pos = e.target.selectionStart;
      render({ preserveScroll: true });
      const next = $(selector);
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    };
  };

  bindSearch('#search', v => { searchTerm = v; });
  bindSearch('#bank-search', v => { bankSearchTerm = v; });
  bindSearch('#people-search', v => { peopleSearchTerm = v; });
  bindSearch('#history-search', v => { historySearchTerm = v; historyLimit = HISTORY_PAGE_SIZE; });
  bindSearch('#cal-search', v => { calSearchTerm = v; });

  enhanceSelects();
  bindMobileNavSlider();

  const bindSelect = (selector, setter) => {
    const el = $(selector);
    if (el) el.onchange = e => { setter(e.target.value); render({ preserveScroll: true }); };
  };

  bindSelect('#owner-filter', v => { filterOwner = v; });
  bindSelect('#type-filter', v => { filterType = v; });
  bindSelect('#sort', v => { sortBy = v; });
  bindSelect('#bank-sort', v => { bankSortBy = v; });
  bindSelect('#people-filter', v => { peopleFilterStatus = v; });
  bindSelect('#people-sort', v => { peopleSortBy = v; });
  bindSelect('#history-type-filter', v => { historyFilterType = v; historyLimit = HISTORY_PAGE_SIZE; });
  bindSelect('#history-sort', v => { historySortBy = v; historyLimit = HISTORY_PAGE_SIZE; });
  bindSelect('#cal-type-filter', v => { calFilterType = v; });
  bindSelect('#cal-bank-filter', v => { calFilterBank = v; });
  bindSelect('#cal-sort', v => { calSortBy = v; });

  const back = $('#modal-backdrop');
  if (back) {
    back.onclick = e => { if (e.target === back) closeModal(); };
    bindModalGestures(closeModal);
  }
}

async function exportAll() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timePart = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const rawName = String(data?.settings?.profile?.name || '').trim();
  const profileSlug = (rawName || 'profile')
    .toLowerCase().replace(/ё/g, 'е').replace(/[^a-z0-9а-я]+/gi, '-')
    .replace(/^-+|-+$/g, '').slice(0, 40) || 'profile';

  const fileName = `capital-${profileSlug}-${datePart}_${timePart}.json`;
  const backupObj = makeBackup(data);
  const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: 'application/json;charset=utf-8' });
  const saved = await saveBlobWithPicker(blob, fileName, {
    description: 'JSON-бэкап',
    accept: { 'application/json': ['.json'] },
    fallback: () => downloadJSON(backupObj, fileName)
  });
  if (!saved) return toast('Сохранение копии отменено');

  const isoNow = now.toISOString();
  data.settings.lastBackupAt = isoNow;
  data.settings.backupLog ??= [];
  data.settings.backupLog.unshift({
    date: isoNow,
    device: navigator.userAgent.slice(0, 80),
    recordCount: (data.owners || []).length + data.banks.length + data.accounts.length + data.transactions.length + data.history.length
  });
  await save();
  await vaultWritePromise;
  render({ preserveScroll: true });
  toast(`Резервная копия создана (${formatBackupDateTime(isoNow)})`);
}

function getAccountPrincipalCents(acc, allTx = []) {
  if (!acc) return 0;
  try {
    const calc = calculateAccount(acc, allTx);
    if (typeof calc?.principalBalance === 'number') return calc.principalBalance;
  } catch {}
  return Number(acc.initialAmount ?? acc.balance ?? 0) || 0;
}

function sumActiveByCurrency(accounts = [], transactions = []) {
  const totals = {};
  for (const a of accounts || []) {
    if (a?.status && a.status !== 'active') continue;
    const cur = a.currency || 'RUB';
    totals[cur] = (totals[cur] || 0) + getAccountPrincipalCents(a, transactions);
  }
  return totals;
}

function formatTotalsMap(totals = {}) {
  const entries = Object.entries(totals).filter(([, v]) => Number(v) !== 0);
  if (!entries.length) return '0 ₽';
  return entries.map(([cur, cents]) => formatMoney(cents, cur)).join(' · ');
}

function computeBackupDiff(currentData, incomingData, mode = 'replace') {
  const cur = normalizeStateData(currentData || blankData());
  const inc = normalizeStateData(incomingData || blankData());
  const isReplace = mode === 'replace';

  const effectiveIncoming = isReplace
    ? normalizeStateData({ ...blankData(), ...inc })
    : normalizeStateData(mergeData(cur, inc));

  const curTotals = sumActiveByCurrency(cur.accounts, cur.transactions);
  const nextTotals = sumActiveByCurrency(effectiveIncoming.accounts, effectiveIncoming.transactions);

  const allCurrencies = new Set([...Object.keys(curTotals), ...Object.keys(nextTotals)]);
  const deltaTotals = {};
  for (const c of allCurrencies) {
    const diffCents = (nextTotals[c] || 0) - (curTotals[c] || 0);
    if (diffCents !== 0) deltaTotals[c] = diffCents;
  }

  const diffEntities = (curList, incList, labelFn, extraFn = null) => {
    const curMap = new Map((curList || []).map(x => [x.id, x]));
    const incMap = new Map((incList || []).map(x => [x.id, x]));

    const added = [];
    const removed = [];
    const changed = [];

    for (const [id, incItem] of incMap.entries()) {
      if (!curMap.has(id)) {
        added.push({ label: labelFn(incItem), extra: extraFn ? extraFn(incItem, null) : '' });
      } else {
        const curItem = curMap.get(id);
        if (JSON.stringify(curItem) !== JSON.stringify(incItem)) {
          changed.push({ label: labelFn(incItem), extra: extraFn ? extraFn(incItem, curItem) : '' });
        }
      }
    }

    for (const [id, curItem] of curMap.entries()) {
      if (!incMap.has(id)) {
        removed.push({ label: labelFn(curItem), extra: extraFn ? extraFn(null, curItem) : '' });
      }
    }

    return { added, removed, changed };
  };

  const owners = diffEntities(cur.owners, inc.owners, x => x.name || x.id);
  const banks = diffEntities(cur.banks, inc.banks, x => x.name || x.id);
  const accounts = diffEntities(
    cur.accounts,
    inc.accounts,
    x => x.name || x.id,
    (incAcc, curAcc) => {
      const curCur = curAcc?.currency || incAcc?.currency || 'RUB';
      const incCur = incAcc?.currency || curAcc?.currency || 'RUB';
      const incSum = incAcc ? getAccountPrincipalCents(incAcc, inc.transactions) : 0;
      const curSum = curAcc ? getAccountPrincipalCents(curAcc, cur.transactions) : 0;
      if (incAcc && !curAcc) return formatMoney(incSum, incCur);
      if (!incAcc && curAcc) return formatMoney(curSum, curCur);
      if (incSum !== curSum && incCur === curCur) {
        const diff = incSum - curSum;
        const sign = diff > 0 ? '+' : '−';
        return `${formatMoney(curSum, curCur)} → ${formatMoney(incSum, incCur)} (${sign}${formatMoney(Math.abs(diff), incCur)})`;
      }
      return '';
    }
  );

  const curTxIds = new Set((cur.transactions || []).map(x => x.id));
  const incTxIds = new Set((inc.transactions || []).map(x => x.id));
  const txAdded = [...incTxIds].filter(id => !curTxIds.has(id)).length;
  const txRemoved = [...curTxIds].filter(id => !incTxIds.has(id)).length;

  const curHistIds = new Set((cur.history || []).map(x => x.id));
  const incHistIds = new Set((inc.history || []).map(x => x.id));
  const histAdded = [...incHistIds].filter(id => !curHistIds.has(id)).length;
  const histRemoved = [...curHistIds].filter(id => !incHistIds.has(id)).length;

  const curProfile = cur.settings?.profile || {};
  const incProfile = inc.settings?.profile || {};
  const profileChanged =
    (curProfile.name || '') !== (incProfile.name || '') ||
    (curProfile.color || '') !== (incProfile.color || '');

  return {
    isReplace,
    curTotals,
    nextTotals,
    deltaTotals,
    profileChanged,
    curProfileName: curProfile.name || 'Профиль',
    incProfileName: incProfile.name || 'Профиль',
    owners,
    banks,
    accounts,
    txAdded,
    txRemoved,
    histAdded,
    histRemoved
  };
}

function renderBackupDiffHTML(diff) {
  const fmtItems = items => items
    .slice(0, 4)
    .map(it => it.extra ? `${it.label} (${it.extra})` : it.label)
    .join(', ');

  const deltaParts = Object.entries(diff.deltaTotals).map(([cur, cents]) => {
    const sign = cents > 0 ? '+' : '−';
    return `${sign}${formatMoney(Math.abs(cents), cur)}`;
  });

  const totalBlock = `
    <div style="padding:8px 10px;border-radius:10px;background:var(--surface);border:1px solid var(--border);margin-bottom:8px">
      <div class="small"><span class="muted">Общая сумма:</span> <b>${esc(formatTotalsMap(diff.curTotals))}</b> → <b>${esc(formatTotalsMap(diff.nextTotals))}</b></div>
      <div class="small ${deltaParts.some(s => s.startsWith('−')) && !deltaParts.some(s => s.startsWith('+')) ? 'negative' : deltaParts.length ? 'positive' : 'muted'}" style="margin-top:2px">
        Итого изменение: ${deltaParts.length ? esc(deltaParts.join(' · ')) : 'без изменений'}
      </div>
    </div>
  `;

  const section = (title, d, showRemoved) => {
    const parts = [];
    if (d.added.length) {
      parts.push(`<div class="positive">Добавилось (${d.added.length}): ${esc(fmtItems(d.added))}${d.added.length > 4 ? '…' : ''}</div>`);
    }
    if (showRemoved && d.removed.length) {
      parts.push(`<div class="negative">Убралось (${d.removed.length}): ${esc(fmtItems(d.removed))}${d.removed.length > 4 ? '…' : ''}</div>`);
    }
    if (d.changed.length) {
      parts.push(`<div>Изменилось (${d.changed.length}): ${esc(fmtItems(d.changed))}${d.changed.length > 4 ? '…' : ''}</div>`);
    }
    if (!parts.length) return '';
    return `<div style="margin-top:6px"><b class="small">${title}</b><div class="small" style="display:grid;gap:2px;margin-top:2px">${parts.join('')}</div></div>`;
  };

  const blocks = [
    diff.profileChanged
      ? `<div class="small"><b>Профиль:</b> ${esc(diff.curProfileName)} → <b>${esc(diff.incProfileName)}</b></div>`
      : '',
    section('Люди', diff.owners, diff.isReplace),
    section('Банки', diff.banks, diff.isReplace),
    section('Счета и вклады', diff.accounts, diff.isReplace)
  ].filter(Boolean);

  const metaLine = [];
  if (diff.txAdded) metaLine.push(`+${diff.txAdded} операций`);
  if (diff.isReplace && diff.txRemoved) metaLine.push(`−${diff.txRemoved} операций`);
  if (diff.histAdded) metaLine.push(`+${diff.histAdded} записей истории`);
  if (diff.isReplace && diff.histRemoved) metaLine.push(`−${diff.histRemoved} записей истории`);

  if (metaLine.length) {
    blocks.push(`<div class="muted small" style="margin-top:6px">${esc(metaLine.join(' · '))}</div>`);
  }

  return `
    <div style="padding:12px 14px;border-radius:14px;background:var(--surface2);border:1px solid var(--border);margin-top:8px;text-align:left">
      <div style="font-weight:600;font-size:13px;margin-bottom:6px">Изменения в копии</div>
      ${totalBlock}
      ${blocks.length ? blocks.join('') : `<div class="muted small">Существенных отличий от текущих данных не найдено.</div>`}
    </div>
  `;
}

function importFile(mode) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    try {
      const file = input.files[0];
      if (!file) return;
      const parsed = validateBackup(JSON.parse(await file.text()));
      const isReplace = mode === 'replace';
      const meta = extractBackupMeta(parsed, file.name);
      const baseData = data || blankData();
      const diff = computeBackupDiff(baseData, parsed.data, mode);

      confirmModal({
        title: isReplace ? 'Заменить данные из JSON?' : 'Объединить данные из JSON?',
        message: isReplace
          ? 'Локальная копия в localStorage будет заменена данными из JSON-файла.'
          : 'Записи из JSON-файла будут объединены с локальной копией.',
        details: renderBackupMetaCardHTML(meta) + renderBackupDiffHTML(diff),
        confirmLabel: isReplace ? 'Заменить' : 'Объединить',
        danger: isReplace,
        onConfirm: async () => {
          data = normalizeStateData(isReplace ? { ...blankData(), ...parsed.data } : mergeData(baseData, parsed.data));
          invalidateCalcCache();
          await persist();
          const summary = [
            diff.accounts.added.length ? `+${diff.accounts.added.length} счетов` : '',
            diff.accounts.changed.length ? `~${diff.accounts.changed.length} счетов` : '',
            diff.txAdded ? `+${diff.txAdded} опер.` : ''
          ].filter(Boolean).join(', ');
          toast(summary ? `Импорт завершён (${summary})` : 'JSON-импорт завершён');
        }
      });
    } catch (e) {
      toast(e.message || 'Не удалось импортировать JSON-файл');
    }
  };
  input.click();
}

async function calendarExport(accountId, type, updateId = null, cancel = false) {
  const a = data.accounts.find(x => x.id === accountId);
  const old = updateId ? data.calendarEvents.find(x => x.id === updateId) : null;
  if (!a && !old) return;
  const date = cancel ? old?.date : (type === 'end_date' ? a?.endDate : a?.nextInterestDate) || old?.date;
  if (!date) return toast('Для этого события не указана дата');
  const uidValue = old?.uid || `${accountId}-${type}-${uid()}`;
  const seq = old ? (old.sequence || 0) + 1 : 0;
  const details = data.settings.calendar?.includeDetails;
  const alarmDays = data.settings.calendar?.alarmDays || [14, 7, 1];
  const alarmTime = normalizeAlarmTime(data.settings.calendar?.alarmTime);
  const title = old?.title || (type === 'end_date' ? 'Окончание срока вклада' : 'Выплата процентов');
  const content = makeICS({
    uid: uidValue,
    title: details ? `${title}: ${a?.name || ''} (${bankName(a?.bankId)})` : title,
    date,
    description: details ? `Владелец: ${ownerName(a?.ownerId)} · Сумма: ${formatMoney(accountCalc(a).principalBalance, a.currency)}; ставка: ${a.rate}% · Напоминание: ${alarmTime} МСК` : '',
    alarmDays, alarmTime, sequence: seq, cancelled: cancel
  });
  const fileName = `${type}-${date}.ics`;
  const saved = await saveBlobWithPicker(
    new Blob([content], { type: 'text/calendar;charset=utf-8' }),
    fileName,
    {
      description: 'Файл календаря (ICS)',
      accept: { 'text/calendar': ['.ics'] },
      fallback: () => downloadICS(content, fileName)
    }
  );
  if (!saved) return;
  if (old) {
    Object.assign(old, { sequence: seq, status: cancel ? 'deleted' : 'active', date, icsContent: content, exportedAt: new Date().toISOString() });
  } else {
    data.calendarEvents.push({ id: uid(), accountId, type, title, date, alarmDays, alarmTime, uid: uidValue, icsContent: content, sequence: seq, status: 'active', exportedAt: new Date().toISOString() });
  }
  await persist();
  toast(cancel ? 'Файл отмены создан' : `Файл .ics создан (напоминания в ${alarmTime} МСК)`);
}

async function exportICSAll() {
  const items = collectAllCalendarEvents();
  if (!items.length) return toast('Нет событий с указанными датами');
  const alarmDays = data.settings.calendar?.alarmDays || [14, 7, 1];
  const alarmTime = normalizeAlarmTime(data.settings.calendar?.alarmTime);
  let combined = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Capital Tracker//RU\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n';
  for (const x of items) {
    const content = makeICS({
      uid: x.uid, title: x.title, date: x.date,
      description: `${x.typeLabel} · ${x.ownerName} · Сумма: ${x.amountText} · Ставка: ${x.rate}% · Напоминание: ${alarmTime} МСК`,
      alarmDays, alarmTime
    });
    combined += content.split('\r\n').slice(5, -2).join('\r\n') + '\r\n';
  }
  combined += 'END:VCALENDAR\r\n';
  const fileName = `capital-calendar-${today()}.ics`;
  const saved = await saveBlobWithPicker(
    new Blob([combined], { type: 'text/calendar;charset=utf-8' }),
    fileName,
    {
      description: 'Файл календаря (ICS)',
      accept: { 'text/calendar': ['.ics'] },
      fallback: () => downloadICS(combined, fileName)
    }
  );
  if (!saved) return;
  toast(`Экспортировано событий: ${items.length} (время ${alarmTime} МСК)`);
}

async function exportCSV() {
  const rows = [['Название', 'Владелец', 'Банк', 'Тип', 'Сумма вклада', 'Валюта', 'Ставка', 'Дата открытия', 'Дата окончания', 'Прибыль к сроку', 'Статус']];
  for (const a of data.accounts) {
    const c = accountCalc(a);
    rows.push([a.name, ownerName(a.ownerId), bankName(a.bankId), a.type, (c.principalBalance / 100).toFixed(2), a.currency, a.rate, a.startDate, a.endDate || '', (c.netProfit / 100).toFixed(2), a.status]);
  }
  const csv = '\ufeff' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const fileName = `capital-${today()}.csv`;
  await saveBlobWithPicker(blob, fileName, {
    description: 'CSV-таблица',
    accept: { 'text/csv': ['.csv'] }
  });
}

async function action(act, id, el = null) {
  switch (act) {
    case 'file-open': await openLinkedFileDB({ fromWelcome: false }); break;
    case 'file-link': await createLinkedFileDB(); break;
    case 'file-sync': await syncLinkedFileNow(); break;
    case 'file-unlink': await unlinkLinkedFileDB(); break;
    case 'open-profile': openProfileModal(); break;
    case 'add-person': modals.openPersonForm(); break;
    case 'add-account': modals.openAccountForm(null, '', el?.dataset?.presetOwner || ''); break;
    case 'add-bank': modals.openBankForm(); break;
    case 'close-modal': closeModal(); break;
    case 'export': exportAll(); break;
    case 'export-pdf': safeExportPDFReport(data); break;
    case 'import-replace': importFile('replace'); break;
    case 'import-merge': importFile('merge'); break;
    case 'export-csv': exportCSV(); break;
    case 'export-ics-all': exportICSAll(); break;
    case 'history-load-more':
      historyLimit += HISTORY_PAGE_SIZE;
      render({ preserveScroll: true });
      break;
    case 'history-show-all':
      historyLimit = Math.max(HISTORY_PAGE_SIZE, (data?.history || []).length);
      render({ preserveScroll: true });
      break;
    case 'toggle-hide':
      hideBalances = !hideBalances;
      localStorage.setItem('dt_hide_balances', hideBalances ? '1' : '0');
      render({ preserveScroll: true });
      break;
    case 'quick-deposit': {
      const active = activeAccounts();
      if (!active.length) return toast('Сначала добавьте счёт или вклад');
      if (active.length === 1) return modals.openTransactionForm(active[0].id, 'deposit');
      openModal(
        'Выберите счёт для пополнения',
        `<div class="form-grid"><label class="wide">Счёт или вклад<select name="accId">${active.map(a => `<option value="${a.id}">${esc(a.name)} · ${esc(ownerName(a.ownerId))} (${esc(bankName(a.bankId))}) — ${formatMoney(accountCalc(a).principalBalance, a.currency)}</option>`).join('')}</select></label></div>`,
        'Далее'
      );
      $('#modal-form').onsubmit = e => {
        e.preventDefault();
        const accId = new FormData(e.target).get('accId');
        modalStack.pop();
        modals.openTransactionForm(accId, 'deposit');
      };
      break;
    }
    case 'save-settings': {
      const theme = $('#theme-select').value;
      data.settings.theme = theme;
      data.settings.currency = $('#currency-select').value;
      data.settings.taxLimit = Math.max(0, Math.round(Number($('#tax-limit').value) * 100));
      data.settings.security.autoLock = Math.max(0, Number($('#lock-timeout').value) || 0);
      data.settings.calendar.includeDetails = $('#ics-details').checked;
      data.settings.calendar.alarmTime = normalizeAlarmTime($('#alarm-time')?.value);
      data.settings.calendar.alarmDays = $$('#alarm-chips .alarm-chip.active')
        .map(btn => Number(btn.dataset.alarmDay))
        .filter(x => Number.isInteger(x) && x >= 0)
        .sort((a, b) => b - a);
      applyTheme(theme);
      await persist();
      toast('Настройки сохранены');
      break;
    }
    case 'archive': {
      const a = data.accounts.find(x => x.id === id);
      if (!a) break;
      a.status = 'archived';
      a.updatedAt = new Date().toISOString();
      invalidateCalcCache();
      log(id, 'edit', accountCalc(a).principalBalance, accountCalc(a).principalBalance, 'Счёт архивирован');
      closeModal();
      await persist();
      toast('Счёт архивирован');
      break;
    }
    case 'restore': {
      const a = data.accounts.find(x => x.id === id);
      if (!a) break;
      a.status = 'active';
      a.updatedAt = new Date().toISOString();
      invalidateCalcCache();
      closeModal();
      await persist();
      toast('Счёт восстановлен');
      break;
    }
    case 'close-account': {
      const a = data.accounts.find(x => x.id === id);
      if (!a) break;
      confirmModal({
        title: 'Закрыть счёт?',
        message: `Счёт «${a.name}» будет переведён в статус закрытых. Все операции и история по нему сохранятся.`,
        confirmLabel: 'Закрыть счёт',
        danger: true,
        onConfirm: async () => {
          a.status = 'closed';
          a.closedAt = today();
          a.updatedAt = new Date().toISOString();
          invalidateCalcCache();
          log(id, 'close', accountCalc(a).principalBalance, accountCalc(a).principalBalance, 'Счёт закрыт');
          closeModal();
          await persist();
          toast('Счёт закрыт');
        }
      });
      break;
    }
    case 'delete-account':
      deleteAccountById(id, { closeAllModals: true });
      break;
    case 'lock':
      saveCurrentScroll(true);
      isSessionUnlocked = false;
      setSessionPin('');
      await save();
      lockScreen(false);
      break;
    case 'change-password': changePassword(); break;
    case 'toggle-biometric': toggleBiometric(); break;
    case 'reset':
      confirmModal({
        title: 'Сбросить все данные?',
        message: 'Все люди, банки, счета, история операций и настройки будут очищены из localStorage.',
        details: 'Сначала сохраните JSON-копию, если данные понадобятся.',
        confirmLabel: 'Удалить всё',
        danger: true,
        onConfirm: async () => {
          const fresh = normalizeStateData(blankData());
          fresh.onboarded = true;
          data = fresh;
          invalidateCalcCache();
          if (password) await writeVaultQueued(structuredClone(data), password);
          render({ preserveScroll: true });
          toast('Данные очищены');
        }
      });
      break;
  }
}

function detachLockKeys() {
  if (lockKeyHandler) {
    document.removeEventListener('keydown', lockKeyHandler);
    lockKeyHandler = null;
  }
}

async function setup() {
  detachLockKeys();
  await fileDB.restoreSavedHandle();

  if (!hasVault()) {
    renderLocalWelcomeScreen();
    return;
  }

  if (!isIdleExpired()) {
    const savedPin = getSessionPin();
    if (savedPin) {
      try {
        const decrypted = await decryptData(readVault(), savedPin);
        data = normalizeStateData(decrypted);
        password = savedPin;
        isSessionUnlocked = true;
        invalidateCalcCache();
        touchActivity();
        render();
        scheduleLock();
        return;
      } catch {
        setSessionPin('');
      }
    }
  }

  lockScreen(true);
}

function lockScreen(autoBio = false) {
  hidePreloader();
  detachLockKeys();
  if (!hasVault()) {
    renderLocalWelcomeScreen();
    return;
  }

  isSessionUnlocked = false;
  const savedData = data ? structuredClone(data) : null;
  password = '';
  data = null;
  invalidateCalcCache();

  const bioReady = hasBiometrics() && hasVault();
  const savedLen = Number(localStorage.getItem('dt_pin_len')) || 4;
  let entered = '';
  let busy = false;

  $('#app').innerHTML = `
    <div class="lock-screen" style="display:flex;align-items:center;justify-content:center;min-height:100dvh;width:100%;padding:24px;box-sizing:border-box;">
      <div class="lock-card" style="width:min(420px,100%);margin:0 auto;display:flex;flex-direction:column;align-items:center;text-align:center;">
        <div class="brandmark">${appLogoSVG}</div>
        <h1>Капитал</h1>
        <p class="small">Введите PIN-код${bioReady ? ' или используйте Face ID' : ''} для доступа к локальной копии</p>
        <div class="pin-dots" id="pin-dots"></div>
        ${renderKeypadHTML({ showBio: bioReady })}
        <div class="pin-submit-row" id="pin-submit-row" style="display:none">
          <button type="button" class="primary" id="pin-unlock-submit">Войти</button>
        </div>
        <div class="pin-submit-row" style="margin-top:12px;width:100%">
          <button type="button" id="lock-backup-btn" style="width:100%;justify-content:center">Загрузить из JSON-бэкапа</button>
        </div>
      </div>
    </div>
  `;

  $('#lock-backup-btn').onclick = () => enterFromBackupJSON('replace');

  const dotsEl = $('#pin-dots');
  const submitRow = $('#pin-submit-row');

  const updateUI = () => {
    const dotsCount = Math.max(savedLen, entered.length);
    if (dotsEl.children.length !== dotsCount) {
      dotsEl.innerHTML = Array.from({ length: dotsCount }, () => `<span class="pin-dot"></span>`).join('');
    }
    [...dotsEl.children].forEach((dot, i) => dot.classList.toggle('filled', i < entered.length));
    submitRow.style.display = (entered.length >= 4 && entered.length !== savedLen) ? 'flex' : 'none';
  };

  const finishUnlock = async (unlockedData, unlockedPin) => {
    detachLockKeys();
    await fileDB.restoreSavedHandle();
    data = normalizeStateData(savedData || unlockedData);
    invalidateCalcCache();
    password = unlockedPin;
    isSessionUnlocked = true;
    touchActivity();
    setSessionPin(unlockedPin);
    render();
    scheduleLock();
    if (!data.onboarded) onboarding();
  };

  const tryUnlock = async pinToTry => {
    if (busy || pinToTry.length < 4) return;
    busy = true;
    try {
      const decrypted = await decryptData(readVault(), pinToTry);
      localStorage.setItem('dt_pin_len', String(pinToTry.length));
      await finishUnlock(decrypted, pinToTry);
    } catch {
      busy = false;
      setSessionPin('');
      dotsEl.classList.add('error');
      toast('Неверный PIN-код');
      setTimeout(() => { dotsEl.classList.remove('error'); entered = ''; updateUI(); }, 380);
    }
  };

  const doBioUnlock = async () => {
    if (isAuthenticating) return;
    isAuthenticating = true;
    try {
      const res = await unlockWithBiometrics();
      await finishUnlock(res.data, res.password);
    } catch (err) {
      if (err.name !== 'NotAllowedError') toast(err.message || 'Не удалось войти по Face ID');
    } finally {
      isAuthenticating = false;
    }
  };

  const pushDigit = d => {
    if (busy || entered.length >= 12) return;
    entered += d;
    updateUI();
    if (entered.length === savedLen) setTimeout(() => tryUnlock(entered), 120);
  };

  const delDigit = () => {
    if (busy || !entered.length) return;
    entered = entered.slice(0, -1);
    updateUI();
  };

  $$('[data-pin-digit]').forEach(btn => (btn.onclick = () => pushDigit(btn.dataset.pinDigit)));
  if ($('[data-pin-del]')) $('[data-pin-del]').onclick = delDigit;
  if ($('[data-pin-bio]')) $('[data-pin-bio]').onclick = doBioUnlock;
  if ($('#pin-unlock-submit')) $('#pin-unlock-submit').onclick = () => tryUnlock(entered);

  lockKeyHandler = e => {
    if (/^\d$/.test(e.key)) { e.preventDefault(); pushDigit(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); delDigit(); }
    else if (e.key === 'Enter' && entered.length >= 4) { e.preventDefault(); tryUnlock(entered); }
  };
  document.addEventListener('keydown', lockKeyHandler);

  updateUI();
  if (bioReady && autoBio) setTimeout(doBioUnlock, 150);
}

function onboarding() {
  if (data.onboarded) return;
  openModal(
    'Начнём с банка',
    `<p class="muted">Шаг 1 из 2. Добавьте банк, чтобы привязать к нему первый вклад. Можно пропустить.</p><div class="form-grid"><label class="wide">Название банка<input name="bank" placeholder="Например, Сбербанк"></label></div>`,
    'Продолжить'
  );
  $('#modal-form').onsubmit = async e => {
    e.preventDefault();
    const name = new FormData(e.target).get('bank').trim();
    if (name) data.banks.push({ id: uid(), name, color: '#2563eb', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    data.onboarded = true;
    await save();
    modalStack = [];
    modals.openAccountForm();
  };
}

function scheduleLock() {
  clearTimeout(lockTimer);
  const mins = Number(data?.settings?.security?.autoLock ?? 15);
  if (mins <= 0) return;
  lockTimer = setTimeout(() => {
    if (data && hasVault()) {
      saveCurrentScroll(true);
      isSessionUnlocked = false;
      setSessionPin('');
      save();
      lockScreen(true);
    }
  }, mins * 60000);
}

function applyTheme(theme) {
  localStorage.setItem('dt_theme', theme);
  const actual = theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
  document.documentElement.dataset.theme = actual;
}

function changePassword() {
  const hasCurrentPin = Boolean(password);
  openModal(
    hasCurrentPin ? 'Сменить PIN-код' : 'Задайте PIN-код',
    `
      ${hasCurrentPin ? `<label>Текущий PIN-код<input id="old-pin" name="old" type="password" inputmode="numeric" autocomplete="current-password" class="pin-input" required></label>` : ''}
      <label>Новый PIN-код (минимум 4 цифры)<input id="new-pin" name="next" type="password" inputmode="numeric" autocomplete="new-password" minlength="4" maxlength="12" class="pin-input" required></label>
      <label>Повторите новый PIN-код<input id="confirm-pin" name="confirm" type="password" inputmode="numeric" autocomplete="new-password" minlength="4" maxlength="12" class="pin-input" required></label>
    `
  );
  ['old-pin', 'new-pin', 'confirm-pin'].forEach(id => {
    const el = $('#' + id);
    if (el) el.addEventListener('input', () => { el.value = normalizePin(el.value); });
  });
  $('#modal-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const oldP = normalizePin(f.get('old'));
    const nextP = normalizePin(f.get('next'));
    const confP = normalizePin(f.get('confirm'));
    if (password && oldP !== password) return toast('Текущий PIN-код указан неверно');
    if (nextP.length < 4) return toast('Новый PIN-код должен содержать минимум 4 цифры');
    if (nextP !== confP) return toast('Новые PIN-коды не совпадают');
    password = nextP;
    isSessionUnlocked = true;
    touchActivity();
    setSessionPin(nextP);
    localStorage.setItem('dt_pin_len', String(nextP.length));
    await writeVaultQueued(structuredClone(data), password);
    if (hasBiometrics()) {
      isAuthenticating = true;
      try { await enableBiometrics(password); } catch {
        disableBiometrics();
        toast('PIN-код изменён, но Face ID отключён — включите его заново в настройках');
      } finally { isAuthenticating = false; }
    }
    closeModal();
    scheduleLock();
    toast(hasCurrentPin ? 'PIN-код изменён' : 'PIN-код установлен');
  };
}

async function toggleBiometric() {
  if (!password) return toast('Сначала задайте локальный PIN-код для разблокировки');
  if (hasBiometrics()) {
    disableBiometrics();
    render({ preserveScroll: true });
    toast('Вход по Face ID отключён');
    return;
  }
  isAuthenticating = true;
  try {
    await enableBiometrics(password);
    render({ preserveScroll: true });
    toast('Face ID успешно подключён');
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? 'Настройка Face ID отменена' : (e.message || 'Не удалось настроить Face ID'));
  } finally { isAuthenticating = false; }
}

function installSwipeRefresh() {
  if (swipeInstalled) return;
  swipeInstalled = true;

  const THRESHOLD = 80, MAX_PULL = 115;
  const badge = document.createElement('div');
  badge.id = 'swipe-refresh-badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.style.cssText = [
    'position:fixed', 'left:50%', 'z-index:55', 'display:inline-flex', 'align-items:center',
    'gap:8px', 'padding:8px 14px', 'border-radius:999px', 'background:var(--surface)',
    'color:var(--text)', 'border:1px solid var(--border)', 'box-shadow:0 8px 24px rgba(0,0,0,0.16)',
    'font-size:13px', 'font-weight:600', 'pointer-events:none', 'opacity:0',
    'transform:translate(-50%, 0) scale(0.9)', 'transition:opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)'
  ].join(';');
  badge.innerHTML = `
    <svg id="sr-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="transition:transform 0.2s ease;flex:none">
      <path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/>
    </svg>
    <span id="sr-text">Обновить</span>
  `;
  document.body.appendChild(badge);

  const iconEl = badge.querySelector('#sr-icon');
  const textEl = badge.querySelector('#sr-text');
  let mode = null, startY = 0, startX = 0, pull = 0, readyVibrated = false, reloading = false;

  const isAtTop = () => (window.scrollY || document.documentElement.scrollTop || 0) <= 2;
  const isAtBottom = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const viewport = window.innerHeight || document.documentElement.clientHeight;
    const fullHeight = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    return scrollTop + viewport >= fullHeight - 4;
  };

  const resetBadge = () => {
    badge.style.opacity = '0';
    badge.style.transform = 'translate(-50%, 0) scale(0.9)';
    pull = 0; mode = null; readyVibrated = false;
  };

  document.addEventListener('touchstart', e => {
    if (reloading || !data || modalStack.length > 0 || e.touches.length !== 1) return;
    if (e.target.closest('.modal-backdrop, .tg-select-menu, .rate-wheel, .mobile-nav-pill, input, textarea, select')) return;
    const t = e.touches[0];
    startY = t.clientY; startX = t.clientX; pull = 0; readyVibrated = false;
    mode = isAtBottom() && !isAtTop() ? 'bottom' : (isAtTop() && isAtBottom() ? 'both' : (isAtTop() ? 'top' : null));
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!mode || reloading || !data || modalStack.length > 0) return;
    const t = e.touches[0];
    const dy = t.clientY - startY;
    const dx = t.clientX - startX;
    if (Math.abs(dx) > Math.abs(dy) && pull === 0) { mode = null; return; }
    if (mode === 'both') {
      if (dy > 10) mode = 'top';
      else if (dy < -10) mode = 'bottom';
      else return;
    }
    if (mode === 'top') {
      if (dy <= 0 || !isAtTop()) { if (pull > 0) resetBadge(); return; }
      pull = Math.min(MAX_PULL, dy * 0.55);
      const ready = pull >= THRESHOLD;
      if (ready && !readyVibrated) { readyVibrated = true; navigator.vibrate?.(12); }
      else if (!ready) readyVibrated = false;
      badge.style.top = `calc(14px + env(safe-area-inset-top) + ${Math.round(pull * 0.45)}px)`;
      badge.style.bottom = 'auto';
      badge.style.opacity = String(Math.min(1, pull / 32));
      badge.style.transform = `translate(-50%, 0) scale(${ready ? 1 : 0.94})`;
      iconEl.style.transform = `rotate(${Math.round((pull / THRESHOLD) * 220)}deg)`;
      textEl.textContent = ready ? 'Отпустите для обновления' : 'Потяните для обновления';
    } else if (mode === 'bottom') {
      if (dy >= 0 || !isAtBottom()) { if (pull > 0) resetBadge(); return; }
      pull = Math.min(MAX_PULL, -dy * 0.55);
      const ready = pull >= THRESHOLD;
      if (ready && !readyVibrated) { readyVibrated = true; navigator.vibrate?.(12); }
      else if (!ready) readyVibrated = false;
      badge.style.top = 'auto';
      badge.style.bottom = `calc(76px + env(safe-area-inset-bottom) + ${Math.round(pull * 0.45)}px)`;
      badge.style.opacity = String(Math.min(1, pull / 32));
      badge.style.transform = `translate(-50%, 0) scale(${ready ? 1 : 0.94})`;
      iconEl.style.transform = `rotate(${Math.round((pull / THRESHOLD) * 220)}deg)`;
      textEl.textContent = ready ? 'Отпустите для обновления' : 'Свайп вверх для обновления';
    }
  }, { passive: true });

  const handleTouchEnd = async () => {
    if (!mode || reloading) return;
    if (pull >= THRESHOLD) {
      reloading = true;
      textEl.textContent = 'Обновление...';
      iconEl.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 650, iterations: Infinity });
      navigator.vibrate?.(15);
      saveCurrentScroll(true);
      await save();
      await vaultWritePromise;
      location.reload();
    } else {
      resetBadge();
    }
  };

  document.addEventListener('touchend', handleTouchEnd, { passive: true });
  document.addEventListener('touchcancel', resetBadge, { passive: true });
}

function installGlobal() {
  if (globalInstalled) return;
  globalInstalled = true;

  window.addEventListener('hashchange', () => {
    if (suppressHashChange) return;
    const next = parseHashRoute();
    if (!next) return;
    if (data && isSessionUnlocked) {
      modalStack = [];
      setPage(next.page, next.personId ?? (next.page === 'person' ? selectedPersonId : null), { updateHash: false });
      render();
    } else {
      page = next.page;
      selectedPersonId = next.personId;
      persistActiveRoute(page, selectedPersonId);
    }
  });

  document.addEventListener('scroll', e => {
    if (!data || !isSessionUnlocked) return;
    if (!e.target?.closest?.('.tg-select-menu')) closeAllDropdowns();
    if (!e.target?.closest?.('.modal')) scheduleSaveCurrentScroll();
  }, true);

  const onUserActivity = () => {
    if (!data || !isSessionUnlocked) return;
    touchActivity();
    scheduleLock();
  };

  document.addEventListener('pointerdown', onUserActivity, { passive: true });
  document.addEventListener('keydown', onUserActivity);

  document.addEventListener('click', e => {
    if (!e.target.closest('.tg-select')) closeAllDropdowns();
  });
  document.addEventListener('keydown', e => {
    if (!data || !isSessionUnlocked) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const map = {
        banks: '#bank-search',
        people: '#people-search',
        history: '#history-search',
        calendar: '#cal-search'
      };
      if (map[page]) {
        $(map[page])?.focus();
      } else {
        setPage('accounts');
        render();
        $('#search')?.focus();
      }
    } else if (e.key === 'Escape' && $('.tg-select.open')) {
      closeAllDropdowns();
    } else if (e.key === 'Escape' && modalStack.length) {
      closeModal();
    } else if (!e.ctrlKey && !e.metaKey && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA' && e.key.toLowerCase() === 'n') {
      modals.openAccountForm();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!data || isAuthenticating) return;
    if (document.hidden) {
      saveCurrentScroll(true);
      save();
      touchActivity();
    } else if (isSessionUnlocked) {
      if (isIdleExpired()) {
        isSessionUnlocked = false;
        setSessionPin('');
        lockScreen(true);
      } else {
        touchActivity();
        scheduleLock();
      }
    }
  });
  window.addEventListener('pagehide', () => {
    if (data) {
      saveCurrentScroll(true);
      touchActivity();
    }
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (data?.settings.theme === 'auto') applyTheme('auto');
  });
}

applyTheme(localStorage.getItem('dt_theme') || 'auto');
installGlobal();
installSwipeRefresh();
setup();
