import {
  registerPushServiceWorker,
  subscribeWebPush,
  syncReminderQueue
} from './core/push.js';

const VAPID_PUBLIC_KEY = 'BNJSmWeA-NCF3iTwL40b4ORQV5VHegIApqF5zY2PtuE_pehuyGbmw5hhjFGX8yBAYKfFvYB4cd2Oa8fFx7zaPAY';

const SUPABASE_URL = 'https://jkvxssfzntosafcrtbbm.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_qUKtp8nNbDJ9sj7owJsU_Q_5Q5MoeU6';
const LOCAL_SUPABASE_URL = new URL('../assets/vendor/supabase.esm.min.js', import.meta.url).href;
const SUPABASE_MODULE_URLS = [
  LOCAL_SUPABASE_URL,
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
  'https://esm.sh/@supabase/supabase-js@2',
  'https://unpkg.com/@supabase/supabase-js@2?module'
];

let supabase = null;
let supabaseInitPromise = null;
let authListenerBound = false;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function withTimeout(promise, timeoutMs = 15000, label = 'Операция') {
  let timerId = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timerId = setTimeout(() => reject(new Error(`${label}: превышено время ожидания (${timeoutMs}мс)`)), timeoutMs);
    })
  ]).finally(() => clearTimeout(timerId));
}

async function withRetry(fn, { retries = 1, baseDelayMs = 600 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries) break;
      await sleep(baseDelayMs * (attempt + 1));
    }
  }
  throw lastErr;
}

async function resilientFetch(input, init = {}) {
  const delays = [300, 900];
  let lastErr = null;
  for (let i = 0; i <= delays.length; i++) {
    try {
      const res = await fetch(input, init);
      if (res.status >= 500 && i < delays.length) {
        await sleep(delays[i]);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i === delays.length) break;
      await sleep(delays[i]);
    }
  }
  throw lastErr;
}

function importWithTimeout(url, timeoutMs = 3500) {
  return withTimeout(import(/* @vite-ignore */ url), timeoutMs, 'Загрузка модуля');
}

function bindAuthStateListener(client) {
  if (!client || authListenerBound) return;
  authListenerBound = true;
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      isRecoveryMode = true;
      cloudUser = session?.user || cloudUser;
      renderAuthScreen('recovery_new_pass');
      return;
    }
    if (event === 'SIGNED_OUT' && !isSigningOut) {
      cloudUser = null;
      data = null;
      invalidateCalcCache();
      isSessionUnlocked = false;
      setSessionPin('');
      if (hasVault()) lockScreen(true);
      else renderAuthScreen('login');
    } else if (session?.user) {
      cloudUser = session.user;
    }
  });
}

async function ensureSupabase() {
  if (supabase) return supabase;
  if (supabaseInitPromise) return supabaseInitPromise;

  supabaseInitPromise = (async () => {
    for (const url of SUPABASE_MODULE_URLS) {
      try {
        const timeout = url === LOCAL_SUPABASE_URL ? 2000 : 3500;
        const mod = await importWithTimeout(url, timeout);
        if (typeof mod?.createClient === 'function') {
          const client = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            global: { fetch: resilientFetch },
            auth: {
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: true
            }
          });
          supabase = client;
          bindAuthStateListener(client);
          return client;
        }
      } catch (err) {
        console.warn('[app.js] Модуль Supabase недоступен:', url, err?.message || err);
      }
    }
    return null;
  })().finally(() => {
    supabaseInitPromise = null;
  });

  return supabaseInitPromise;
}

async function safeExportPDFReport(currentData) {
  try {
    const { exportPDFReport } = await import('./core/report.js');
    return await exportPDFReport(currentData);
  } catch (err) {
    console.warn('[app.js] PDF-модуль недоступен:', err);
    toast(err?.message || 'PDF-экспорт временно недоступен');
  }
}

import {
  encryptData, decryptData, hasVault, readVault, writeVault,
  hasBiometrics, enableBiometrics, disableBiometrics, unlockWithBiometrics
} from './core/security.js';
import {
  calculateAccount, formatMoney, formatDate, getAnnualTaxLimit
} from './core/calculations.js';
import { makeBackup, validateBackup, mergeData, downloadJSON } from './core/backup.js';
import { makeICS, downloadICS } from './core/calendar.js';
import {
  getSessionUser, signInEmail, signUpEmail, sendPasswordRecovery,
  updateAccountPassword, signOutCloud, pullCloudData, pushCloudData
} from './core/cloud.js';
import {
  $, $$, uid, today, esc, toast, TYPE_NAMES, normalizePin, blankData
} from './core/utils.js';
import {
  appLogoSVG, navItems, renderKeypadHTML, closeAllDropdowns,
  enhanceSelects, bindModalGestures, bindPasswordToggles, renderPasswordToggleBtn
} from './ui/components.js';
import {
  dashboardView, accountsView, peopleView, personDetailView,
  banksView, historyView, calendarView, settingsView
} from './ui/views.js';
import { createModalController } from './ui/modals.js';
import { showPreloader, hidePreloader } from './ui/preloader.js';

const SESSION_PIN_KEY = 'dt_session_pin';
const LAST_ACTIVITY_KEY = 'dt_last_activity_at';
const PENDING_SYNC_KEY = 'dt_pending_cloud_sync';
const LOCAL_FIRST_PRIORITY = true;
const IDLE_LOCK_MS = 15 * 60 * 1000;
const PAGE_STORAGE_KEY = 'dt_active_page';
const PERSON_STORAGE_KEY = 'dt_selected_person_id';
const SCROLL_STORAGE_KEY = 'dt_scroll_by_route_v1';
const HISTORY_PAGE_SIZE = 10;
const CLOUD_TIMEOUT_MS = 15000;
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

function setPendingCloudSync(flag) {
  try {
    if (flag) localStorage.setItem(PENDING_SYNC_KEY, '1');
    else localStorage.removeItem(PENDING_SYNC_KEY);
  } catch {}
}

function hasPendingCloudSync() {
  try {
    return localStorage.getItem(PENDING_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

function isNetworkError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('err_connection_reset') ||
    msg.includes('err_quic_protocol_error') ||
    msg.includes('err_http2_ping_failed') ||
    msg.includes('превышено время ожидания') ||
    msg.includes('timeout') ||
    msg.includes('abort');
}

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

function isAuthHash(hash = location.hash) {
  const s = String(hash || '');
  return s.includes('access_token=') || s.includes('refresh_token=') || s.includes('type=recovery') || s.includes('error_description=');
}

function buildHash(targetPage, personId = null) {
  if (targetPage === 'person' && personId) {
    return `#/person/${encodeURIComponent(personId)}`;
  }
  return targetPage === 'dashboard' ? '#/dashboard' : `#/${targetPage}`;
}

function parseHashRoute(hash = location.hash) {
  if (!hash || isAuthHash(hash)) return null;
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
  if (isAuthHash()) return;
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
  cloudUser = null,
  isRecoveryMode = false,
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
  pollTimer = null,
  lastActivity = Date.now(),
  hideBalances = localStorage.getItem('dt_hide_balances') === '1',
  isAuthenticating = false,
  isSigningOut = false,
  isPullingCloud = false,
  isSyncingCloud = false,
  lastLocalSaveAt = 0,
  lastCloudErrorToastAt = 0,
  lockKeyHandler = null,
  globalInstalled = false,
  swipeInstalled = false;

let vaultWritePromise = Promise.resolve();
let cloudSyncPromise = Promise.resolve();
let calcCache = null;

function notifyCloudErrorOnce(err) {
  const now = Date.now();
  if (now - lastCloudErrorToastAt < 15000) return;
  lastCloudErrorToastAt = now;
  if (isNetworkError(err)) {
    toast('Сохранено локально. Копия на сервер отправится позже');
  } else {
    toast(err?.message || 'Ошибка копирования на сервер');
  }
}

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

function syncCloudNow({ silent = false, syncReminders = false } = {}) {
  if (!data || !cloudUser || !supabase) return Promise.resolve(false);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setPendingCloudSync(true);
    return Promise.resolve(false);
  }

  const snapshot = normalizeStateData(structuredClone(data));
  const syncStamp = new Date().toISOString();
  snapshot.settings.updatedAt = syncStamp;

  cloudSyncPromise = cloudSyncPromise
    .catch(() => false)
    .then(async () => {
      isSyncingCloud = true;
      try {
        await withRetry(
          () => withTimeout(pushCloudData(supabase, snapshot), CLOUD_TIMEOUT_MS, 'Копия на сервер'),
          { retries: 1, baseDelayMs: 700 }
        );
        if (data?.settings) data.settings.updatedAt = syncStamp;
        setPendingCloudSync(false);

        if (syncReminders && cloudUser) {
          syncReminderQueue(
            supabase,
            cloudUser,
            collectAllCalendarEvents(),
            data?.settings?.calendar?.alarmDays || [14, 7, 1]
          ).catch(err => console.warn('reminder_queue sync failed:', err?.message || err));
        }
        return true;
      } catch (err) {
        setPendingCloudSync(true);
        console.warn('Cloud sync error:', err?.message || err);
        if (!silent) notifyCloudErrorOnce(err);
        return false;
      } finally {
        isSyncingCloud = false;
      }
    });
  return cloudSyncPromise;
}

async function flushPendingPersistence(timeoutMs = 2000) {
  await Promise.race([
    Promise.all([vaultWritePromise, cloudSyncPromise]),
    new Promise(resolve => setTimeout(resolve, timeoutMs))
  ]);
}

function dataFingerprint(d) {
  const s = d?.settings || {};
  return `${s.updatedAt || ''}|${(d?.accounts || []).length}|${(d?.transactions || []).length}|${(d?.banks || []).length}|${(d?.history || []).length}`;
}

async function pullCloudChanges(silent = true, { forceMerge = false } = {}) {
  if (!data || !cloudUser || !supabase || !isSessionUnlocked || isPullingCloud || isSyncingCloud || isAuthenticating || isSigningOut) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (modalStack.length > 0) return false;

  if (LOCAL_FIRST_PRIORITY && !forceMerge) {
    if (hasPendingCloudSync()) {
      return await syncCloudNow({ silent, syncReminders: false });
    }
    return false;
  }

  if (hasPendingCloudSync()) {
    await syncCloudNow({ silent: true, syncReminders: false });
    return false;
  }

  if (Date.now() - lastLocalSaveAt < 25000) return false;

  isPullingCloud = true;
  try {
    const localUpdatedAt = Date.parse(data?.settings?.updatedAt || 0) || 0;
    const merged = await withRetry(
      () => withTimeout(pullCloudData(supabase, data), CLOUD_TIMEOUT_MS, 'Загрузка из облака'),
      { retries: 1, baseDelayMs: 700 }
    );
    if (!merged) return false;

    const nextData = normalizeStateData(merged);
    const remoteUpdatedAt = Date.parse(nextData?.settings?.updatedAt || 0) || 0;

    if (remoteUpdatedAt <= localUpdatedAt) return false;
    if (dataFingerprint(nextData) === dataFingerprint(data)) return false;

    data = nextData;
    invalidateCalcCache();
    if (password) await writeVaultQueued(structuredClone(data), password);
    render({ preserveScroll: true });
    if (!silent) toast('Данные обновлены из облака');
    return true;
  } catch (err) {
    if (!silent) toast(err.message || 'Не удалось обновить данные из облака');
    return false;
  } finally {
    isPullingCloud = false;
  }
}

function save() {
  if (!data) return Promise.resolve();
  const nowIso = new Date().toISOString();
  data = normalizeStateData(data);
  data.settings.updatedAt = nowIso;
  for (const acc of data.accounts) {
    if (!acc.updatedAt) acc.updatedAt = nowIso;
  }
  lastLocalSaveAt = Date.now();
  invalidateCalcCache();

  const tasks = [];
  if (password) tasks.push(writeVaultQueued(structuredClone(data), password));
  if (cloudUser && supabase) {
    setPendingCloudSync(true);
    syncCloudNow({ silent: false, syncReminders: true });
  }
  return Promise.all(tasks);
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
  const displayName = rawName || (cloudUser?.email ? cloudUser.email.split('@')[0] : 'Профиль');
  const initialSource = rawName || cloudUser?.email || 'П';
  const firstChar = Array.from(initialSource)[0]?.toUpperCase() || 'П';
  const color = data?.settings?.profile?.color || '#2563eb';
  return { rawName, displayName, initial: firstChar, color };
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
      setPendingCloudSync(true);

      if (password) {
        await writeVaultQueued(structuredClone(data), password);
        render();
        scheduleLock();
        toast('Локальная копия загружена из JSON');
      } else {
        render();
        changePassword();
        toast('JSON загружен. Задайте PIN для локальной копии');
      }

      if (cloudUser && supabase) {
        syncCloudNow({ silent: true, syncReminders: false });
      }
    } catch (e) {
      toast(e?.message || 'Не удалось загрузить JSON-бэкап');
    }
  };
  input.click();
}

async function handleCloudSignOut() {
  if (isSigningOut) return;
  isSigningOut = true;
  try {
    if (data && cloudUser) await flushPendingPersistence(1500);
    if (supabase) await withTimeout(signOutCloud(supabase), 3000, 'Выход').catch(() => {});
    cloudUser = null;
    data = null;
    invalidateCalcCache();
    isSessionUnlocked = false;
    modalStack = [];
    setSessionPin('');
    toast('Вы вышли из аккаунта');
    await setup();
  } catch (err) {
    toast(err.message || 'Не удалось выйти из аккаунта');
  } finally {
    isSigningOut = false;
  }
}

function renderOfflineFallbackScreen() {
  hidePreloader();
  detachLockKeys();
  const app = $('#app');

  app.innerHTML = `
    <div class="lock-screen" style="display:flex;align-items:center;justify-content:center;min-height:100dvh;width:100%;padding:24px;box-sizing:border-box;">
      <div class="lock-card" style="width:min(440px,100%);margin:0 auto;text-align:center">
        <div class="brandmark" style="margin:0 auto 12px">${appLogoSVG}</div>
        <h1 style="margin:0 0 8px">Вход через локальный бэкап</h1>
        <p class="muted" style="margin:0 0 16px;font-size:14px;line-height:1.5">
          Сервер недоступен (без VPN). Загрузите JSON-бэкап для работы с локальной копией или откройте сейф по PIN.
        </p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button type="button" class="primary" id="backup-entry-btn" style="width:100%;justify-content:center">Войти через JSON-бэкап</button>
          ${hasVault() ? `<button type="button" id="open-offline-vault-btn" style="width:100%;justify-content:center">Открыть локальную копию по PIN</button>` : ''}
          <button type="button" class="ghost" id="retry-cloud-btn" style="width:100%;justify-content:center">Повторить подключение</button>
        </div>
      </div>
    </div>
  `;

  $('#backup-entry-btn').onclick = () => enterFromBackupJSON('replace');
  $('#retry-cloud-btn').onclick = async () => {
    supabase = null;
    showPreloader();
    await setup();
  };
  if ($('#open-offline-vault-btn')) {
    $('#open-offline-vault-btn').onclick = () => lockScreen(true);
  }
}

function renderAuthScreen(initialMode = 'login') {
  hidePreloader();
  detachLockKeys();
  const app = $('#app');
  let mode = isRecoveryMode ? 'recovery_new_pass' : initialMode;

  const paint = () => {
    const isLogin = mode === 'login';
    const isSignup = mode === 'signup';
    const isForgot = mode === 'forgot';
    const isNewPass = mode === 'recovery_new_pass';

    const titleMap = {
      login: 'Вход в Капитал',
      signup: 'Регистрация аккаунта',
      forgot: 'Восстановление пароля',
      recovery_new_pass: 'Новый пароль'
    };

    const descMap = {
      login: 'Локальная копия всегда приоритетна. При сбое сети можно зайти через JSON-бэкап.',
      signup: 'Создайте аккаунт для фонового резервного копирования на сервер.',
      forgot: 'Укажите email — мы отправим письмо со ссылкой для сброса пароля.',
      recovery_new_pass: 'Введите новый пароль для вашего аккаунта.'
    };

    app.innerHTML = `
      <div class="lock-screen" style="display:flex;align-items:center;justify-content:center;min-height:100dvh;width:100%;padding:24px;box-sizing:border-box;">
        <div class="lock-card" style="width:min(420px,100%);margin:0 auto;text-align:left">
          <div style="text-align:center;margin-bottom:14px">
            <div class="brandmark" style="margin:0 auto 10px">${appLogoSVG}</div>
            <h1 style="margin:0 0 6px">${titleMap[mode]}</h1>
            <p class="muted" style="margin:0;font-size:14px">${descMap[mode]}</p>
          </div>

          <form id="auth-screen-form" class="form-grid" style="margin-top:14px">
            ${isSignup ? `
              <label class="wide">Ваше имя (необязательно)
                <input id="auth-name" name="name" type="text" autocomplete="name" placeholder="Алексей">
              </label>
            ` : ''}

            ${!isNewPass ? `
              <label class="wide">Email
                <input id="auth-email" name="email" type="email" autocomplete="email" required placeholder="name@example.com" value="${esc(cloudUser?.email || '')}">
              </label>
            ` : ''}

            ${(isLogin || isSignup) ? `
              <label class="wide">Пароль (минимум 6 символов)
                <div class="password-field-wrap">
                  <input id="auth-password" name="password" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" minlength="6" required placeholder="••••••••">
                  ${renderPasswordToggleBtn('auth-password')}
                </div>
              </label>
            ` : ''}

            ${isNewPass ? `
              <label class="wide">Новый пароль (минимум 6 символов)
                <div class="password-field-wrap">
                  <input id="auth-new-password" name="newPassword" type="password" autocomplete="new-password" minlength="6" required placeholder="••••••••">
                  ${renderPasswordToggleBtn('auth-new-password')}
                </div>
              </label>
              <label class="wide">Повторите новый пароль
                <div class="password-field-wrap">
                  <input id="auth-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="6" required placeholder="••••••••">
                  ${renderPasswordToggleBtn('auth-confirm-password')}
                </div>
              </label>
            ` : ''}

            <div class="wide" style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
              <button type="submit" class="primary" id="auth-submit-btn" style="width:100%;justify-content:center">
                ${isLogin ? 'Войти' : isSignup ? 'Зарегистрироваться' : isForgot ? 'Отправить письмо' : 'Сохранить пароль'}
              </button>
              <button type="button" id="auth-backup-btn" style="width:100%;justify-content:center">Войти через JSON-бэкап</button>
              ${hasVault() && isLogin ? `
                <button type="button" class="ghost" id="auth-offline-btn" style="width:100%;justify-content:center">Открыть локальную копию по PIN</button>
              ` : ''}
            </div>
          </form>

          <div style="display:flex;flex-direction:column;gap:6px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:13px">
            ${!isLogin && !isNewPass ? `<button type="button" class="ghost" data-auth-mode="login" style="justify-content:center">Уже есть аккаунт? Войти</button>` : ''}
            ${!isSignup && !isNewPass ? `<button type="button" class="ghost" data-auth-mode="signup" style="justify-content:center">Нет аккаунта? Зарегистрироваться</button>` : ''}
            ${!isForgot && !isNewPass ? `<button type="button" class="ghost" data-auth-mode="forgot" style="justify-content:center">Забыли пароль?</button>` : ''}
          </div>
        </div>
      </div>
    `;

    bindPasswordToggles(app);
    $('#auth-backup-btn').onclick = () => enterFromBackupJSON('replace');

    if ($('#auth-offline-btn')) {
      $('#auth-offline-btn').onclick = () => lockScreen(true);
    }

    $$('[data-auth-mode]').forEach(btn => {
      btn.onclick = () => { mode = btn.dataset.authMode; paint(); };
    });

    $('#auth-screen-form').onsubmit = async e => {
      e.preventDefault();
      const btn = $('#auth-submit-btn');
      if (btn) btn.disabled = true;
      try {
        const client = await ensureSupabase();
        if (!client) {
          toast('Сервер недоступен. Используйте «Войти через JSON-бэкап»');
          return;
        }
        if (mode === 'login') {
          const email = ($('#auth-email')?.value || '').trim();
          const pass = $('#auth-password')?.value || '';
          if (!email || pass.length < 6) return toast('Введите email и пароль (минимум 6 символов)');
          cloudUser = await withRetry(
            () => withTimeout(signInEmail(client, email, pass), 12000, 'Вход'),
            { retries: 1, baseDelayMs: 600 }
          );
          setSessionPin('');
          password = '';
          isSessionUnlocked = false;
          await afterAuthenticated();
        } else if (mode === 'signup') {
          const email = ($('#auth-email')?.value || '').trim();
          const pass = $('#auth-password')?.value || '';
          const fullName = ($('#auth-name')?.value || '').trim();
          if (!email || pass.length < 6) return toast('Введите email и пароль (минимум 6 символов)');
          const res = await withTimeout(signUpEmail(client, email, pass, fullName), 12000, 'Регистрация');
          cloudUser = res.user || null;
          if (!res.session) {
            toast('Аккаунт создан. Подтвердите email или войдите после отключения подтверждения');
            mode = 'login';
            paint();
            return;
          }
          setSessionPin('');
          password = '';
          isSessionUnlocked = false;
          await afterAuthenticated(fullName);
        } else if (mode === 'forgot') {
          const email = ($('#auth-email')?.value || '').trim();
          if (!email) return toast('Введите ваш email');
          await withTimeout(sendPasswordRecovery(client, email, `${location.origin}${location.pathname}`), 12000, 'Отправка письма');
          toast('Письмо для восстановления пароля отправлено');
          mode = 'login';
          paint();
        } else if (mode === 'recovery_new_pass') {
          const p1 = $('#auth-new-password')?.value || '';
          const p2 = $('#auth-confirm-password')?.value || '';
          if (p1.length < 6) return toast('Пароль должен содержать минимум 6 символов');
          if (p1 !== p2) return toast('Пароли не совпадают');
          cloudUser = await withTimeout(updateAccountPassword(client, p1), 12000, 'Смена пароля');
          isRecoveryMode = false;
          toast('Пароль обновлён');
          setSessionPin('');
          password = '';
          isSessionUnlocked = false;
          await afterAuthenticated();
        }
      } catch (err) {
        toast(`${err?.message || 'Ошибка входа'}. Можно войти через JSON-бэкап`);
      } finally {
        if ($('#auth-submit-btn')) $('#auth-submit-btn').disabled = false;
      }
    };
  };

  paint();
}

async function afterAuthenticated(initialName = '') {
  if (!cloudUser) return;
  let localCandidate = null;
  let unlockedBySessionPin = false;
  const expired = isIdleExpired();

  if (hasVault()) {
    const savedPin = !expired ? (getSessionPin() || password) : '';
    if (savedPin) {
      try {
        localCandidate = await decryptData(readVault(), savedPin);
        password = savedPin;
        setSessionPin(savedPin);
        unlockedBySessionPin = true;
      } catch {
        setSessionPin('');
      }
    } else if (expired) {
      setSessionPin('');
    }
  }

  if (unlockedBySessionPin && localCandidate) {
    data = normalizeStateData(localCandidate);
    invalidateCalcCache();
    isSessionUnlocked = true;
    touchActivity();
    if (!isAuthHash() && !parseHashRoute()) {
      syncHash(page, selectedPersonId, { replace: true });
    }
    render();
    scheduleLock();
    if (!data.onboarded) onboarding();

    if (supabase && navigator.onLine !== false) {
      syncCloudNow({ silent: true, syncReminders: false });
    }
    return;
  }

  if (hasVault() && !unlockedBySessionPin) {
    lockScreen(true);
    return;
  }

  let loaded = null;
  if (supabase && navigator.onLine !== false) {
    try {
      loaded = await withRetry(
        () => withTimeout(pullCloudData(supabase, null), CLOUD_TIMEOUT_MS, 'Загрузка копии'),
        { retries: 1, baseDelayMs: 600 }
      );
    } catch (err) {
      console.warn('[app.js] initial pullCloudData failed:', err?.message || err);
    }
  }

  data = normalizeStateData(loaded || {});
  invalidateCalcCache();

  if (initialName && !data.settings?.profile?.name) {
    data.settings.profile = {
      ...(data.settings.profile || {}),
      name: initialName,
      color: data.settings?.profile?.color || '#2563eb',
      updatedAt: new Date().toISOString()
    };
    const defaultOwner = data.owners.find(o => o.id === 'default_owner');
    if (defaultOwner) defaultOwner.name = initialName;
  }

  isSessionUnlocked = true;
  touchActivity();
  if (!isAuthHash() && !parseHashRoute()) {
    syncHash(page, selectedPersonId, { replace: true });
  }
  render();
  changePassword();

  if (supabase && navigator.onLine !== false) {
    syncCloudNow({ silent: true, syncReminders: false });
  }
}

function openProfileModal() {
  const profile = getProfileInfo();
  const palette = ['#2563eb', '#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899', '#334155'];
  const lastBackup = data?.settings?.lastBackupAt;
  const pending = hasPendingCloudSync();

  openModal(
    'Профиль',
    `
      <div class="profile-modal-preview">
        <div class="profile-avatar-lg" id="profile-preview-avatar" style="background:${esc(profile.color)}">${esc(profile.initial)}</div>
        <div class="profile-preview-text">
          <strong id="profile-preview-name">${esc(profile.displayName)}</strong>
          <small class="muted" id="profile-cloud-status">${cloudUser?.email ? `Аккаунт: ${esc(cloudUser.email)}` : 'Локальный режим (приоритет)'}</small>
        </div>
      </div>

      <div class="form-grid">
        <label class="wide">Ваше имя
          <input id="profile-name-input" name="name" maxlength="40" value="${esc(profile.rawName)}" autocomplete="name">
        </label>

        <div class="wide">
          <label style="margin-bottom:6px;display:block">Цвет аватара</label>
          <div class="profile-colors" id="profile-colors">
            ${palette.map(c => `
              <button type="button" class="profile-color-dot ${profile.color.toLowerCase() === c.toLowerCase() ? 'active' : ''}" data-profile-color="${c}" style="background:${c}" aria-label="Цвет ${c}"></button>
            `).join('')}
          </div>
          <input type="hidden" id="profile-color-input" name="color" value="${esc(profile.color)}">
        </div>

        <div class="wide" style="margin-top:4px;padding-top:14px;border-top:1px solid var(--border)">
          <label style="margin-bottom:8px;display:block">Пароль аккаунта</label>
          <button type="button" id="profile-change-password-btn" style="width:100%;justify-content:center">Сменить пароль аккаунта</button>
        </div>

        <div class="wide" style="margin-top:4px;padding-top:14px;border-top:1px solid var(--border)">
          <label style="margin-bottom:8px;display:block">Копия на сервер</label>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
            <button type="button" class="primary" id="profile-cloud-sync-btn" style="justify-content:center">Сохранить копию</button>
            <button type="button" id="profile-cloud-pull-btn" style="justify-content:center">Загрузить с сервера</button>
          </div>
          <div class="muted small" id="profile-sync-time" style="margin-top:6px">
            ${pending ? 'Есть локальные изменения (ожидают копирования на сервер)' : (data?.settings?.updatedAt ? `Локальная копия: ${esc(formatBackupDateTime(data.settings.updatedAt))}` : 'Приоритет локальной копии')}
          </div>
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
  const colorInput = $('#profile-color-input');
  const previewAvatar = $('#profile-preview-avatar');
  const previewName = $('#profile-preview-name');

  const syncPreview = () => {
    const val = nameInput.value.trim();
    previewAvatar.textContent = (Array.from(val || 'П')[0] || 'П').toUpperCase();
    previewName.textContent = val || 'Профиль';
    previewAvatar.style.background = colorInput.value || '#2563eb';
  };

  nameInput.addEventListener('input', syncPreview);
  $('#profile-pdf-btn').onclick = () => safeExportPDFReport(data);

  $$('[data-profile-color]').forEach(btn => {
    btn.onclick = () => {
      $$('[data-profile-color]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      colorInput.value = btn.dataset.profileColor;
      syncPreview();
    };
  });

  $('#profile-change-password-btn').onclick = () => modals.openAccountPasswordModal();

  $('#profile-cloud-sync-btn').onclick = async () => {
    const btn = $('#profile-cloud-sync-btn');
    if (btn) btn.disabled = true;
    try {
      const client = await ensureSupabase();
      if (!client || !cloudUser) return toast('Облако недоступно');
      const ok = await syncCloudNow({ silent: false, syncReminders: true });
      const timeEl = $('#profile-sync-time');
      if (timeEl) {
        timeEl.textContent = ok
          ? `Копия на сервере обновлена: ${formatBackupDateTime(data.settings.updatedAt)}`
          : 'Облако недоступно — изменения сохранены локально';
      }
      if (ok) toast('Копия отправлена на сервер');
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  $('#profile-cloud-pull-btn').onclick = () => {
    confirmModal({
      title: 'Загрузить копию с сервера?',
      message: 'Локальная копия будет заменена данными с сервера.',
      confirmLabel: 'Загрузить с сервера',
      danger: true,
      onConfirm: async () => {
        const client = await ensureSupabase();
        if (!client || !cloudUser) return toast('Облако недоступно');
        const merged = await withRetry(
          () => withTimeout(pullCloudData(client, data), CLOUD_TIMEOUT_MS, 'Загрузка с сервера'),
          { retries: 1, baseDelayMs: 700 }
        );
        if (!merged) return toast('На сервере нет копии');
        data = normalizeStateData(merged);
        invalidateCalcCache();
        setPendingCloudSync(false);
        if (password) await writeVaultQueued(structuredClone(data), password);
        render({ preserveScroll: true });
        toast('Локальная копия обновлена с сервера');
      }
    });
  };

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
    data, supabase, cloudUser,
    profile: getProfileInfo(),
    hideBalances, viewMode, filterType, filterOwner, searchTerm, sortBy,
    bankSearchTerm, bankSortBy, peopleSearchTerm, peopleFilterStatus, peopleSortBy,
    historySearchTerm, historyFilterType, historySortBy, historyLimit,
    selectedPersonId: activePerson?.id || null,
    calMonth, calSelectedDate, calSearchTerm, calFilterType, calFilterBank, calSortBy,
    save, log, persist, render, bankName, ownerName, activeTaxLimit,
    accountCalc, activeAccounts, generateAccountMeta, collectAllCalendarEvents,
    eventRecords, markCalendarOutdated, openModal, closeModal, openProfileModal,
    exportAll, importFile,
    signOut: handleCloudSignOut
  };
}

const modals = createModalController({
  get data() { return data; },
  get supabase() { return supabase; },
  get hideBalances() { return hideBalances; },
  save, persist, log, render, bankName, ownerName,
  accountCalc, generateAccountMeta, markCalendarOutdated,
  openModal, closeModal, replaceTopModal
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

  const pendingBadge = hasPendingCloudSync()
    ? `<span class="muted small"> · ждёт копию на сервер</span>`
    : `<span class="muted small"> · локальная копия</span>`;

  const homeBackupBarHTML = page === 'dashboard' ? `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:14px;border-radius:14px;background:var(--surface2);border:1px solid var(--border)">
      <div class="small">
        <b>Локальный режим</b>${pendingBadge}
        ${data?.settings?.lastBackupAt ? `<div class="muted">Бэкап: ${esc(formatBackupDateTime(data.settings.lastBackupAt))}</div>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="primary" data-action="export">Выгрузить JSON-копию</button>
        <button type="button" data-action="import-replace">Загрузить JSON</button>
      </div>
    </div>
  ` : '';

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
            <small>${cloudUser?.email ? esc(cloudUser.email) : (profile.rawName ? 'Профиль' : 'Указать имя')}</small>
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

  downloadJSON(makeBackup(data), `capital-${profileSlug}-${datePart}_${timePart}.json`);
  data.settings.lastBackupAt = now.toISOString();
  data.settings.backupLog ??= [];
  data.settings.backupLog.unshift({
    date: now.toISOString(),
    device: navigator.userAgent.slice(0, 80),
    recordCount: (data.owners || []).length + data.banks.length + data.accounts.length + data.transactions.length + data.history.length
  });
  await save();
  toast('JSON-бэкап сохранён');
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
      confirmModal({
        title: isReplace ? 'Заменить данные из JSON?' : 'Объединить данные из JSON?',
        message: isReplace
          ? 'Локальная копия будет заменена данными из JSON-файла и поставлена в очередь на копирование на сервер.'
          : 'Записи из JSON-файла будут объединены с локальной копией.',
        details: renderBackupMetaCardHTML(meta),
        confirmLabel: isReplace ? 'Заменить' : 'Объединить',
        danger: isReplace,
        onConfirm: async () => {
          data = normalizeStateData(isReplace ? { ...blankData(), ...parsed.data } : mergeData(data, parsed.data));
          invalidateCalcCache();
          await persist();
          toast('JSON-импорт завершён');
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
  downloadICS(content, `${type}-${date}.ics`);
  if (old) {
    Object.assign(old, { sequence: seq, status: cancel ? 'deleted' : 'active', date, icsContent: content, exportedAt: new Date().toISOString() });
  } else {
    data.calendarEvents.push({ id: uid(), accountId, type, title, date, alarmDays, alarmTime, uid: uidValue, icsContent: content, sequence: seq, status: 'active', exportedAt: new Date().toISOString() });
  }
  await persist();
  toast(cancel ? 'Файл отмены создан' : `Файл .ics создан (напоминания в ${alarmTime} МСК)`);
}

function exportICSAll() {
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
  downloadICS(combined, `capital-calendar-${today()}.ics`);
  toast(`Экспортировано событий: ${items.length} (время ${alarmTime} МСК)`);
}

function exportCSV() {
  const rows = [['Название', 'Владелец', 'Банк', 'Тип', 'Сумма вклада', 'Валюта', 'Ставка', 'Дата открытия', 'Дата окончания', 'Прибыль к сроку', 'Статус']];
  for (const a of data.accounts) {
    const c = accountCalc(a);
    rows.push([a.name, ownerName(a.ownerId), bankName(a.bankId), a.type, (c.principalBalance / 100).toFixed(2), a.currency, a.rate, a.startDate, a.endDate || '', (c.netProfit / 100).toFixed(2), a.status]);
  }
  const csv = '\ufeff' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `capital-${today()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function action(act, id, el = null) {
  switch (act) {
    case 'open-profile': openProfileModal(); break;
    case 'change-account-password': modals.openAccountPasswordModal(); break;
    case 'logout': handleCloudSignOut(); break;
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
    case 'notifications': requestNotifications(); break;
    case 'reset':
      confirmModal({
        title: 'Сбросить все данные?',
        message: 'Все люди, банки, счета, история операций и настройки будут очищены и скопированы на сервер.',
        details: 'Сначала выгрузите JSON-бэкап, если данные понадобятся.',
        confirmLabel: 'Удалить всё',
        danger: true,
        onConfirm: async () => {
          const fresh = normalizeStateData(blankData());
          fresh.onboarded = true;
          data = fresh;
          invalidateCalcCache();
          lastLocalSaveAt = Date.now();
          if (password) await writeVaultQueued(structuredClone(data), password);
          syncCloudNow({ silent: false, syncReminders: true });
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

  // Если есть локальный сейф и сохранённый PIN — открываем локальную копию мгновенно, без ожидания сети
  if (hasVault() && !isIdleExpired()) {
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
        ensureSupabase().then(async client => {
          if (!client) return;
          try {
            cloudUser = await withTimeout(getSessionUser(client), 4000, 'Сессия');
            if (cloudUser && hasPendingCloudSync()) syncCloudNow({ silent: true, syncReminders: false });
          } catch {}
        });
        return;
      } catch {
        setSessionPin('');
      }
    }
  }

  const client = await ensureSupabase();
  if (!client) {
    cloudUser = null;
    if (hasVault()) lockScreen(true);
    else renderOfflineFallbackScreen();
    return;
  }
  try {
    cloudUser = await withTimeout(getSessionUser(client), 4500, 'Проверка сессии');
  } catch {
    cloudUser = null;
  }
  if (!cloudUser) {
    data = null;
    invalidateCalcCache();
    isSessionUnlocked = false;
    if (hasVault()) lockScreen(true);
    else renderAuthScreen('login');
    return;
  }
  await afterAuthenticated();
}

function lockScreen(autoBio = false) {
  hidePreloader();
  detachLockKeys();
  if (!cloudUser && !hasVault()) {
    renderOfflineFallbackScreen();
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
        <p>${cloudUser ? `Аккаунт: <b>${esc(cloudUser.email || 'авторизован')}</b>` : 'Локальный сейф'}</p>
        ${hasVault() ? `<p class="small">Введите PIN-код${bioReady ? ' или используйте Face ID' : ''} для разблокировки локальной копии</p>
        <div class="pin-dots" id="pin-dots"></div>
        ${renderKeypadHTML({ showBio: bioReady })}
        <div class="pin-submit-row" id="pin-submit-row" style="display:none">
          <button type="button" class="primary" id="pin-unlock-submit">Войти</button>
        </div>` : `<div class="pin-submit-row" style="margin-top:16px">
          <button type="button" class="primary" id="pin-resume-btn" style="width:100%;justify-content:center">Продолжить работу</button>
        </div>`}
        <div class="pin-submit-row" style="margin-top:12px;width:100%">
          <button type="button" id="lock-backup-btn" style="width:100%;justify-content:center">Войти через JSON-бэкап</button>
        </div>
        ${cloudUser ? `<div class="pin-submit-row" style="margin-top:10px">
          <button type="button" class="ghost" id="lock-signout-btn" style="font-size:13px">Выйти из аккаунта</button>
        </div>` : ''}
      </div>
    </div>
  `;

  $('#lock-backup-btn').onclick = () => enterFromBackupJSON('replace');
  if ($('#lock-signout-btn')) $('#lock-signout-btn').onclick = () => handleCloudSignOut();

  if ($('#pin-resume-btn')) {
    $('#pin-resume-btn').onclick = () => {
      data = normalizeStateData(savedData || blankData());
      invalidateCalcCache();
      isSessionUnlocked = true;
      touchActivity();
      render();
      scheduleLock();
      if (supabase && cloudUser) syncCloudNow({ silent: true, syncReminders: false });
    };
    return;
  }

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

  const finishUnlock = (unlockedData, unlockedPin) => {
    detachLockKeys();
    data = normalizeStateData(savedData || unlockedData);
    invalidateCalcCache();
    password = unlockedPin;
    isSessionUnlocked = true;
    touchActivity();
    setSessionPin(unlockedPin);
    render();
    scheduleLock();
    if (!data.onboarded) onboarding();

    if (supabase && cloudUser && hasPendingCloudSync()) {
      syncCloudNow({ silent: true, syncReminders: false });
    }
  };

  const tryUnlock = async pinToTry => {
    if (busy || pinToTry.length < 4) return;
    busy = true;
    try {
      const decrypted = await decryptData(readVault(), pinToTry);
      localStorage.setItem('dt_pin_len', String(pinToTry.length));
      finishUnlock(decrypted, pinToTry);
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
      finishUnlock(res.data, res.password);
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
    if (data && (cloudUser || hasVault())) {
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

async function requestNotifications() {
  try {
    const client = await ensureSupabase();
    if (!client || !cloudUser) return toast('Облако недоступно');
    await subscribeWebPush(client, cloudUser, VAPID_PUBLIC_KEY);
    await syncReminderQueue(
      client,
      cloudUser,
      collectAllCalendarEvents(),
      data?.settings?.calendar?.alarmDays || [14, 7, 1]
    );
    toast('Web Push включён');
  } catch (err) {
    toast(err.message || 'Не удалось включить уведомления');
  }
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
      await flushPendingPersistence(1500);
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

  window.addEventListener('online', () => {
    if (data && cloudUser && isSessionUnlocked && hasPendingCloudSync()) {
      syncCloudNow({ silent: true, syncReminders: true });
    }
  });

  window.addEventListener('hashchange', () => {
    if (suppressHashChange || isAuthHash()) return;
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
    if (!data || isAuthenticating || isSigningOut) return;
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
        pullCloudChanges(true);
      }
    }
  });
  window.addEventListener('pagehide', () => {
    if (data) {
      saveCurrentScroll(true);
      touchActivity();
    }
  });
  window.addEventListener('focus', () => {
    if (data && cloudUser && isSessionUnlocked && !document.hidden && !isAuthenticating && !isSigningOut) {
      pullCloudChanges(true);
    }
  });
  clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (data && cloudUser && isSessionUnlocked && !document.hidden && !isAuthenticating && !isSigningOut) {
      pullCloudChanges(true);
    }
  }, 25000);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (data?.settings.theme === 'auto') applyTheme('auto');
  });
}

applyTheme(localStorage.getItem('dt_theme') || 'auto');
showPreloader();
registerPushServiceWorker().catch(() => {});
installGlobal();
installSwipeRefresh();
setup();
