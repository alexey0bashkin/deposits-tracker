import {
  encryptData, decryptData, hasVault, readVault, writeVault,
  hasBiometrics, enableBiometrics, disableBiometrics, unlockWithBiometrics
} from './core/security.js';
import {
  calculateAccount, formatMoney, formatDate, daysTo,
  getAnnualTaxLimit, CBR_MAX_RATES, ASV_INSURANCE_LIMIT
} from './core/calculations.js';
import { makeBackup, validateBackup, mergeData, downloadJSON } from './core/backup.js';
import { makeICS, downloadICS } from './core/calendar.js';

const $ = (s, r = document) => r.querySelector(s),
  $$ = (s, r = document) => [...r.querySelectorAll(s)],
  uid = () => crypto.randomUUID(),
  today = () => new Date().toISOString().slice(0, 10);

const appLogoSVG = `
  <svg viewBox="0 0 128 128" width="100%" height="100%" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="capGrad" x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#38A2FF"/>
        <stop offset="55%" stop-color="#2563EB"/>
        <stop offset="100%" stop-color="#173F9C"/>
      </linearGradient>
    </defs>
    <rect width="128" height="128" rx="32" fill="url(#capGrad)"/>
    <circle cx="98" cy="30" r="28" fill="#FFFFFF" fill-opacity="0.12"/>
    <path d="M40 34C40 30.6863 42.6863 28 46 28C49.3137 28 52 30.6863 52 34V94C52 97.3137 49.3137 100 46 100C42.6863 100 40 97.3137 40 94V34Z" fill="#FFFFFF"/>
    <path d="M55 64L80.5 34.5C82.6 32.1 86.3 31.8 88.8 33.9C91.3 36 91.6 39.7 89.5 42.2L69.5 65L90.2 87.6C92.4 90 92.2 93.7 89.8 95.9C87.4 98.1 83.7 97.9 81.5 95.5L55 66.5V64Z" fill="#FFFFFF"/>
    <circle cx="88" cy="33" r="6" fill="#34C759"/>
  </svg>
`;

const TYPE_NAMES = {
  deposit: 'Вклад',
  savings: 'Накопительный счёт',
  current: 'Текущий счёт',
  card: 'Карта'
};

function normalizeAmountString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) {
    s = parts[0] + '.' + parts.slice(1).join('');
  }
  if (parts[1] && parts[1].length > 2) {
    s = parts[0] + '.' + parts[1].slice(0, 2);
  }
  return s;
}

function formatNormalizedDisplay(raw) {
  const clean = normalizeAmountString(raw);
  if (!clean) return '';
  const hasDot = clean.includes('.');
  const [intPart, decPart] = clean.split('.');
  const intFormatted = intPart.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return hasDot ? `${intFormatted || '0'}.${decPart ?? ''}` : intFormatted;
}

function parseNormalizedNumber(raw) {
  const clean = normalizeAmountString(raw);
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

function normalizeRateString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) {
    s = parts[0] + '.' + parts.slice(1).join('');
  }
  if (parts[1] && parts[1].length > 2) {
    s = parts[0] + '.' + parts[1].slice(0, 2);
  }
  return s;
}

function normalizePin(raw) {
  return String(raw ?? '').replace(/\D/g, '');
}

function pluralDays(n) {
  const abs = Math.abs(Math.round(n));
  return `${abs} дн.`;
}

function accountDurationDays(a) {
  if (!a.startDate || !a.endDate) return null;
  const start = new Date(a.startDate + 'T00:00:00Z');
  const end = new Date(a.endDate + 'T00:00:00Z');
  const diff = Math.round((end - start) / 86400000);
  return diff >= 0 ? diff : null;
}

function formatTermText(a) {
  const totalDays = accountDurationDays(a);
  if (totalDays === null) {
    return a.startDate ? `Открыт ${formatDate(a.startDate)} · бессрочно` : 'Бессрочный счёт';
  }
  const months = Math.round(totalDays / 30.4375);
  const approxMonths = months >= 1 ? ` (~${months} мес.)` : '';
  return `Срок: ${pluralDays(totalDays)}${approxMonths} · ${formatDate(a.startDate)} — ${formatDate(a.endDate)}`;
}

function accountRemainingBadge(a, overrideDate = null) {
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

const blank = () => ({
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
});

let data = null,
  password = '',
  page = 'dashboard',
  modalStack = [],
  searchTerm = '',
  filterType = 'all',
  sortBy = 'balanceDesc',
  calMonth = today().slice(0, 7),
  calSelectedDate = today(),
  lockTimer = null,
  lastActivity = Date.now(),
  hideBalances = localStorage.getItem('dt_hide_balances') === '1',
  isAuthenticating = false,
  lockKeyHandler = null;

const navIcons = {
  dashboard: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5.5v-5.5h3V20H19V9.5"/></svg>`,
  accounts: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18"/><path d="M7 15h4"/></svg>`,
  banks: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18L12 4 3 10Z"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 18h18"/></svg>`,
  history: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 9h18"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.42 1.15H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`
};

const nav = [
  ['dashboard', navIcons.dashboard, 'Обзор'],
  ['accounts', navIcons.accounts, 'Счета'],
  ['banks', navIcons.banks, 'Банки'],
  ['history', navIcons.history, 'История'],
  ['calendar', navIcons.calendar, 'Календарь'],
  ['settings', navIcons.settings, 'Настройки']
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeUrl(raw) {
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

function toast(msg) {
  // Убираем предыдущий тост, если он ещё висит, чтобы они не наслаивались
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

function save() {
  if (!data) return;
  data.settings.updatedAt = new Date().toISOString();
  encryptData(data, password).then(writeVault).catch(e => toast(e.message));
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
}

function persist() {
  save();
  render();
}

function money(n, c = 'RUB') {
  return formatMoney(n, c);
}

function bankName(id) {
  return data.banks.find(b => b.id === id)?.name || 'Без банка';
}

function activeTaxLimit(year = new Date().getFullYear()) {
  const raw = Number(data?.settings?.taxLimit);
  const custom = raw === 150000000 ? 0 : raw;
  return getAnnualTaxLimit(year, custom);
}

function accountCalc(a) {
  return calculateAccount(a, data.transactions);
}

function activeAccounts() {
  return data.accounts.filter(a => a.status === 'active');
}

function generateAccountMeta(type, bankId, endDate, rate) {
  const typeLabel = TYPE_NAMES[type] || 'Вклад';
  const bank = data.banks.find(b => b.id === bankId);
  const name = bank ? `${typeLabel} · ${bank.name}` : typeLabel;

  const tags = [typeLabel.toLowerCase()];
  if (bank?.name) tags.push(bank.name.toLowerCase());
  if (endDate) tags.push(endDate.slice(0, 4));
  if (Number(rate) >= 18) tags.push('высокая ставка');

  return {
    name,
    tags: [...new Set(tags)].join(', ')
  };
}

function collectAllCalendarEvents() {
  const items = [];
  for (const a of activeAccounts()) {
    const bName = bankName(a.bankId);
    const calc = accountCalc(a);
    if (a.endDate) {
      items.push({
        uid: `${a.id}-end_date`,
        account: a,
        accountId: a.id,
        accountName: a.name,
        bankName: bName,
        type: 'end_date',
        typeLabel: 'Окончание вклада',
        title: `Окончание: ${a.name} (${bName})`,
        date: a.endDate,
        amountText: money(calc.finalBalance, a.currency),
        rate: a.rate
      });
    }
    if (a.interestPayment !== 'end' && a.nextInterestDate) {
      items.push({
        uid: `${a.id}-interest_payment`,
        account: a,
        accountId: a.id,
        accountName: a.name,
        bankName: bName,
        type: 'interest_payment',
        typeLabel: 'Выплата процентов',
        title: `Выплата процентов: ${a.name} (${bName})`,
        date: a.nextInterestDate,
        amountText: money(calc.currentBalance, a.currency),
        rate: a.rate
      });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

function exportAll() {
  downloadJSON(makeBackup(data), `capital-backup-${today()}.json`);
  data.settings.lastBackupAt = new Date().toISOString();
  data.settings.backupLog ??= [];
  data.settings.backupLog.unshift({
    date: new Date().toISOString(),
    device: navigator.userAgent.slice(0, 80),
    recordCount: data.banks.length + data.accounts.length + data.transactions.length + data.history.length
  });
  save();
  toast('Резервная копия подготовлена');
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
      const stats = [
        `банков: ${(parsed.data.banks || []).length}`,
        `счетов: ${(parsed.data.accounts || []).length}`,
        `операций: ${(parsed.data.transactions || []).length}`
      ].join(', ');

      confirmModal({
        title: isReplace ? 'Заменить данные из файла?' : 'Объединить данные из файла?',
        message: isReplace
          ? 'Все текущие банки, счета, операции и история на устройстве будут полностью заменены данными из выбранного JSON-файла.'
          : 'Записи из файла будут объединены с текущими по ID. При совпадении сохранится более свежая версия.',
        details: `Файл «${file.name}» (${stats})`,
        confirmLabel: isReplace ? 'Заменить' : 'Объединить',
        danger: isReplace,
        onConfirm: () => {
          data = isReplace ? { ...blank(), ...parsed.data } : mergeData(data, parsed.data);
          persist();
          toast('Импорт завершён');
        }
      });
    } catch (e) {
      toast(e.message || 'Не удалось импортировать файл');
    }
  };
  input.click();
}

function eventRecords() {
  const now = today(),
    limit = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    out = [];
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

function render() {
  if (!data) return;
  const app = $('#app');
  const titles = {
    dashboard: 'Обзор',
    accounts: 'Счета и вклады',
    banks: 'Банки',
    history: 'История операций',
    calendar: 'Календарь',
    settings: 'Настройки'
  };
  const views = {
    dashboard,
    accounts: accountsView,
    banks: banksView,
    history: historyView,
    calendar: calendarView,
    settings: settingsView
  };

  const nowDate = new Date();
  const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'long' }).format(nowDate);
  const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(nowDate);
  const todayFormatted = `${weekday[0].toUpperCase()}${weekday.slice(1)}, ${dayMonth}`;

  const sidebarNavHTML = nav
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${page === id ? 'active' : ''}">
        <span class="navicon">${icon}</span>
        ${label}
      </button>
    `)
    .join('');

  const mobileNavHTML = nav
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${page === id ? 'active' : ''}">
        <span class="m-icon">${icon}</span>
        <span class="m-label">${label}</span>
      </button>
    `)
    .join('');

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

        <div class="sidebar-foot">
          Локальное хранилище · v1.2.0<br>
          Данные остаются на устройстве
        </div>
      </aside>

      <main class="main">
        <header class="topbar">
          <div class="topbar-title-group">
            <h1>${titles[page]}</h1>
            <div class="topbar-date">
              <span class="topbar-date-dot" aria-hidden="true"></span>
              <span>${todayFormatted}</span>
            </div>
          </div>
        </header>

        <section class="content">
          ${(views[page] || dashboard)()}
        </section>
      </main>
    </div>

    <nav class="mobile-nav" aria-label="Навигация">
      <div class="mobile-nav-pill">${mobileNavHTML}</div>
    </nav>

    ${modalStack.length ? modalStack[modalStack.length - 1].html : ''}
  `;

  wire();
}

function dashboard() {
  const accounts = activeAccounts();
  const sortedByBiggest = [...accounts].sort(
    (a, b) => accountCalc(b).currentBalance - accountCalc(a).currentBalance
  );

  const mask = str => (hideBalances ? '••••••' : str);
  const currentYear = new Date().getFullYear();

  const totals = {};
  accounts.forEach(a => {
    totals[a.currency] = (totals[a.currency] || 0) + accountCalc(a).currentBalance;
  });
  const currencies = Object.entries(totals);
  const primaryCurrency = totals[data.settings.currency] !== undefined
    ? data.settings.currency
    : (currencies[0]?.[0] || data.settings.currency || 'RUB');
  const primaryTotal = totals[primaryCurrency] || 0;

  const primaryAccounts = accounts.filter(a => a.currency === primaryCurrency);
  const profit = primaryAccounts.reduce((s, a) => s + accountCalc(a).netProfit, 0);
  const taxableInterest = primaryAccounts
    .filter(a => !(a.currency === 'RUB' && Number(a.rate || 0) <= 1))
    .reduce((s, a) => s + accountCalc(a).interest, 0);

  const weightedRate = primaryTotal > 0
    ? primaryAccounts.reduce((s, a) => s + accountCalc(a).currentBalance * Number(a.rate || 0), 0) / primaryTotal
    : 0;
  const monthlyIncome = Math.round((primaryTotal * (weightedRate / 100)) / 12);

  const bankMap = new Map();
  for (const a of primaryAccounts) {
    const bId = a.bankId || 'none';
    const bObj = data.banks.find(b => b.id === bId);
    const calc = accountCalc(a);
    const cur = bankMap.get(bId) || {
      id: bId,
      name: bObj?.name || 'Без банка',
      color: bObj?.color || '#3390ec',
      sum: 0,
      finalSum: 0
    };
    cur.sum += calc.currentBalance;
    cur.finalSum += calc.finalBalance;
    bankMap.set(bId, cur);
  }
  const bankStats = [...bankMap.values()].sort((a, b) => b.sum - a.sum);

  const typeStats = Object.entries(TYPE_NAMES)
    .map(([key, label]) => ({
      key,
      label: key === 'deposit' ? 'Вклады' : key === 'savings' ? 'Накопительные счета' : key === 'current' ? 'Текущие счета' : 'Карты',
      sum: primaryAccounts
        .filter(a => a.type === key)
        .reduce((s, a) => s + accountCalc(a).currentBalance, 0)
    }))
    .filter(x => x.sum > 0)
    .sort((a, b) => b.sum - a.sum);

  const taxLimit = activeTaxLimit(currentYear);
  const cbrPeakRate = CBR_MAX_RATES[currentYear] ?? CBR_MAX_RATES[2026];
  const taxPct = taxLimit > 0 ? Math.min(100, Math.round((taxableInterest / taxLimit) * 100)) : 0;
  const taxRemaining = Math.max(0, taxLimit - taxableInterest);
  const estimatedTax = Math.round(Math.max(0, taxableInterest - taxLimit) * 0.13);

  const events = eventRecords();
  const last = data.settings.lastBackupAt;
  const days = last ? Math.floor((Date.now() - new Date(last)) / 86400000) : null;

  return `
    <div class="hero-wallet">
      <div class="hero-top">
        <div>
          <div class="hero-label">Общий капитал · ${primaryCurrency}</div>
          <div class="hero-balance">${mask(money(primaryTotal, primaryCurrency))}</div>
        </div>
        <button type="button" class="hero-eye" data-action="toggle-hide" aria-label="${hideBalances ? 'Показать суммы' : 'Скрыть суммы'}" title="${hideBalances ? 'Показать суммы' : 'Скрыть суммы'}">
          ${hideBalances
            ? `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`
            : `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`}
        </button>
      </div>

      ${currencies.length > 1 ? `
        <div class="hero-currencies">
          ${currencies.filter(([c]) => c !== primaryCurrency).map(([c, v]) => `
            <span class="hero-curr-pill">${c}: <b>${mask(money(v, c))}</b></span>
          `).join('')}
        </div>
      ` : ''}

      <div class="hero-metrics">
        <div class="hero-metric">
          <span>Доход по ставкам</span>
          <strong>+${mask(money(profit, primaryCurrency))}</strong>
        </div>
        <div class="hero-metric">
          <span>В месяц (~)</span>
          <strong>+${mask(money(monthlyIncome, primaryCurrency))}</strong>
        </div>
        <div class="hero-metric">
          <span>Средняя ставка</span>
          <strong>${weightedRate.toFixed(2)}%</strong>
        </div>
      </div>

      <div class="hero-actions">
        <button type="button" data-action="add-account">
          <span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></span>
          Вклад
        </button>
        <button type="button" data-action="quick-deposit">
          <span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg></span>
          Пополнить
        </button>
        <button type="button" data-action="add-bank">
          <span>${navIcons.banks}</span>
          Банк
        </button>
        <button type="button" data-action="export">
          <span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 8 4-4 4 4"/><path d="M11 4v11"/><path d="m17 16-4 4-4-4"/><path d="M13 20V9"/></svg></span>
          Бэкап
        </button>
      </div>
    </div>

    ${(!last || days > 7) ? `
      <div class="notice">
        <span>ⓘ ${last ? `Последняя резервная копия была ${days} дн. назад` : 'Вы ещё не создавали резервную копию'}.</span>
        <button data-action="export" class="primary">Сделать бэкап</button>
      </div>
    ` : ''}

    ${primaryAccounts.length ? `
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
        <div class="card">
          <div class="section-head">
            <div>
              <h2>Банки и страховка АСВ</h2>
              <p>Лимит страхования 1 400 000 ₽ на один банк</p>
            </div>
            <button data-page="banks" class="ghost">Банки</button>
          </div>
          <div class="stacked-bar">
            ${bankStats.map(b => {
              const pct = primaryTotal > 0 ? (b.sum / primaryTotal) * 100 : 0;
              return `<span style="width:${pct.toFixed(2)}%;background:${esc(b.color)}" title="${esc(b.name)}: ${pct.toFixed(1)}%"></span>`;
            }).join('')}
          </div>
          <div class="legend-list" style="gap:14px">
            ${bankStats.map(b => {
              const pct = primaryTotal > 0 ? Math.round((b.sum / primaryTotal) * 100) : 0;
              const isNamedBank = b.id !== 'none' && primaryCurrency === 'RUB';
              const asvPct = Math.min(100, Math.round((b.sum / ASV_INSURANCE_LIMIT) * 100));
              const asvLeft = ASV_INSURANCE_LIMIT - b.sum;
              return `
                <div>
                  <div class="legend-row">
                    <span class="color-dot" style="background:${esc(b.color)}"></span>
                    <span class="legend-name">${esc(b.name)}</span>
                    <span class="muted small">${pct}%</span>
                    <b>${mask(money(b.sum, primaryCurrency))}</b>
                  </div>
                  ${isNamedBank ? `
                    <div style="margin-top:6px;padding-left:21px">
                      <div class="row-between small" style="margin-bottom:4px">
                        <span class="muted">${asvLeft >= 0 ? 'До лимита АСВ 1,4 млн ₽' : 'Превышение лимита АСВ'}</span>
                        <span class="${asvLeft < 0 ? 'negative' : 'muted'}">
                          ${asvLeft >= 0 ? `осталось ${mask(money(asvLeft, 'RUB'))}` : `+${mask(money(Math.abs(asvLeft), 'RUB'))}`}
                        </span>
                      </div>
                      <div class="progress" style="height:5px">
                        <span style="width:${asvPct}%;background:${asvLeft < 0 ? 'var(--red)' : asvPct > 85 ? 'var(--yellow)' : 'var(--green)'}"></span>
                      </div>
                    </div>
                  ` : ''}
                </div>`;
            }).join('')}
          </div>
        </div>

        <div class="card">
          <div class="section-head">
            <div>
              <h2>Структура и налог (${currentYear})</h2>
              <p>Лимит: 1 млн ₽ × ${cbrPeakRate}% (пик ЦБ) = ${money(taxLimit, 'RUB')}</p>
            </div>
          </div>
          <div class="type-bars">
            ${typeStats.map(t => {
              const pct = primaryTotal > 0 ? Math.round((t.sum / primaryTotal) * 100) : 0;
              return `
                <div class="type-row">
                  <div class="row-between small">
                    <span><b>${t.label}</b> · ${pct}%</span>
                    <span>${mask(money(t.sum, primaryCurrency))}</span>
                  </div>
                  <div class="progress"><span style="width:${pct}%"></span></div>
                </div>`;
            }).join('')}
          </div>
          ${primaryCurrency === 'RUB' && taxLimit > 0 ? `
            <div class="tax-box">
              <div class="row-between small">
                <span class="muted">Проценты за год / необлагаемый лимит</span>
                <b>${mask(money(taxableInterest, 'RUB'))} / ${money(taxLimit, 'RUB')}</b>
              </div>
              <div class="progress" style="margin-top:7px">
                <span style="width:${taxPct}%;background:${taxableInterest > taxLimit ? 'var(--red)' : taxPct > 75 ? 'var(--yellow)' : 'var(--green)'}"></span>
              </div>
              <div class="row-between small" style="margin-top:7px;margin-bottom:0">
                ${taxableInterest > taxLimit
                  ? `<span class="negative">Налог 13% с превышения: ~${mask(money(estimatedTax, 'RUB'))}</span><span class="muted">уплата до 01.12.${currentYear + 1}</span>`
                  : `<span class="muted">До налога ещё: ${mask(money(taxRemaining, 'RUB'))}</span><span class="muted">ставка ≤ 1% не облагается</span>`}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    ` : ''}

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div class="card">
        <div class="section-head">
          <div>
            <h2>Ближайшие события</h2>
            <p>На следующие 30 дней</p>
          </div>
          <button data-page="calendar" class="ghost">Все</button>
        </div>
        ${events.length ? `
          <div class="event-list">
            ${events.slice(0, 6).map(e => {
              const d = daysTo(e.date);
              const badgeClass = d === 0 ? 'red' : d <= 7 ? 'yellow' : '';
              return `
                <div class="event" data-account="${e.account.id}" style="cursor:pointer">
                  <span class="event-dot"></span>
                  <div class="event-main">
                    <strong>${esc(e.title)}</strong>
                    <small>${esc(bankName(e.account.bankId))} · ${formatDate(e.date)}</small>
                  </div>
                  <span class="pill ${badgeClass}">${d === 0 ? 'Сегодня' : `${d} дн.`}</span>
                </div>`;
            }).join('')}
          </div>
        ` : `
          <div class="empty">
            <div class="emoji">◷</div>
            <strong>Ближайших событий нет</strong>
            <span>Укажите даты окончания или выплаты процентов в счетах</span>
          </div>
        `}
      </div>

      <div class="card">
        <div class="section-head">
          <div>
            <h2>Активные счета (${sortedByBiggest.length})</h2>
            <p>Отсортировано по сумме вклада</p>
          </div>
          <button data-page="accounts" class="ghost">Все</button>
        </div>
        ${sortedByBiggest.length ? sortedByBiggest.slice(0, 6).map(a => {
          const c = accountCalc(a);
          const color = data.banks.find(b => b.id === a.bankId)?.color || 'var(--accent)';
          return `
            <div class="event" data-account="${a.id}" style="cursor:pointer">
              <span class="event-dot" style="background:${esc(color)}"></span>
              <div class="event-main">
                <strong>${esc(a.name)}</strong>
                <small>${esc(bankName(a.bankId))} · ${Number(a.rate || 0).toFixed(2)}%${a.endDate ? ` · до ${formatDate(a.endDate)}` : ''}</small>
              </div>
              <div class="event-right">
                <b>${mask(money(c.currentBalance, a.currency))}</b>
                <div class="positive small">+${mask(money(c.netProfit, a.currency))}</div>
              </div>
            </div>`;
        }).join('') : `
          <div class="empty">
            <div class="emoji">▤</div>
            <strong>Пока нет счетов</strong>
            <span>Добавьте первый вклад или накопительный счёт</span>
            <p><button class="primary" data-action="add-account">Добавить первый</button></p>
          </div>
        `}
      </div>
    </div>`;
}

function accountsView() {
  const mask = str => (hideBalances ? '••••••' : str);
  let arr = data.accounts
    .filter(a => filterType === 'all' || a.type === filterType)
    .filter(a => {
      const s = searchTerm.toLowerCase();
      return !s || [a.name, a.comment, bankName(a.bankId), ...(a.tags || [])].join(' ').toLowerCase().includes(s);
    });

  if (sortBy === 'balanceDesc') {
    arr.sort((a, b) => accountCalc(b).currentBalance - accountCalc(a).currentBalance);
  } else if (sortBy === 'rateDesc') {
    arr.sort((a, b) => Number(b.rate || 0) - Number(a.rate || 0));
  } else if (sortBy === 'durationAsc') {
    arr.sort((a, b) => (accountDurationDays(a) ?? Number.MAX_SAFE_INTEGER) - (accountDurationDays(b) ?? Number.MAX_SAFE_INTEGER));
  } else if (sortBy === 'durationDesc') {
    arr.sort((a, b) => (accountDurationDays(b) ?? -1) - (accountDurationDays(a) ?? -1));
  } else {
    arr.sort((a, b) => String(a[sortBy] || '9999').localeCompare(String(b[sortBy] || '9999')));
  }

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Счета и вклады</h2>
          <p>${arr.length} ${arr.length === 1 ? 'счёт' : arr.length < 5 ? 'счёта' : 'счетов'}</p>
        </div>
        <button class="primary" data-action="add-account">＋ Новый счёт</button>
      </div>

      <div class="toolbar" style="margin-bottom:16px">
        <input id="search" placeholder="Поиск по названию, банку или тегу…" value="${esc(searchTerm)}">
        <select id="type-filter">
          <option value="all">Все типы</option>
          ${Object.entries(TYPE_NAMES).map(([v, n]) => `<option value="${v}" ${filterType === v ? 'selected' : ''}>${n}</option>`).join('')}
        </select>
        <select id="sort">
          <option value="balanceDesc" ${sortBy === 'balanceDesc' ? 'selected' : ''}>По сумме (крупные)</option>
          <option value="rateDesc" ${sortBy === 'rateDesc' ? 'selected' : ''}>По ставке (%)</option>
          <option value="durationAsc" ${sortBy === 'durationAsc' ? 'selected' : ''}>По длительности (короче)</option>
          <option value="durationDesc" ${sortBy === 'durationDesc' ? 'selected' : ''}>По длительности (длиннее)</option>
          <option value="endDate" ${sortBy === 'endDate' ? 'selected' : ''}>По окончанию</option>
          <option value="name" ${sortBy === 'name' ? 'selected' : ''}>По названию</option>
        </select>
      </div>

      ${arr.length ? `
        <div class="acc-cards-grid">
          ${arr.map(a => accountCardItem(a, mask)).join('')}
        </div>
      ` : `
        <div class="empty">
          <div class="emoji">▤</div>
          <strong>Пока нет вкладов и счетов</strong>
          <span>Добавьте первый продукт, чтобы начать учёт.</span>
          <p><button class="primary" data-action="add-account">Добавить первый</button></p>
        </div>
      `}
    </div>
  `;
}

function accountCardItem(a, mask, calendarEvent = null) {
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const bankColor = bankObj?.color || '#3390ec';
  const badge = accountRemainingBadge(a, calendarEvent?.date || null);
  const termText = formatTermText(a);

  return `
    <article class="acc-card" data-account="${a.id}" style="--bank-accent:${esc(bankColor)}">
      <div class="acc-card-stripe"></div>
      <div class="acc-card-head">
        <div class="acc-card-bank">
          <span class="color-dot" style="background:${esc(bankColor)}"></span>
          <span>${esc(bankName(a.bankId))}</span>
        </div>
        <span class="pill ${badge.cls}">${badge.text}</span>
      </div>

      <div class="acc-card-title">${esc(a.name)}</div>

      <div class="acc-card-money">
        <div class="acc-card-sum">${mask(money(c.currentBalance, a.currency))}</div>
        <div class="acc-card-rate">${Number(a.rate || 0).toFixed(2)}%</div>
      </div>

      <div class="acc-card-term">${esc(termText)}</div>

      <div class="acc-card-meta">
        <span>Доход: <b class="positive">+${mask(money(c.netProfit, a.currency))}</b></span>
        <span>${calendarEvent ? `${esc(calendarEvent.typeLabel)} · ${formatDate(calendarEvent.date)}` : (a.endDate ? `До ${formatDate(a.endDate)}` : 'Без срока')}</span>
      </div>

      ${(a.tags && a.tags.length) ? `
        <div class="acc-card-tags">
          ${a.tags.slice(0, 4).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}
        </div>
      ` : ''}

      ${calendarEvent ? `
        <div class="acc-card-footer-btn">
          <button type="button" data-calendar-add="${a.id}" data-caltype="${calendarEvent.type}">В календарь (.ics)</button>
        </div>
      ` : ''}
    </article>
  `;
}

function banksView() {
  const mask = str => (hideBalances ? '••••••' : str);
  const banksSorted = [...data.banks].sort((a, b) => {
    const sumA = activeAccounts().filter(x => x.bankId === a.id && x.currency === 'RUB').reduce((s, x) => s + accountCalc(x).currentBalance, 0);
    const sumB = activeAccounts().filter(x => x.bankId === b.id && x.currency === 'RUB').reduce((s, x) => s + accountCalc(x).currentBalance, 0);
    return sumB - sumA;
  });

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Банки и лимит АСВ</h2>
          <p>${data.banks.length} банков · страховка до 1 400 000 ₽ в каждом</p>
        </div>
        <button class="primary" data-action="add-bank">＋ Добавить</button>
      </div>

      ${banksSorted.length ? `
        <div class="bank-cards-grid">
          ${banksSorted.map(b => {
            const allBankAccs = data.accounts.filter(a => a.bankId === b.id);
            const bankAccs = activeAccounts().filter(a => a.bankId === b.id && a.currency === 'RUB');
            const bankTotal = bankAccs.reduce((s, a) => s + accountCalc(a).currentBalance, 0);
            const asvLeft = ASV_INSURANCE_LIMIT - bankTotal;
            const asvPct = Math.min(100, Math.round((bankTotal / ASV_INSURANCE_LIMIT) * 100));
            const color = b.color || '#2563eb';
            const initial = (b.name || 'Б').trim().slice(0, 1).toUpperCase();

            return `
              <article class="bank-card" data-open-bank="${b.id}" style="--bank-accent:${esc(color)}">
                <div class="bank-card-top">
                  <div class="bank-avatar" style="background:${esc(color)}">${esc(initial)}</div>
                  <div class="bank-card-info">
                    <strong>${esc(b.name)}</strong>
                    <small>${allBankAccs.length} ${allBankAccs.length === 1 ? 'счёт' : allBankAccs.length < 5 ? 'счёта' : 'счетов'}${b.comment ? ` · ${esc(b.comment)}` : ''}</small>
                  </div>
                  ${b.url ? `<a class="link-pill" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer" title="${esc(b.url)}">Сайт ↗</a>` : ''}
                </div>

                <div class="bank-card-asv">
                  <div class="row-between">
                    <span class="muted small">Размещено в ₽</span>
                    <b style="font-size:16px">${mask(money(bankTotal, 'RUB'))}</b>
                  </div>
                  <div class="progress" style="height:7px;margin:8px 0">
                    <span style="width:${asvPct}%;background:${asvLeft < 0 ? 'var(--red)' : asvPct > 85 ? 'var(--yellow)' : 'var(--green)'}"></span>
                  </div>
                  <div class="row-between small" style="margin-bottom:0">
                    <span class="muted">Лимит АСВ 1,4 млн ₽</span>
                    <span class="${asvLeft < 0 ? 'negative' : 'positive'}">
                      ${asvLeft >= 0 ? `Свободно: ${mask(money(asvLeft, 'RUB'))}` : `Превышение: +${mask(money(Math.abs(asvLeft), 'RUB'))}`}
                    </span>
                  </div>
                </div>

                <div class="bank-card-actions">
                  <button type="button" data-edit-bank="${b.id}">Изменить</button>
                  <button type="button" class="danger" data-delete-bank="${b.id}">Удалить</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="empty">
          <div class="emoji">▦</div>
          <strong>Пока нет банков</strong>
          <span>Добавьте банк, чтобы привязать к нему вклад и отслеживать лимит АСВ.</span>
          <p><button class="primary" data-action="add-bank">Добавить банк</button></p>
        </div>
      `}
    </div>
  `;
}

function historyView() {
  const rows = data.history;
  return `<div class="card"><div class="section-head"><div><h2>История изменений</h2><p>${rows.length} событий</p></div><button data-action="export-csv">Экспорт CSV</button></div>${rows.length ? `<div class="timeline">${rows.slice(0, 250).map(h => `<div class="timeline-item"><span class="event-dot"></span><div class="event-main"><strong>${esc(({ create: 'Создание', deposit: 'Пополнение', withdraw: 'Снятие', rate: 'Изменение ставки', adjustment: 'Корректировка суммы', close: 'Закрытие', interest: 'Начисление процентов', edit: 'Изменение данных' }[h.type] || h.type))} · ${esc(data.accounts.find(a => a.id === h.accountId)?.name || 'Счёт удалён')}</strong><small>${formatDate(h.date)} · ${esc(h.comment || '')}</small></div><span class="event-date">${h.amountAfter !== undefined ? money(h.amountAfter) : ''}</span></div>`).join('')}</div>` : `<div class="empty"><div class="emoji">◷</div><strong>История пока пуста</strong><span>Здесь появятся операции и изменения счетов.</span></div>`}</div>`;
}

function calendarView() {
  const autoEvents = collectAllCalendarEvents();
  const mask = str => (hideBalances ? '••••••' : str);
  const nowStr = today();

  const [yearStr, monthStr] = calMonth.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;

  const firstDay = new Date(year, monthIdx, 1);
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIdx, 0).getDate();
  const startOffset = (firstDay.getDay() + 6) % 7;

  const monthTitleRaw = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(firstDay);
  const monthTitle = monthTitleRaw[0].toUpperCase() + monthTitleRaw.slice(1);

  const eventsByDate = new Map();
  for (const ev of autoEvents) {
    const arr = eventsByDate.get(ev.date) || [];
    arr.push(ev);
    eventsByDate.set(ev.date, arr);
  }

  const cells = [];
  for (let i = startOffset - 1; i >= 0; i--) {
    cells.push({ day: prevMonthDays - i, date: null, muted: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ day: d, date: iso, muted: false });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: cells.length - (startOffset + daysInMonth) + 1, date: null, muted: true });
  }

  const selectedEvents = eventsByDate.get(calSelectedDate) || [];
  const monthEvents = autoEvents.filter(ev => ev.date.startsWith(calMonth));
  const listToShow = selectedEvents.length ? selectedEvents : monthEvents;
  const listHeading = selectedEvents.length
    ? `События на ${formatDate(calSelectedDate)}`
    : monthEvents.length
      ? `Все события за ${monthTitle.toLowerCase()}`
      : `На ${formatDate(calSelectedDate)} событий нет`;

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Календарь выплат и сроков</h2>
          <p>Нажмите на день, чтобы посмотреть вклады</p>
        </div>
        ${autoEvents.length ? `
          <button type="button" class="primary" data-action="export-ics-all">Экспорт всех (.ics)</button>
        ` : ''}
      </div>

      <div class="cal-nav">
        <div class="cal-month-title">${esc(monthTitle)}</div>
        <div class="cal-nav-btns">
          <button type="button" class="cal-nav-btn" data-cal-nav="prev" aria-label="Предыдущий месяц">‹</button>
          <button type="button" class="ghost" data-cal-nav="today">Сегодня</button>
          <button type="button" class="cal-nav-btn" data-cal-nav="next" aria-label="Следующий месяц">›</button>
        </div>
      </div>

      <div class="cal-weekdays">
        <span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span class="weekend">Сб</span><span class="weekend">Вс</span>
      </div>

      <div class="cal-grid">
        ${cells.map(c => {
          if (c.muted) {
            return `<div class="cal-cell muted-day"><span>${c.day}</span></div>`;
          }
          const dayEvs = eventsByDate.get(c.date) || [];
          const isToday = c.date === nowStr;
          const isSelected = c.date === calSelectedDate;
          return `
            <button type="button" class="cal-cell ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''} ${dayEvs.length ? 'has-events' : ''}" data-cal-date="${c.date}">
              <span class="cal-day-num">${c.day}</span>
              ${dayEvs.length ? `
                <span class="cal-dots">
                  ${dayEvs.slice(0, 3).map(ev => `<i class="cal-dot ${ev.type === 'end_date' ? 'end' : 'int'}"></i>`).join('')}
                </span>
              ` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <div class="cal-legend">
        <span><i class="cal-dot end"></i> Окончание вклада</span>
        <span><i class="cal-dot int"></i> Выплата процентов</span>
      </div>
    </div>

    <div class="card">
      <div class="section-head">
        <div>
          <h2>${esc(listHeading)}</h2>
          <p>${listToShow.length ? `${listToShow.length} ${listToShow.length === 1 ? 'вклад' : listToShow.length < 5 ? 'вклада' : 'вкладов'}` : 'Выберите дату с точкой или добавьте даты в счетах'}</p>
        </div>
      </div>

      ${listToShow.length ? `
        <div class="acc-cards-grid">
          ${listToShow.map(ev => accountCardItem(ev.account, mask, ev)).join('')}
        </div>
      ` : `
        <div class="empty">
          <div class="emoji">◷</div>
          <strong>Событий нет</strong>
          <span>Укажите дату окончания или выплаты процентов в активном вкладе.</span>
        </div>
      `}
    </div>
  `;
}

function settingsView() {
  const s = data.settings;
  const currentYear = new Date().getFullYear();
  const autoLimitRub = getAnnualTaxLimit(currentYear, 0) / 100;
  const rawStored = Number(s.taxLimit || 0);
  const customRub = rawStored === 150000000 ? 0 : rawStored / 100;
  return `<div class="card">
    <div class="section-head">
      <div><h2>Внешний вид и расчёты</h2><p>Налоговый лимит: 1 000 000 ₽ × пик ключевой ставки ЦБ за год (в ${currentYear} г. — ${autoLimitRub.toLocaleString('ru-RU')} ₽)</p></div>
    </div>
    <div class="form-grid">
      <label>Тема интерфейса
        <select id="theme-select">
          <option value="auto" ${s.theme === 'auto' ? 'selected' : ''}>Автоматически</option>
          <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Светлая</option>
          <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Тёмная</option>
        </select>
      </label>
      <label>Валюта по умолчанию
        <select id="currency-select">${['RUB', 'USD', 'EUR', 'GBP', 'CHF', 'CNY'].map(c => `<option ${s.currency === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
      </label>
      <label>Свой налоговый лимит, ₽ (0 — авто по ЦБ: ${autoLimitRub.toLocaleString('ru-RU')} ₽)
        <input id="tax-limit" type="number" min="0" step="1" value="${customRub}">
      </label>
      <label>Автоблокировка (минут, 0 — откл.)
        <input id="lock-timeout" type="number" min="0" max="120" value="${s.security?.autoLock ?? 5}">
      </label>
      <label class="checkline"><input id="ics-details" type="checkbox" ${s.calendar?.includeDetails ? 'checked' : ''}> Включать детали счёта в календарь</label>
      <div class="wide">
        <label>Напоминать о событиях календаря</label>
        <div class="alarm-chips" id="alarm-chips">
          ${[
            [0, 'День в день'],
            [1, 'За 1 день'],
            [3, 'За 3 дня'],
            [7, 'За 7 дней'],
            [14, 'За 14 дней'],
            [30, 'За 30 дней']
          ].map(([d, label]) => {
            const active = (s.calendar?.alarmDays || [14, 7, 1]).includes(d);
            return `<button type="button" class="alarm-chip ${active ? 'active' : ''}" data-alarm-day="${d}">${label}</button>`;
          }).join('')}
        </div>
      </div>
    </div>
    <div class="modal-actions"><button type="button" class="primary" data-action="save-settings">Сохранить настройки</button></div>
  </div>

  <div class="card">
    <div class="section-head">
      <div>
        <h2>Резервные копии и данные</h2>
        <p>JSON включает счета, операции, историю и события календаря</p>
      </div>
    </div>
    <div class="toolbar">
      <button type="button" class="primary" data-action="export">Экспорт JSON</button>
      <button type="button" data-action="import-replace">Импорт · заменить</button>
      <button type="button" data-action="import-merge">Импорт · объединить</button>
      <button type="button" data-action="export-csv">Экспорт CSV</button>
    </div>
    <p class="footer-note">
      Последний бэкап: ${s.lastBackupAt ? formatDate(s.lastBackupAt.slice(0, 10)) : 'не создан'} · Записей в журнале: ${(s.backupLog || []).length}
    </p>
  </div>

  <div class="card">
    <div class="section-head">
      <div>
        <h2>Безопасность и PIN-код</h2>
        <p>Хранилище шифруется AES-GCM-256, ключ выводится из PIN-кода через PBKDF2 (310 000 итераций).</p>
      </div>
    </div>
    <div class="toolbar">
      <button type="button" class="primary" data-action="toggle-biometric">
        ${hasBiometrics() ? 'Отключить Face ID' : 'Включить Face ID'}
      </button>
      <button type="button" data-action="change-password">Сменить PIN-код</button>
      <button type="button" data-action="lock">Заблокировать сейчас</button>
    </div>
    <p class="footer-note">
      PIN-код нельзя восстановить. Face ID (${hasBiometrics() ? 'включён' : 'выключен'}) хранит зашифрованный ключ доступа только на этом устройстве.
    </p>
  </div>

  <div class="card">
    <div class="section-head">
      <div>
        <h2>Уведомления</h2>
        <p>Внутренние напоминания отображаются при открытии приложения.</p>
      </div>
    </div>
    <div class="toolbar">
      <button type="button" data-action="notifications">Разрешить системные уведомления</button>
      <button type="button" class="danger" data-action="reset">Сбросить все данные</button>
    </div>
    <p class="footer-note">Версия 1.2.0 · схема данных 1.</p>
  </div>`;
}

function openModal(title, body, submitLabel = 'Сохранить', onRestore = null) {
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
  render();
}

function closeModal(all = false) {
  if (all) {
    modalStack = [];
    render();
    return;
  }
  modalStack.pop();
  const prev = modalStack[modalStack.length - 1];
  if (prev?.onRestore) {
    modalStack.pop();
    prev.onRestore();
    return;
  }
  render();
}

function confirmModal({ title, message, details = '', confirmLabel = 'Подтвердить', danger = false, onConfirm }) {
  openModal(
    title,
    `
      <p style="margin:0 0 10px;line-height:1.5">${esc(message)}</p>
      ${details ? `<p class="muted small" style="margin:0;line-height:1.45">${esc(details)}</p>` : ''}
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

function bindModalGestures() {
  const sheet = $('#modal-sheet');
  const backdrop = $('#modal-backdrop');
  const handle = $('#modal-handle');
  if (!sheet || !backdrop) return;

  let startY = 0;
  let startTime = 0;
  let currentY = 0;
  let dragging = false;

  const canStartDrag = e => {
    if (window.innerWidth > 720) return false;
    if (e.target.closest('input, textarea, select, button, .rate-wheel')) return false;
    if (handle && handle.contains(e.target)) return true;
    if (e.target.closest('.modal-header')) return true;
    return sheet.scrollTop <= 0;
  };

  sheet.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !canStartDrag(e)) return;
    startY = e.touches[0].clientY;
    startTime = Date.now();
    currentY = 0;
    dragging = true;
    sheet.style.transition = 'none';
  }, { passive: true });

  sheet.addEventListener('touchmove', e => {
    if (!dragging) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0) {
      currentY = 0;
      sheet.style.transform = '';
      return;
    }
    currentY = dy;
    if (e.cancelable) e.preventDefault();
    sheet.style.transform = `translateY(${dy}px)`;
    const opacity = Math.max(0.1, 0.48 * (1 - dy / 420));
    backdrop.style.backgroundColor = `rgba(0, 0, 0, ${opacity.toFixed(3)})`;
  }, { passive: false });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = currentY / elapsed;

    if (currentY > 100 || (currentY > 45 && velocity > 0.45)) {
      sheet.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
      backdrop.style.transition = 'background-color 0.22s ease';
      sheet.style.transform = 'translateY(100%)';
      backdrop.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      setTimeout(() => closeModal(), 200);
    } else {
      sheet.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
      backdrop.style.transition = 'background-color 0.26s ease';
      sheet.style.transform = '';
      backdrop.style.backgroundColor = '';
    }
    currentY = 0;
  };

  sheet.addEventListener('touchend', endDrag);
  sheet.addEventListener('touchcancel', endDrag);
}

function bankForm(id) {
  const b = data.banks.find(x => x.id === id) || {};
  openModal(
    id ? 'Редактировать банк' : 'Новый банк',
    `<div class="form-grid">
      <label class="wide">Название банка<input name="name" required maxlength="80" value="${esc(b.name || '')}"></label>
      <label>Цвет<input name="color" type="color" value="${esc(b.color || '#2563eb')}"></label>
      <label>Ссылка на банк<input name="url" type="text" inputmode="url" placeholder="https://bank.ru" value="${esc(b.url || '')}"></label>
      <label class="wide">Комментарий<textarea name="comment">${esc(b.comment || '')}</textarea></label>
    </div>`
  );
  $('#modal-form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target),
      now = new Date().toISOString(),
      rawUrl = f.get('url').trim(),
      url = safeUrl(rawUrl);
    if (rawUrl && !url) return toast('Введите корректную ссылку');
    const payload = {
      name: f.get('name').trim(),
      color: f.get('color'),
      url,
      comment: f.get('comment'),
      updatedAt: now
    };
    if (id) Object.assign(b, payload);
    else data.banks.push({ id: uid(), ...payload, createdAt: now });
    save();
    closeModal();
    toast('Банк сохранён');
  };
}

function accountForm(id, presetBankId = '') {
  const a = data.accounts.find(x => x.id === id) || {};
  const edit = !!id;
  const defaultType = a.type || 'deposit';
  const defaultBankId = a.bankId || presetBankId || (data.banks[0]?.id || '');
  const defaultRate = Number(a.rate ?? 16);
  const initialMeta = generateAccountMeta(defaultType, defaultBankId, a.endDate || '', defaultRate);
  const initialAmountFormatted = edit ? formatNormalizedDisplay(String(a.initialAmount / 100)) : '';

  const wheelRates = Array.from({ length: 301 }, (_, i) => (i / 10).toFixed(1));

  const body = `<div class="form-grid">
    <label>Тип
      <select name="type">
        ${Object.entries(TYPE_NAMES).map(([v, n]) => `<option value="${v}" ${defaultType === v ? 'selected' : ''}>${n}</option>`).join('')}
      </select>
    </label>
    <label>Банк
      <select name="bankId">
        <option value="">Без банка</option>
        ${data.banks.map(b => `<option value="${b.id}" ${defaultBankId === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
      </select>
    </label>

    <label>Начальная сумма
      <input name="initialAmount" id="amount-input" type="text" inputmode="decimal" required value="${esc(initialAmountFormatted)}" placeholder="100 000">
    </label>
    <label>Валюта
      <select name="currency">
        ${['RUB', 'USD', 'EUR', 'GBP', 'CHF', 'CNY'].map(c => `<option ${(a.currency || data.settings.currency) === c ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
    </label>

    <div class="wide">
      <label>Ставка, % годовых (ввод или крутилка с десятыми)</label>
      <div class="rate-picker-row">
        <button type="button" class="rate-step-btn" id="rate-dec" aria-label="Уменьшить на 0.1%">−0.1</button>
        <input name="rate" id="rate-input" type="text" inputmode="decimal" required value="${esc(String(defaultRate))}" placeholder="16.0">
        <button type="button" class="rate-step-btn" id="rate-inc" aria-label="Увеличить на 0.1%">+0.1</button>
      </div>
      <div class="rate-wheel-wrap">
        <div class="rate-wheel" id="rate-wheel" role="listbox" aria-label="Выбор ставки">
          ${wheelRates.map(r => `<button type="button" class="rate-wheel-item ${Number(r) === Number(defaultRate.toFixed(1)) ? 'active' : ''}" data-wheel-rate="${r}">${r}%</button>`).join('')}
        </div>
      </div>
    </div>

    <label class="wide">Название (заполняется автоматически)
      <input name="name" id="acc-name-input" required value="${esc(edit ? a.name : initialMeta.name)}">
    </label>

    <label>Дата открытия<input name="startDate" type="date" required value="${a.startDate || today()}"></label>
    <label>Дата окончания<input name="endDate" id="end-date-input" type="date" value="${a.endDate || ''}"></label>

    <label>Выплата процентов
      <select name="interestPayment">
        <option value="end" ${(a.interestPayment || 'end') === 'end' ? 'selected' : ''}>В конце срока</option>
        <option value="monthly" ${a.interestPayment === 'monthly' ? 'selected' : ''}>Ежемесячно</option>
        <option value="quarterly" ${a.interestPayment === 'quarterly' ? 'selected' : ''}>Ежеквартально</option>
        <option value="daily" ${a.interestPayment === 'daily' ? 'selected' : ''}>Ежедневно (капитализация)</option>
      </select>
    </label>
    <label>Следующая выплата<input name="nextInterestDate" type="date" value="${a.nextInterestDate || ''}"></label>

    <label class="checkline wide"><input type="checkbox" name="capitalization" ${a.capitalization ? 'checked' : ''}> Капитализация процентов</label>

    <label class="wide">Теги (автоматически, через запятую)
      <input name="tags" id="acc-tags-input" value="${esc(edit ? (a.tags || []).join(', ') : initialMeta.tags)}">
    </label>
    <label class="wide">Ссылка на вклад или кабинет<input name="url" type="text" inputmode="url" placeholder="https://bank.ru/deposits/..." value="${esc(a.url || '')}"></label>
    <label class="wide">Комментарий<textarea name="comment">${esc(a.comment || '')}</textarea></label>
  </div>
  <p class="footer-note">Сумма автоматически очищается от пробелов и символов, запятая заменяется на точку. Налог на проценты (13% свыше лимита ЦБ) считается только в главном меню.</p>`;

  openModal(edit ? 'Редактировать счёт' : 'Добавить счёт или вклад', body);

  const formEl = $('#modal-form');
  const amountInput = $('#amount-input');
  const rateInput = $('#rate-input');
  const rateWheel = $('#rate-wheel');
  const nameInput = $('#acc-name-input');
  const tagsInput = $('#acc-tags-input');
  const typeSelect = formEl.elements.type;
  const bankSelect = formEl.elements.bankId;
  const endDateInput = $('#end-date-input');

  let nameTouched = edit;
  let tagsTouched = edit;

  nameInput.addEventListener('input', () => { nameTouched = true; });
  tagsInput.addEventListener('input', () => { tagsTouched = true; });

  const syncAutoMeta = () => {
    const meta = generateAccountMeta(typeSelect.value, bankSelect.value, endDateInput.value, normalizeRateString(rateInput.value));
    if (!nameTouched) nameInput.value = meta.name;
    if (!tagsTouched) tagsInput.value = meta.tags;
  };

  typeSelect.addEventListener('change', syncAutoMeta);
  bankSelect.addEventListener('change', syncAutoMeta);
  endDateInput.addEventListener('change', syncAutoMeta);

  amountInput.addEventListener('input', () => {
    amountInput.value = formatNormalizedDisplay(amountInput.value);
  });

  const syncWheelToRate = (rateNum, smooth = true) => {
    const rounded = Math.round(rateNum * 10) / 10;
    let activeItem = null;
    $$('.rate-wheel-item', rateWheel).forEach(btn => {
      const isMatch = Math.abs(Number(btn.dataset.wheelRate) - rounded) < 0.01;
      btn.classList.toggle('active', isMatch);
      if (isMatch) activeItem = btn;
    });
    if (activeItem) {
      const targetScroll = activeItem.offsetLeft - rateWheel.clientWidth / 2 + activeItem.offsetWidth / 2;
      rateWheel.scrollTo({ left: Math.max(0, targetScroll), behavior: smooth ? 'smooth' : 'auto' });
    }
  };

  setTimeout(() => syncWheelToRate(defaultRate, false), 40);

  rateInput.addEventListener('input', () => {
    rateInput.value = normalizeRateString(rateInput.value);
    const num = Number(rateInput.value);
    if (Number.isFinite(num)) syncWheelToRate(num, true);
    syncAutoMeta();
  });

  $('#rate-dec').onclick = () => {
    const cur = Number(normalizeRateString(rateInput.value)) || 0;
    const next = Math.max(0, Math.round((cur - 0.1) * 10) / 10);
    rateInput.value = next.toFixed(1);
    syncWheelToRate(next, true);
    syncAutoMeta();
  };

  $('#rate-inc').onclick = () => {
    const cur = Number(normalizeRateString(rateInput.value)) || 0;
    const next = Math.min(100, Math.round((cur + 0.1) * 10) / 10);
    rateInput.value = next.toFixed(1);
    syncWheelToRate(next, true);
    syncAutoMeta();
  };

  $$('.rate-wheel-item', rateWheel).forEach(btn => {
    btn.onclick = () => {
      rateInput.value = btn.dataset.wheelRate;
      syncWheelToRate(Number(btn.dataset.wheelRate), true);
      syncAutoMeta();
    };
  });

  formEl.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target),
      start = f.get('startDate'),
      end = f.get('endDate'),
      rate = Number(normalizeRateString(f.get('rate'))),
      amount = parseNormalizedNumber(f.get('initialAmount')),
      rawUrl = f.get('url').trim(),
      url = safeUrl(rawUrl);

    if (!f.get('currency')) return toast('Выберите валюту');
    if (rawUrl && !url) return toast('Введите корректную ссылку');
    if (!(amount > 0)) return toast('Сумма должна быть больше нуля');
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) return toast('Ставка должна быть от 0 до 100%');
    if (end && end < start) return toast('Дата окончания не может быть раньше даты открытия');

    const now = new Date().toISOString(),
      before = edit ? accountCalc(a).currentBalance : 0,
      obj = {
        ...(edit ? a : {}),
        id: a.id || uid(),
        type: f.get('type'),
        bankId: f.get('bankId'),
        name: f.get('name').trim(),
        url,
        initialAmount: Math.round(amount * 100),
        currency: f.get('currency'),
        rate,
        startDate: start,
        endDate: end || null,
        nextInterestDate: f.get('nextInterestDate') || null,
        interestPayment: f.get('interestPayment'),
        capitalization: f.has('capitalization'),
        tags: f.get('tags').split(',').map(x => x.trim()).filter(Boolean),
        comment: f.get('comment'),
        status: a.status || 'active',
        rateHistory: a.rateHistory || [{ date: start, rate }],
        createdAt: a.createdAt || now,
        updatedAt: now
      };
    if (edit) {
      const ix = data.accounts.findIndex(x => x.id === id);
      data.accounts[ix] = obj;
      log(id, 'edit', before, accountCalc(obj).currentBalance, 'Изменены параметры счёта');
      markCalendarOutdated(id);
    } else {
      data.accounts.push(obj);
      log(obj.id, 'create', 0, obj.initialAmount, 'Создан счёт');
    }
    save();
    closeModal();
    toast('Счёт сохранён');
  };
}

function markCalendarOutdated(accountId) {
  for (const e of data.calendarEvents.filter(x => x.accountId === accountId && x.status === 'active')) {
    const a = data.accounts.find(x => x.id === accountId),
      date = e.type === 'end_date' ? a?.endDate : a?.nextInterestDate;
    if (date !== e.date) e.status = 'outdated';
  }
}

function transactionForm(id, type) {
  const a = data.accounts.find(x => x.id === id);
  if (!a) return;
  const labels = { deposit: 'Пополнение', withdraw: 'Снятие', adjustment: 'Корректировка остатка', rate: 'Изменить ставку' };
  const isRate = type === 'rate',
    isAdj = type === 'adjustment';
  openModal(
    labels[type],
    `<div class="form-grid"><label>Дата<input name="date" type="date" value="${today()}" required></label><label>${isRate ? 'Новая ставка, %' : 'Сумма'}<input id="tx-amount-input" name="amount" type="text" inputmode="decimal" placeholder="${isRate ? '16.5' : '50 000'}" required></label><label class="wide">Комментарий${isAdj ? ' (обязательно)' : ''}<textarea name="comment" ${isAdj ? 'required' : ''}></textarea></label></div>`
  );

  const txAmountInput = $('#tx-amount-input');
  txAmountInput.addEventListener('input', () => {
    txAmountInput.value = isRate
      ? normalizeRateString(txAmountInput.value)
      : formatNormalizedDisplay(txAmountInput.value);
  });

  $('#modal-form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target),
      date = f.get('date'),
      v = isRate ? Number(normalizeRateString(f.get('amount'))) : parseNormalizedNumber(f.get('amount')),
      comment = f.get('comment').trim();
    if (date < a.startDate) return toast('Дата операции не может быть раньше даты открытия');
    if (!Number.isFinite(v) || v < 0 || (type !== 'rate' && v <= 0)) return toast('Введите корректную сумму или ставку');
    if (type === 'rate') {
      if (v > 100) return toast('Ставка должна быть от 0 до 100%');
      a.rate = v;
      a.rateHistory ??= [];
      a.rateHistory.push({ date, rate: v });
      log(id, 'rate', a.rateHistory.at(-2)?.rate || 0, v, comment || 'Изменена ставка');
    } else {
      const before = accountCalc(a).currentBalance,
        tx = { id: uid(), accountId: id, date, type, amount: Math.round(v * 100), comment, createdAt: new Date().toISOString() };
      if (isAdj) {
        tx.amount = Math.round(v * 100);
        tx.type = 'adjustment';
        tx.amountBefore = before;
        tx.amountAfter = tx.amount;
      } else data.transactions.push(tx);
      const after = accountCalc(a).currentBalance;
      log(id, type, before, after, comment || labels[type]);
    }
    a.updatedAt = new Date().toISOString();
    markCalendarOutdated(id);
    save();
    closeModal();
    toast('Операция сохранена');
  };
}

function detailView(id) {
  const a = data.accounts.find(x => x.id === id);
  if (!a) return;
  const c = accountCalc(a),
    tx = data.transactions.filter(t => t.accountId === id).sort((x, y) => y.date.localeCompare(x.date)),
    hist = data.history.filter(h => h.accountId === id),
    bankObj = data.banks.find(b => b.id === a.bankId),
    linkUrl = a.url || bankObj?.url || '',
    linkLabel = a.url ? 'Открыть вклад ↗' : (bankObj?.url ? `Сайт банка (${esc(bankObj.name)}) ↗` : '');
  openModal(
    esc(a.name),
    `<div class="detail-grid"><div class="detail-box"><small>Текущий остаток</small><strong>${money(c.currentBalance, a.currency)}</strong></div><div class="detail-box"><small>Начисленные проценты</small><strong class="positive">${money(c.interest, a.currency)}</strong></div><div class="detail-box"><small>Сумма к окончанию</small><strong>${money(c.finalBalance, a.currency)}</strong></div><div class="detail-box"><small>Эффективная ставка</small><strong>${c.effectiveRate.toFixed(2)}%</strong></div></div><p><b>${esc(bankName(a.bankId))}</b> · ${esc(TYPE_NAMES[a.type] || a.type)} · ${Number(a.rate).toFixed(2)}% годовых</p><p class="muted small">${esc(formatTermText(a))} · ${a.capitalization ? 'Капитализация' : 'Без капитализации'}</p>${linkUrl ? `<p><a class="link-pill" href="${esc(linkUrl)}" target="_blank" rel="noopener noreferrer">${linkLabel}</a></p>` : ''}<div class="account-actions"><button type="button" data-tx="${id}" data-txtype="deposit">Пополнить</button><button type="button" data-tx="${id}" data-txtype="withdraw">Снять</button><button type="button" data-tx="${id}" data-txtype="adjustment">Корректировка</button><button type="button" data-tx="${id}" data-txtype="rate">Изменить ставку</button><button type="button" data-calendar-add="${id}" data-caltype="end_date">В календарь · окончание</button>${a.nextInterestDate ? `<button type="button" data-calendar-add="${id}" data-caltype="interest_payment">В календарь · проценты</button>` : ''}</div><hr style="border:0;border-top:1px solid var(--border);margin:18px 0"><h3>Транзакции</h3>${tx.length ? tx.map(t => `<div class="event"><div class="event-main"><strong>${esc(t.type)} · ${formatDate(t.date)}</strong><small>${esc(t.comment || '')}</small></div><b>${money(t.amount, a.currency)}</b></div>`).join('') : '<p class="muted">Операций пока нет</p>'}<h3>История изменений</h3>${hist.slice(0, 10).map(h => `<div class="event"><div class="event-main"><strong>${esc(h.type)} · ${formatDate(h.date)}</strong><small>${esc(h.comment || '')}</small></div></div>`).join('') || '<p class="muted">История пока пуста</p>'}<div class="account-actions" style="margin-top:18px"><button type="button" data-edit-account="${id}">Редактировать</button><button type="button" data-action="${a.status === 'archived' ? 'restore' : 'archive'}" data-id="${id}">${a.status === 'archived' ? 'Восстановить' : 'Архивировать'}</button><button type="button" data-action="close-account" data-id="${id}">Закрыть</button></div>`,
    'Закрыть окно',
    () => detailView(id)
  );
  $('#modal-form').onsubmit = e => {
    e.preventDefault();
    closeModal();
  };
}

function bankAccountsModal(bankId) {
  const b = data.banks.find(x => x.id === bankId);
  if (!b) return;

  const mask = str => (hideBalances ? '••••••' : str);
  const bankAccs = data.accounts
    .filter(a => a.bankId === bankId)
    .sort((a, b) => accountCalc(b).currentBalance - accountCalc(a).currentBalance);

  const rubActive = bankAccs.filter(a => a.status === 'active' && a.currency === 'RUB');
  const rubTotal = rubActive.reduce((s, a) => s + accountCalc(a).currentBalance, 0);

  openModal(
    esc(b.name),
    `
      <div class="detail-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        <div class="detail-box">
          <small>Всего продуктов</small>
          <strong>${bankAccs.length}</strong>
        </div>
        <div class="detail-box">
          <small>Активно в ₽</small>
          <strong>${mask(money(rubTotal, 'RUB'))}</strong>
        </div>
      </div>

      ${bankAccs.length ? `
        <div class="acc-cards-grid">
          ${bankAccs.map(a => accountCardItem(a, mask)).join('')}
        </div>
      ` : `
        <div class="empty" style="padding:28px 14px">
          <div class="emoji">▤</div>
          <strong>В этом банке пока нет вкладов</strong>
          <span>Добавьте первый вклад или счёт для банка «${esc(b.name)}».</span>
        </div>
      `}
    `,
    '＋ Добавить вклад',
    () => bankAccountsModal(bankId)
  );
  $('#modal-form').onsubmit = e => {
    e.preventDefault();
    accountForm(null, bankId);
  };
}

function calendarExport(accountId, type, updateId = null, cancel = false) {
  const a = data.accounts.find(x => x.id === accountId),
    old = updateId ? data.calendarEvents.find(x => x.id === updateId) : null;
  if (!a && !old) return;
  const date = cancel ? old?.date : (type === 'end_date' ? a?.endDate : a?.nextInterestDate) || old?.date;
  if (!date) return toast('Для этого события не указана дата');
  const uidValue = old?.uid || `${accountId}-${type}-${uid()}`,
    seq = old ? (old.sequence || 0) + 1 : 0,
    details = data.settings.calendar?.includeDetails,
    title = old?.title || (type === 'end_date' ? 'Окончание срока вклада' : 'Выплата процентов');
  const content = makeICS({
    uid: uidValue,
    title: details ? `${title}: ${a?.name || ''} (${bankName(a?.bankId)})` : title,
    date,
    description: details ? `Сумма: ${money(accountCalc(a).currentBalance, a.currency)}; ставка: ${a.rate}%` : '',
    alarmDays: data.settings.calendar?.alarmDays || [14, 7, 1],
    sequence: seq,
    cancelled: cancel
  });
  downloadICS(content, `${type}-${date}.ics`);
  if (old) {
    old.sequence = seq;
    old.status = cancel ? 'deleted' : 'active';
    old.date = date;
    old.icsContent = content;
    old.exportedAt = new Date().toISOString();
  } else {
    data.calendarEvents.push({
      id: uid(),
      accountId,
      type,
      title,
      date,
      alarmDays: data.settings.calendar?.alarmDays || [14, 7, 1],
      uid: uidValue,
      icsContent: content,
      sequence: seq,
      status: 'active',
      exportedAt: new Date().toISOString()
    });
  }
  save();
  render();
  toast(cancel ? 'Файл отмены создан' : 'Файл .ics создан — откройте его для импорта в календарь');
}

function exportICSAll() {
  const items = collectAllCalendarEvents();
  if (!items.length) return toast('Нет событий с указанными датами');
  let combined = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Capital Tracker//RU\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n';
  for (const x of items) {
    const content = makeICS({
      uid: x.uid,
      title: x.title,
      date: x.date,
      description: `${x.typeLabel} · Сумма: ${x.amountText} · Ставка: ${x.rate}%`,
      alarmDays: data.settings.calendar?.alarmDays || [14, 7, 1]
    });
    combined += content.split('\r\n').slice(5, -2).join('\r\n') + '\r\n';
  }
  combined += 'END:VCALENDAR\r\n';
  downloadICS(combined, `capital-calendar-${today()}.ics`);
  toast(`Экспортировано событий: ${items.length}`);
}

function exportCSV() {
  const rows = [['Название', 'Банк', 'Тип', 'Сумма', 'Валюта', 'Ставка', 'Дата открытия', 'Дата окончания', 'Ожидаемая прибыль', 'Статус']];
  for (const a of data.accounts) {
    const c = accountCalc(a);
    rows.push([a.name, bankName(a.bankId), a.type, (c.currentBalance / 100).toFixed(2), a.currency, a.rate, a.startDate, a.endDate || '', (c.netProfit / 100).toFixed(2), a.status]);
  }
  const csv = '\ufeff' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n'),
    blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = `capital-${today()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/* =========================================================
   Банковская цифровая клавиатура PIN-кода (вход и создание)
   ========================================================= */
const KEYPAD_KEYS = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']
];

function renderKeypadHTML({ showBio = false } = {}) {
  const bioBtn = showBio
    ? `<button type="button" class="pin-key fn bio" data-pin-bio aria-label="Face ID" title="Войти по Face ID">
         <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
           <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
           <path d="M9 9v1.5M15 9v1.5M12 9v3.5h-1M9 15.5c.8.8 1.9 1.2 3 1.2s2.2-.4 3-1.2"/>
         </svg>
       </button>`
    : `<div class="pin-key empty"></div>`;

  return `
    <div class="pin-keypad">
      ${KEYPAD_KEYS.map(([d, sub]) => `
        <button type="button" class="pin-key" data-pin-digit="${d}">
          <span>${d}</span>
          ${sub ? `<sub>${sub}</sub>` : ''}
        </button>
      `).join('')}
      ${bioBtn}
      <button type="button" class="pin-key" data-pin-digit="0"><span>0</span></button>
      <button type="button" class="pin-key fn" data-pin-del aria-label="Стереть">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"/>
          <path d="m18 9-6 6M12 9l6 6"/>
        </svg>
      </button>
    </div>
  `;
}

function detachLockKeys() {
  if (lockKeyHandler) {
    document.removeEventListener('keydown', lockKeyHandler);
    lockKeyHandler = null;
  }
}

function setup() {
  detachLockKeys();
  const app = $('#app');
  if (hasVault()) {
    lockScreen(true);
    return;
  }

  let step = 1; // 1 — придумать PIN, 2 — повторить PIN
  let firstPin = '';
  let currentPin = '';
  const maxLen = 6;

  // Рисуем DOM экрана ОДИН раз
  app.innerHTML = `
    <div class="lock-screen">
      <div class="lock-card">
        <div class="brandmark">${appLogoSVG}</div>
        <h1 id="setup-title">Придумайте PIN-код</h1>
        <p id="setup-desc">Введите от 4 до 6 цифр для защиты данных на устройстве.</p>

        <div class="pin-dots" id="pin-dots"></div>

        ${renderKeypadHTML()}

        <div class="pin-submit-row" id="pin-next-row" style="display:none">
          <button type="button" class="primary" id="pin-next-btn">Продолжить</button>
        </div>

        <div class="pin-submit-row" id="pin-reset-row" style="display:none">
          <button type="button" class="ghost" id="pin-reset-step">Задать другой PIN-код</button>
        </div>

        <p class="small">Все данные шифруются локально. Запомните PIN-код — восстановить его невозможно.</p>
      </div>
    </div>
  `;

  const titleEl = $('#setup-title');
  const descEl = $('#setup-desc');
  const dotsEl = $('#pin-dots');
  const nextRow = $('#pin-next-row');
  const nextBtn = $('#pin-next-btn');
  const resetRow = $('#pin-reset-row');

  const updateUI = () => {
    titleEl.textContent = step === 1 ? 'Придумайте PIN-код' : 'Повторите PIN-код';
    descEl.textContent = step === 1
      ? 'Введите от 4 до 6 цифр для защиты данных на устройстве.'
      : 'Введите тот же PIN-код ещё раз для подтверждения.';

    const dotsCount = step === 1 ? Math.max(4, currentPin.length) : firstPin.length;
    if (dotsEl.children.length !== dotsCount) {
      dotsEl.innerHTML = Array.from({ length: dotsCount }, () => `<span class="pin-dot"></span>`).join('');
    }
    [...dotsEl.children].forEach((dot, i) => {
      dot.classList.toggle('filled', i < currentPin.length);
    });

    if (step === 1 && currentPin.length >= 4) {
      nextRow.style.display = 'flex';
      nextBtn.textContent = `Продолжить (${currentPin.length} цифр)`;
    } else {
      nextRow.style.display = 'none';
    }

    resetRow.style.display = step === 2 ? 'flex' : 'none';
  };

  const finishSetup = async () => {
    detachLockKeys();
    password = firstPin;
    localStorage.setItem('dt_pin_len', String(firstPin.length));
    data = blank();
    writeVault(await encryptData(data, password));
    render();
    toast('Защищённое хранилище создано');
    onboarding();
  };

  const pushDigit = d => {
    if (currentPin.length >= maxLen) return;
    currentPin += d;

    if (step === 1) {
      if (currentPin.length === maxLen) {
        firstPin = currentPin;
        currentPin = '';
        step = 2;
      }
      updateUI();
    } else {
      updateUI();
      if (currentPin.length === firstPin.length) {
        if (currentPin === firstPin) {
          setTimeout(finishSetup, 140);
        } else {
          dotsEl.classList.add('error');
          toast('PIN-коды не совпадают');
          setTimeout(() => {
            dotsEl.classList.remove('error');
            currentPin = '';
            updateUI();
          }, 380);
        }
      }
    }
  };

  const delDigit = () => {
    if (!currentPin.length) return;
    currentPin = currentPin.slice(0, -1);
    updateUI();
  };

  $$('[data-pin-digit]').forEach(btn => (btn.onclick = () => pushDigit(btn.dataset.pinDigit)));
  if ($('[data-pin-del]')) $('[data-pin-del]').onclick = delDigit;
  nextBtn.onclick = () => {
    if (currentPin.length < 4) return;
    firstPin = currentPin;
    currentPin = '';
    step = 2;
    updateUI();
  };
  $('#pin-reset-step').onclick = () => {
    step = 1;
    firstPin = '';
    currentPin = '';
    updateUI();
  };

  lockKeyHandler = e => {
    if (/^\d$/.test(e.key)) { e.preventDefault(); pushDigit(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); delDigit(); }
    else if (e.key === 'Enter' && step === 1 && currentPin.length >= 4) {
      e.preventDefault();
      firstPin = currentPin;
      currentPin = '';
      step = 2;
      updateUI();
    }
  };
  document.addEventListener('keydown', lockKeyHandler);

  updateUI();
}

function lockScreen(autoBio = false) {
  detachLockKeys();
  password = '';
  data = null;
  const bioReady = hasBiometrics();
  const savedLen = Number(localStorage.getItem('dt_pin_len')) || 4;
  let entered = '';
  let busy = false;

  // Рисуем DOM экрана входа ОДИН раз — никаких перерисовок при нажатии клавиш
  $('#app').innerHTML = `
    <div class="lock-screen">
      <div class="lock-card">
        <div class="brandmark">${appLogoSVG}</div>
        <h1>Капитал</h1>
        <p>Введите код доступа${bioReady ? ' или используйте Face ID' : ''}</p>

        <div class="pin-dots" id="pin-dots"></div>

        ${renderKeypadHTML({ showBio: bioReady })}

        <div class="pin-submit-row" id="pin-submit-row" style="display:none">
          <button type="button" class="primary" id="pin-unlock-submit">Войти</button>
        </div>

        <div class="pin-submit-row" style="margin-top:14px">
          <button type="button" class="ghost" id="pin-empty-account" style="font-size:13px">
            Забыли PIN-код? Войти в пустой аккаунт
          </button>
        </div>

        <div id="empty-account-confirm" style="display:none;margin-top:12px;padding:12px;border-radius:14px;background:var(--surface2);text-align:left">
          <p class="small" style="margin:0 0 10px;color:var(--text)">
            Старое зашифрованное хранилище будет удалено с этого устройства, и откроется новый пустой аккаунт.
          </p>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="ghost" id="cancel-empty-account" style="min-height:34px;padding:6px 12px;font-size:13px">Отмена</button>
            <button type="button" class="danger" id="confirm-empty-account" style="min-height:34px;padding:6px 12px;font-size:13px">Создать пустой</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const dotsEl = $('#pin-dots');
  const submitRow = $('#pin-submit-row');
  const emptyConfirmBox = $('#empty-account-confirm');

  const updateUI = () => {
    const dotsCount = Math.max(savedLen, entered.length);
    if (dotsEl.children.length !== dotsCount) {
      dotsEl.innerHTML = Array.from({ length: dotsCount }, () => `<span class="pin-dot"></span>`).join('');
    }
    [...dotsEl.children].forEach((dot, i) => {
      dot.classList.toggle('filled', i < entered.length);
    });
    submitRow.style.display = (entered.length >= 4 && entered.length !== savedLen) ? 'flex' : 'none';
  };

  const tryUnlock = async pinToTry => {
    if (busy || pinToTry.length < 4) return;
    busy = true;
    try {
      const decrypted = await decryptData(readVault(), pinToTry);
      detachLockKeys();
      localStorage.setItem('dt_pin_len', String(pinToTry.length));
      data = { ...blank(), ...decrypted };
      password = pinToTry;
      render();
      scheduleLock();
      if (!data.onboarded) onboarding();
    } catch {
      busy = false;
      dotsEl.classList.add('error');
      toast('Неверный PIN-код');
      setTimeout(() => {
        dotsEl.classList.remove('error');
        entered = '';
        updateUI();
      }, 380);
    }
  };

  const doBioUnlock = async () => {
    if (isAuthenticating) return;
    isAuthenticating = true;
    try {
      const res = await unlockWithBiometrics();
      detachLockKeys();
      data = { ...blank(), ...res.data };
      password = res.password;
      render();
      scheduleLock();
      if (!data.onboarded) onboarding();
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
    if (entered.length === savedLen) {
      setTimeout(() => tryUnlock(entered), 120);
    }
  };

  const delDigit = () => {
    if (busy || !entered.length) return;
    entered = entered.slice(0, -1);
    updateUI();
  };

  $$('[data-pin-digit]').forEach(btn => (btn.onclick = () => pushDigit(btn.dataset.pinDigit)));
  if ($('[data-pin-del]')) $('[data-pin-del]').onclick = delDigit;
  if ($('[data-pin-bio]')) $('[data-pin-bio]').onclick = doBioUnlock;
  $('#pin-unlock-submit').onclick = () => tryUnlock(entered);

  $('#pin-empty-account').onclick = () => {
    emptyConfirmBox.style.display = emptyConfirmBox.style.display === 'none' ? 'block' : 'none';
  };
  $('#cancel-empty-account').onclick = () => {
    emptyConfirmBox.style.display = 'none';
  };
  $('#confirm-empty-account').onclick = () => {
    detachLockKeys();
    localStorage.removeItem('dt_vault');
    localStorage.removeItem('dt_pin_len');
    disableBiometrics();
    setup();
  };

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
  $('#modal-form').onsubmit = e => {
    e.preventDefault();
    const name = new FormData(e.target).get('bank').trim();
    if (name) data.banks.push({ id: uid(), name, color: '#2563eb', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    data.onboarded = true;
    save();
    modalStack = [];
    accountForm();
  };
}

function scheduleLock() {
  clearTimeout(lockTimer);
  const mins = Number(data?.settings?.security?.autoLock ?? 5);
  if (mins <= 0) return;
  lockTimer = setTimeout(() => {
    if (data) {
      save();
      lockScreen(true);
    }
  }, mins * 60000);
}

function closeAllDropdowns() {
  $$('.tg-select.open').forEach(el => el.classList.remove('open', 'drop-up'));
}

function enhanceSelects() {
  $$('select').forEach(sel => {
    if (sel.dataset.tgEnhanced) return;
    sel.dataset.tgEnhanced = '1';

    const options = [...sel.options].map(opt => ({
      value: opt.value,
      label: opt.textContent,
      selected: opt.selected
    }));
    let selectedIndex = Math.max(0, options.findIndex(o => o.selected));

    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    if (sel.id) hidden.id = sel.id;
    if (sel.name) hidden.name = sel.name;
    hidden.value = options[selectedIndex]?.value ?? '';

    const wrap = document.createElement('div');
    wrap.className = 'tg-select';
    if (sel.closest('.toolbar')) wrap.classList.add('in-toolbar');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'tg-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');

    const menu = document.createElement('div');
    menu.className = 'tg-select-menu';
    menu.setAttribute('role', 'listbox');

    const sync = () => {
      const current = options[selectedIndex] || options[0];
      hidden.value = current ? current.value : '';
      trigger.innerHTML = `
        <span class="tg-select-val">${esc(current ? current.label : '')}</span>
        <svg class="tg-select-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7.5 5 5 5-5"/></svg>
      `;
      menu.innerHTML = options.map((opt, idx) => `
        <button type="button" role="option" class="tg-select-opt ${idx === selectedIndex ? 'selected' : ''}" data-idx="${idx}">
          <span>${esc(opt.label)}</span>
          <svg class="tg-select-check" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>
        </button>
      `).join('');

      $$('.tg-select-opt', menu).forEach(btn => {
        btn.onclick = e => {
          e.preventDefault();
          e.stopPropagation();
          selectedIndex = Number(btn.dataset.idx);
          sync();
          closeAllDropdowns();
          hidden.dispatchEvent(new Event('change', { bubbles: true }));
        };
      });
    };

    trigger.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      const wasOpen = wrap.classList.contains('open');
      closeAllDropdowns();
      if (!wasOpen) {
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const openUp = spaceBelow < 240 && rect.top > spaceBelow;

        menu.style.position = 'fixed';
        menu.style.left = `${rect.left}px`;
        menu.style.width = `${rect.width}px`;
        menu.style.right = 'auto';
        menu.style.zIndex = '70';

        if (openUp) {
          wrap.classList.add('drop-up');
          menu.style.top = 'auto';
          menu.style.bottom = `${window.innerHeight - rect.top + 6}px`;
        } else {
          wrap.classList.remove('drop-up');
          menu.style.bottom = 'auto';
          menu.style.top = `${rect.bottom + 6}px`;
        }

        wrap.classList.add('open');
      }
    };

    sync();
    wrap.append(hidden, trigger, menu);
    sel.replaceWith(wrap);
  });
}

function wire() {
	$$('[data-alarm-day]').forEach(btn => {
    btn.onclick = () => btn.classList.toggle('active');
  });
  $$('[data-page]').forEach(b => (b.onclick = () => { modalStack = []; page = b.dataset.page; render(); }));
  $$('[data-action]').forEach(b => (b.onclick = () => action(b.dataset.action, b.dataset.id)));
  $$('[data-account]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    detailView(el.dataset.account);
  }));
  $$('[data-edit-bank]').forEach(b => (b.onclick = () => bankForm(b.dataset.editBank)));
  $$('[data-open-bank]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    bankAccountsModal(el.dataset.openBank);
  }));
  $$('[data-delete-bank]').forEach(b => (b.onclick = () => {
    const id = b.dataset.deleteBank;
    const bankObj = data.banks.find(x => x.id === id);
    if (!bankObj) return;
    if (data.accounts.some(a => a.bankId === id)) {
      return toast('К банку привязаны счета. Сначала перенесите их.');
    }
    confirmModal({
      title: 'Удалить банк?',
      message: `Банк «${bankObj.name}» будет удалён из списка.`,
      confirmLabel: 'Удалить',
      danger: true,
      onConfirm: () => {
        data.banks = data.banks.filter(x => x.id !== id);
        persist();
        toast('Банк удалён');
      }
    });
  }));
  $$('[data-edit-account]').forEach(b => (b.onclick = () => accountForm(b.dataset.editAccount)));
  $$('[data-tx]').forEach(b => (b.onclick = () => transactionForm(b.dataset.tx, b.dataset.txtype)));
  $$('[data-calendar-add]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    calendarExport(b.dataset.calendarAdd, b.dataset.caltype);
  }));
  $$('[data-cal-date]').forEach(b => (b.onclick = () => {
    calSelectedDate = b.dataset.calDate;
    render();
  }));
  $$('[data-cal-nav]').forEach(b => (b.onclick = () => {
    const dir = b.dataset.calNav;
    if (dir === 'today') {
      calSelectedDate = today();
      calMonth = calSelectedDate.slice(0, 7);
    } else {
      const [y, m] = calMonth.split('-').map(Number);
      const d = new Date(y, m - 1 + (dir === 'next' ? 1 : -1), 1);
      calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    render();
  }));
  $$('[data-calendar-update]').forEach(b => (b.onclick = () => {
    const e = data.calendarEvents.find(x => x.id === b.dataset.calendarUpdate);
    calendarExport(e.accountId, e.type, e.id);
  }));
  $$('[data-calendar-delete]').forEach(b => (b.onclick = () => {
    const e = data.calendarEvents.find(x => x.id === b.dataset.calendarDelete);
    calendarExport(e.accountId, e.type, e.id, true);
  }));
  if ($('#search')) {
    $('#search').oninput = e => {
      searchTerm = e.target.value;
      const pos = e.target.selectionStart;
      render();
      $('#search')?.focus();
      $('#search')?.setSelectionRange(pos, pos);
    };
  }
  enhanceSelects();
  if ($('#type-filter')) $('#type-filter').onchange = e => { filterType = e.target.value; render(); };
  if ($('#sort')) $('#sort').onchange = e => { sortBy = e.target.value; render(); };
  if ($('#modal-form') && !$('#modal-form').dataset.bound) $('#modal-form').dataset.bound = '1';
  const back = $('#modal-backdrop');
  if (back) {
    back.onclick = e => { if (e.target === back) closeModal(); };
    bindModalGestures();
  }
}

function action(act, id) {
  switch (act) {
    case 'add-account': accountForm(); break;
    case 'add-bank': bankForm(); break;
    case 'close-modal': closeModal(); break;
    case 'export': exportAll(); break;
    case 'import-replace': importFile('replace'); break;
    case 'import-merge': importFile('merge'); break;
    case 'export-csv': exportCSV(); break;
    case 'export-ics-all': exportICSAll(); break;
    case 'toggle-hide':
      hideBalances = !hideBalances;
      localStorage.setItem('dt_hide_balances', hideBalances ? '1' : '0');
      render();
      break;
    case 'quick-deposit': {
      const active = activeAccounts();
      if (!active.length) return toast('Сначала добавьте счёт или вклад');
      if (active.length === 1) return transactionForm(active[0].id, 'deposit');
      openModal(
        'Выберите счёт для пополнения',
        `<div class="form-grid">
          <label class="wide">Счёт или вклад
            <select name="accId">
              ${active.map(a => `<option value="${a.id}">${esc(a.name)} (${esc(bankName(a.bankId))}) — ${money(accountCalc(a).currentBalance, a.currency)}</option>`).join('')}
            </select>
          </label>
        </div>`,
        'Далее'
      );
      $('#modal-form').onsubmit = e => {
        e.preventDefault();
        const accId = new FormData(e.target).get('accId');
        modalStack.pop();
        transactionForm(accId, 'deposit');
      };
      break;
    }
    case 'theme': {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(t);
      data.settings.theme = t;
      persist();
      break;
    }
    case 'save-settings': {
      const theme = $('#theme-select').value;
      data.settings.theme = theme;
      data.settings.currency = $('#currency-select').value;
      data.settings.taxLimit = Math.max(0, Math.round(Number($('#tax-limit').value) * 100));
      data.settings.security.autoLock = Math.max(0, Number($('#lock-timeout').value) || 0);
      data.settings.calendar.includeDetails = $('#ics-details').checked;
      data.settings.calendar.alarmDays = $$('#alarm-chips .alarm-chip.active')
        .map(btn => Number(btn.dataset.alarmDay))
        .filter(x => Number.isInteger(x) && x >= 0)
        .sort((a, b) => b - a);
      applyTheme(theme);
      persist();
      toast('Настройки сохранены');
      break;
    }
    case 'archive': {
      const a = data.accounts.find(x => x.id === id);
      a.status = 'archived';
      a.updatedAt = new Date().toISOString();
      log(id, 'edit', accountCalc(a).currentBalance, accountCalc(a).currentBalance, 'Счёт архивирован');
      save();
      closeModal();
      break;
    }
    case 'restore': {
      const a = data.accounts.find(x => x.id === id);
      a.status = 'active';
      a.updatedAt = new Date().toISOString();
      save();
      closeModal();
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
        onConfirm: () => {
          a.status = 'closed';
          a.closedAt = today();
          log(id, 'close', accountCalc(a).currentBalance, accountCalc(a).currentBalance, 'Счёт закрыт');
          save();
          closeModal();
          toast('Счёт закрыт');
        }
      });
      break;
    }
    case 'lock':
      save();
      lockScreen(false);
      break;
    case 'change-password':
      changePassword();
      break;
    case 'toggle-biometric':
      toggleBiometric();
      break;
    case 'notifications':
      requestNotifications();
      break;
    case 'reset':
      confirmModal({
        title: 'Сбросить все данные?',
        message: 'Все банки, счета, история операций и настройки на этом устройстве будут безвозвратно удалены.',
        details: 'Если данные ещё понадобятся, сначала сделайте экспорт JSON в настройках.',
        confirmLabel: 'Удалить всё',
        danger: true,
        onConfirm: () => {
          localStorage.removeItem('dt_vault');
          localStorage.removeItem('dt_pin_len');
          disableBiometrics();
          location.reload();
        }
      });
      break;
  }
}

function applyTheme(theme) {
  localStorage.setItem('dt_theme', theme);
  const actual = theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
  document.documentElement.dataset.theme = actual;
}

function changePassword() {
  openModal(
    'Сменить PIN-код',
    `<label>Текущий PIN-код<input id="old-pin" name="old" type="password" inputmode="numeric" class="pin-input" required></label><label>Новый PIN-код (минимум 4 цифры)<input id="new-pin" name="next" type="password" inputmode="numeric" minlength="4" maxlength="12" class="pin-input" required></label><label>Повторите новый PIN-код<input id="confirm-pin" name="confirm" type="password" inputmode="numeric" minlength="4" maxlength="12" class="pin-input" required></label>`
  );
  ['old-pin', 'new-pin', 'confirm-pin'].forEach(id => {
    const el = $('#' + id);
    el.addEventListener('input', () => { el.value = normalizePin(el.value); });
  });
  $('#modal-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const oldP = normalizePin(f.get('old'));
    const nextP = normalizePin(f.get('next'));
    const confP = normalizePin(f.get('confirm'));
    if (oldP !== password) return toast('Текущий PIN-код указан неверно');
    if (nextP.length < 4) return toast('Новый PIN-код должен содержать минимум 4 цифры');
    if (nextP !== confP) return toast('Новые PIN-коды не совпадают');
    password = nextP;
    localStorage.setItem('dt_pin_len', String(nextP.length));
    writeVault(await encryptData(data, password));
    if (hasBiometrics()) {
      isAuthenticating = true;
      try {
        await enableBiometrics(password);
      } catch {
        disableBiometrics();
        toast('PIN-код изменён, но Face ID отключён — включите его заново в настройках');
      } finally {
        isAuthenticating = false;
      }
    }
    closeModal();
    toast('PIN-код изменён');
  };
}

async function toggleBiometric() {
  if (hasBiometrics()) {
    disableBiometrics();
    render();
    toast('Вход по Face ID отключён');
    return;
  }
  isAuthenticating = true;
  try {
    await enableBiometrics(password);
    render();
    toast('Face ID успешно подключён');
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? 'Настройка Face ID отменена' : (e.message || 'Не удалось настроить Face ID'));
  } finally {
    isAuthenticating = false;
  }
}

async function requestNotifications() {
  if (!('Notification' in window)) return toast('Уведомления не поддерживаются');
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Разрешение на уведомления получено' : 'Разрешение не предоставлено');
}

function installGlobal() {
  document.addEventListener('pointerdown', () => {
    lastActivity = Date.now();
    if (data) scheduleLock();
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.tg-select')) closeAllDropdowns();
  });
  document.addEventListener('scroll', e => {
    if (!e.target.closest?.('.tg-select-menu')) closeAllDropdowns();
  }, true);
  document.addEventListener('keydown', e => {
    if (!data) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      page = 'accounts';
      render();
      $('#search')?.focus();
    } else if (e.key === 'Escape' && $('.tg-select.open')) {
      closeAllDropdowns();
    } else if (e.key === 'Escape' && modalStack.length) {
      closeModal();
    } else if (!e.ctrlKey && !e.metaKey && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA' && e.key.toLowerCase() === 'n') {
      accountForm();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!data || isAuthenticating) return;
    if (document.hidden) {
      save();
    } else {
      const mins = Number(data?.settings?.security?.autoLock ?? 5);
      if (mins > 0 && Date.now() - lastActivity >= mins * 60000) {
        lockScreen(true);
      } else {
        scheduleLock();
      }
    }
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (data?.settings.theme === 'auto') applyTheme('auto');
  });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister())).catch(() => {});
}
if ('caches' in window) {
  caches.keys().then(keys => keys.forEach(k => caches.delete(k))).catch(() => {});
}

applyTheme(localStorage.getItem('dt_theme') || 'auto');
installGlobal();
setup();