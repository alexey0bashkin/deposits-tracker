<<<<<<< HEAD
import { formatDate, daysTo } from './calculations.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = () => crypto.randomUUID();
export const today = () => new Date().toISOString().slice(0, 10);

export const TYPE_NAMES = {
  deposit: 'Вклад',
  savings: 'Накопительный счёт',
  current: 'Текущий счёт',
  card: 'Карта'
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

export function safeUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
  } catch {
    return '';
  }
}

export function toast(msg) {
  $$('.toast').forEach(t => t.remove());

  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.title = 'Нажмите, чтобы скрыть';
  el.textContent = msg;

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    el.classList.add('hiding');
    setTimeout(() => el.remove(), 180);
  };

  el.onclick = dismiss;
  const timer = setTimeout(dismiss, 3200);
  document.body.append(el);
}

export function normalizeAmountString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
  if (parts[1] && parts[1].length > 2) s = parts[0] + '.' + parts[1].slice(0, 2);
  return s;
}

export function formatNormalizedDisplay(raw) {
  const clean = normalizeAmountString(raw);
  if (!clean) return '';
  const hasDot = clean.includes('.');
  const [intPart, decPart] = clean.split('.');
  const intFormatted = intPart.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return hasDot ? `${intFormatted || '0'}.${decPart ?? ''}` : intFormatted;
}

export function parseNormalizedNumber(raw) {
  const clean = normalizeAmountString(raw);
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export function normalizeRateString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
  if (parts[1] && parts[1].length > 2) s = parts[0] + '.' + parts[1].slice(0, 2);
  return s;
}

export function normalizePin(raw) {
  return String(raw ?? '').replace(/\D/g, '');
}

export function pluralDays(n) {
  return `${Math.abs(Math.round(n))} дн.`;
}

export function accountDurationDays(a) {
  if (!a.startDate || !a.endDate) return null;
  const start = new Date(a.startDate + 'T00:00:00Z');
  const end = new Date(a.endDate + 'T00:00:00Z');
  const diff = Math.round((end - start) / 86400000);
  return diff >= 0 ? diff : null;
}

export function formatTermText(a) {
  const totalDays = accountDurationDays(a);
  if (totalDays === null) {
    return a.startDate ? `Открыт ${formatDate(a.startDate)} · бессрочно` : 'Бессрочный счёт';
  }
  const months = Math.round(totalDays / 30.4375);
  const approxMonths = months >= 1 ? ` (~${months} мес.)` : '';
  return `Срок: ${pluralDays(totalDays)}${approxMonths} · ${formatDate(a.startDate)} — ${formatDate(a.endDate)}`;
}

export function accountRemainingBadge(a, overrideDate = null) {
  if (a.status === 'closed') return { text: 'Закрыт', cls: '' };
  if (a.status === 'archived') return { text: 'В архиве', cls: '' };

  const targetDate = overrideDate || a.endDate;
  if (!targetDate) return { text: 'Бессрочно', cls: 'blue' };

  const d = daysTo(targetDate);
  if (d === null) return { text: 'Бессрочно', cls: 'blue' };
  if (d < 0) return { text: overrideDate ? 'Прошло' : 'Завершён', cls: 'red' };
  if (d === 0) return { text: 'Сегодня', cls: 'red' };
  if (d === 1) return { text: 'Завтра', cls: 'yellow' };
  if (d <= 14) return { text: `Осталось ${pluralDays(d)}`, cls: 'yellow' };
  return { text: `Осталось ${pluralDays(d)}`, cls: 'green' };
}

export const blankData = () => ({
  banks: [],
  accounts: [],
  transactions: [],
  history: [],
  calendarEvents: [],
  settings: {
    currency: 'RUB',
    theme: 'auto',
    taxLimit: 0,
    calendar: { alarmDays: [14, 7, 1], includeDetails: true },
    security: { autoLock: 5 },
    reminders: { enabled: true, backup: true }
  },
  backupLog: [],
  onboarded: false
=======
import { formatDate, daysTo } from './calculations.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = () => crypto.randomUUID();
export const today = () => new Date().toISOString().slice(0, 10);

export const TYPE_NAMES = {
  deposit: 'Вклад',
  savings: 'Накопительный счёт',
  current: 'Текущий счёт',
  card: 'Карта'
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

export function safeUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
  } catch {
    return '';
  }
}

export function toast(msg) {
  $$('.toast').forEach(t => t.remove());

  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.title = 'Нажмите, чтобы скрыть';
  el.textContent = msg;

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    el.classList.add('hiding');
    setTimeout(() => el.remove(), 180);
  };

  el.onclick = dismiss;
  const timer = setTimeout(dismiss, 3200);
  document.body.append(el);
}

export function normalizeAmountString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
  if (parts[1] && parts[1].length > 2) s = parts[0] + '.' + parts[1].slice(0, 2);
  return s;
}

export function formatNormalizedDisplay(raw) {
  const clean = normalizeAmountString(raw);
  if (!clean) return '';
  const hasDot = clean.includes('.');
  const [intPart, decPart] = clean.split('.');
  const intFormatted = intPart.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return hasDot ? `${intFormatted || '0'}.${decPart ?? ''}` : intFormatted;
}

export function parseNormalizedNumber(raw) {
  const clean = normalizeAmountString(raw);
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export function normalizeRateString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
  if (parts[1] && parts[1].length > 2) s = parts[0] + '.' + parts[1].slice(0, 2);
  return s;
}

export function normalizePin(raw) {
  return String(raw ?? '').replace(/\D/g, '');
}

export function pluralDays(n) {
  return `${Math.abs(Math.round(n))} дн.`;
}

export function accountDurationDays(a) {
  if (!a.startDate || !a.endDate) return null;
  const start = new Date(a.startDate + 'T00:00:00Z');
  const end = new Date(a.endDate + 'T00:00:00Z');
  const diff = Math.round((end - start) / 86400000);
  return diff >= 0 ? diff : null;
}

export function formatTermText(a) {
  const totalDays = accountDurationDays(a);
  if (totalDays === null) {
    return a.startDate ? `Открыт ${formatDate(a.startDate)} · бессрочно` : 'Бессрочный счёт';
  }
  const months = Math.round(totalDays / 30.4375);
  const approxMonths = months >= 1 ? ` (~${months} мес.)` : '';
  return `Срок: ${pluralDays(totalDays)}${approxMonths} · ${formatDate(a.startDate)} — ${formatDate(a.endDate)}`;
}

export function accountRemainingBadge(a, overrideDate = null) {
  if (a.status === 'closed') return { text: 'Закрыт', cls: '' };
  if (a.status === 'archived') return { text: 'В архиве', cls: '' };

  const targetDate = overrideDate || a.endDate;
  if (!targetDate) return { text: 'Бессрочно', cls: 'blue' };

  const d = daysTo(targetDate);
  if (d === null) return { text: 'Бессрочно', cls: 'blue' };
  if (d < 0) return { text: overrideDate ? 'Прошло' : 'Завершён', cls: 'red' };
  if (d === 0) return { text: 'Сегодня', cls: 'red' };
  if (d === 1) return { text: 'Завтра', cls: 'yellow' };
  if (d <= 14) return { text: `Осталось ${pluralDays(d)}`, cls: 'yellow' };
  return { text: `Осталось ${pluralDays(d)}`, cls: 'green' };
}

export const blankData = () => ({
  banks: [],
  accounts: [],
  transactions: [],
  history: [],
  calendarEvents: [],
  settings: {
    currency: 'RUB',
    theme: 'auto',
    taxLimit: 0,
    calendar: { alarmDays: [14, 7, 1], includeDetails: true },
    security: { autoLock: 5 },
    reminders: { enabled: true, backup: true }
  },
  backupLog: [],
  onboarded: false
>>>>>>> ed7b04975f5548e3adba6dc3ddb9de0b1d08e663
});