<<<<<<< HEAD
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
  $, $$, uid, today, esc, toast, TYPE_NAMES, normalizePin, blankData
} from './core/utils.js';
import {
  appLogoSVG, navItems, renderKeypadHTML, closeAllDropdowns,
  enhanceSelects, bindModalGestures
} from './ui/components.js';
import {
  dashboardView, accountsView, banksView, historyView, calendarView, settingsView
} from './ui/views.js';
import { createModalController } from './ui/modals.js';

const SESSION_PIN_KEY = 'dt_session_pin';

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
    accountsCount,
    txCount,
    statsText: `банков: ${banksCount}, счетов: ${accountsCount}, операций: ${txCount}`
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

let data = null,
  password = '',
  page = 'dashboard',
  modalStack = [],
  searchTerm = '',
  filterType = 'all',
  sortBy = 'balanceDesc',
  bankSearchTerm = '',
  bankSortBy = 'balanceDesc',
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
  lockKeyHandler = null;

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

function getProfileInfo() {
  const rawName = String(data?.settings?.profile?.name || '').trim();
  const displayName = rawName || 'Профиль';
  const initialSource = rawName || 'П';
  const firstChar = Array.from(initialSource)[0]?.toUpperCase() || 'П';
  const color = data?.settings?.profile?.color || '#2563eb';
  return {
    rawName,
    displayName,
    initial: firstChar,
    color
  };
}

function openProfileModal() {
  const profile = getProfileInfo();
  const palette = ['#2563eb', '#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899', '#334155'];
  const lastBackup = data?.settings?.lastBackupAt;

  openModal(
    'Профиль',
    `
      <div class="profile-modal-preview">
        <div class="profile-avatar-lg" id="profile-preview-avatar" style="background:${esc(profile.color)}">
          ${esc(profile.initial)}
        </div>
        <div class="profile-preview-text">
          <strong id="profile-preview-name">${esc(profile.displayName)}</strong>
          <small class="muted">Сохраняется в локальном хранилище и JSON-бэкапе</small>
        </div>
      </div>

      <div class="form-grid">
        <label class="wide">Ваше имя
          <input id="profile-name-input" name="name" maxlength="40" placeholder="" value="${esc(profile.rawName)}" autocomplete="name">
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
          <label style="margin-bottom:8px;display:block">Резервная копия данных</label>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
            <button type="button" id="profile-export-btn" style="justify-content:center">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Экспорт JSON
            </button>
            <button type="button" id="profile-import-btn" style="justify-content:center">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              Импорт JSON
            </button>
          </div>
          <div class="muted small" style="margin-top:6px">
            ${lastBackup ? `Последний экспорт: ${esc(formatBackupDateTime(lastBackup))}` : 'Бэкап ещё не создавался'}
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
    const initial = (Array.from(val || 'П')[0] || 'П').toUpperCase();
    previewAvatar.textContent = initial;
    previewName.textContent = val || 'Профиль';
    previewAvatar.style.background = colorInput.value || '#2563eb';
  };

  nameInput.addEventListener('input', syncPreview);

  $$('[data-profile-color]').forEach(btn => {
    btn.onclick = () => {
      $$('[data-profile-color]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      colorInput.value = btn.dataset.profileColor;
      syncPreview();
    };
  });

  $('#profile-export-btn').onclick = () => {
    exportAll();
  };

  $('#profile-import-btn').onclick = () => {
    openModal(
      'Импорт из JSON-бэкапа',
      `
        <p class="muted" style="margin:0 0 12px;line-height:1.45">Выберите способ загрузки данных из резервной копии:</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button type="button" class="primary" id="profile-import-replace-btn" style="width:100%;justify-content:center">
            Заменить текущие данные
          </button>
          <button type="button" id="profile-import-merge-btn" style="width:100%;justify-content:center">
            Объединить с текущими
          </button>
        </div>
      `,
      'Закрыть'
    );

    $('#profile-import-replace-btn').onclick = () => {
      closeModal(true);
      importFile('replace');
    };
    $('#profile-import-merge-btn').onclick = () => {
      closeModal(true);
      importFile('merge');
    };
    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      closeModal();
    };
  };

  $('#modal-form').onsubmit = e => {
    e.preventDefault();
    const form = new FormData(e.target);
    const name = String(form.get('name') || '').trim();
    const color = String(form.get('color') || '#2563eb').trim();

    data.settings.profile = {
      ...(data.settings.profile || {}),
      name,
      color,
      updatedAt: new Date().toISOString()
    };

    persist();
    closeModal();
    toast('Профиль сохранён');
  };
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
        bankId: a.bankId || '',
        bankName: bName,
        type: 'end_date',
        typeLabel: 'Окончание вклада',
        title: `Окончание: ${a.name} (${bName})`,
        date: a.endDate,
        principalBalance: calc.principalBalance,
        amountText: formatMoney(calc.finalBalance, a.currency),
        rate: Number(a.rate || 0)
      });
    }
    if (a.interestPayment !== 'end' && a.nextInterestDate) {
      items.push({
        uid: `${a.id}-interest_payment`,
        account: a,
        accountId: a.id,
        accountName: a.name,
        bankId: a.bankId || '',
        bankName: bName,
        type: 'interest_payment',
        typeLabel: 'Выплата процентов',
        title: `Выплата процентов: ${a.name} (${bName})`,
        date: a.nextInterestDate,
        principalBalance: calc.principalBalance,
        amountText: formatMoney(calc.principalBalance, a.currency),
        rate: Number(a.rate || 0)
      });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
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

function markCalendarOutdated(accountId) {
  for (const e of data.calendarEvents.filter(x => x.accountId === accountId && x.status === 'active')) {
    const a = data.accounts.find(x => x.id === accountId),
      date = e.type === 'end_date' ? a?.endDate : a?.nextInterestDate;
    if (date !== e.date) e.status = 'outdated';
  }
}

/* =========================================================
   Универсальный поиск по любым данным (сумма, название, банк,
   комментарий, тег, дата, ставка, валюта и т.д.)
   ========================================================= */
function normalizeSearchText(val) {
  return String(val ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function buildSearchTokens(query) {
  return normalizeSearchText(query).split(/\s+/).filter(Boolean);
}

function matchesSearchIndex(indexText, query) {
  const tokens = buildSearchTokens(query);
  if (!tokens.length) return true;
  const hay = normalizeSearchText(indexText);
  const compactHay = hay.replace(/[\s\u00a0]+/g, '');
  return tokens.every(tok => {
    if (hay.includes(tok)) return true;
    const numTok = tok.replace(/,/g, '.');
    if (numTok !== tok && hay.includes(numTok)) return true;
    const digits = tok.replace(/[^\d.,]/g, '').replace(/,/g, '.');
    if (digits.length >= 2 && compactHay.includes(digits)) return true;
    return false;
  });
}

function currencyAliases(curr) {
  const map = {
    RUB: 'rub руб рублей ₽',
    USD: 'usd доллар долларов $',
    EUR: 'eur евро €',
    CNY: 'cny юань юаней ¥'
  };
  return map[curr] || String(curr || '');
}

function dateVariants(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${isoDate} ${parts[2]}.${parts[1]}.${parts[0]} ${formatDate(isoDate)}`;
}

function amountVariants(cents, currency = 'RUB') {
  const num = Number(cents || 0) / 100;
  const fixed2 = num.toFixed(2);
  const intPart = Math.round(num);
  const formatted = formatMoney(cents, currency);
  return `${formatted} ${fixed2} ${fixed2.replace('.', ',')} ${intPart} ${String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;
}

function buildAccountSearchIndex(a) {
  if (!a) return '';
  const calc = accountCalc(a);
  const bObj = data.banks.find(b => b.id === a.bankId);
  const statusLabels = {
    active: 'активный действующий',
    closed: 'закрытый закрыт',
    archived: 'архивный архив'
  };
  const payLabels = {
    end: 'в конце срока',
    monthly: 'ежемесячно каждый месяц',
    quarterly: 'ежеквартально раз в квартал',
    yearly: 'ежегодно раз в год',
    daily: 'ежедневно'
  };
  const accTxs = (data.transactions || []).filter(t => t.accountId === a.id);
  const accHist = (data.history || []).filter(h => h.accountId === a.id);

  return [
    a.name,
    bObj?.name || 'без банка',
    bObj?.note || bObj?.comment || '',
    a.type,
    TYPE_NAMES[a.type] || '',
    a.tags,
    a.note,
    a.comment,
    a.description,
    a.currency,
    currencyAliases(a.currency),
    `${a.rate} ${a.rate}% ${String(a.rate).replace('.', ',')}%`,
    amountVariants(calc.principalBalance, a.currency),
    amountVariants(calc.finalBalance, a.currency),
    amountVariants(calc.netProfit, a.currency),
    amountVariants(a.initialAmount, a.currency),
    dateVariants(a.startDate),
    dateVariants(a.endDate),
    dateVariants(a.nextInterestDate),
    dateVariants(a.closedAt),
    statusLabels[a.status] || a.status,
    payLabels[a.interestPayment] || a.interestPayment,
    a.capitalization ? 'капитализация с капитализацией' : 'без капитализации',
    a.replenishable ? 'пополняемый с пополнением' : '',
    a.withdrawable ? 'со снятием частичное снятие' : '',
    ...accTxs.map(t => `${t.comment || ''} ${t.note || ''} ${amountVariants(t.amount, a.currency)} ${dateVariants(t.date)}`),
    ...accHist.map(h => `${h.comment || ''} ${dateVariants(h.date)}`)
  ].join(' ');
}

function buildBankSearchIndex(b) {
  if (!b) return '';
  const bankAccs = (data.accounts || []).filter(a => a.bankId === b.id);
  const totalCents = bankAccs
    .filter(a => a.status === 'active')
    .reduce((sum, a) => sum + accountCalc(a).principalBalance, 0);

  return [
    b.name,
    b.note,
    b.comment,
    b.description,
    b.tags,
    amountVariants(totalCents, 'RUB'),
    `${bankAccs.length} счетов вкладов`,
    ...bankAccs.map(a => `${a.name} ${a.tags || ''} ${a.note || ''} ${a.comment || ''} ${a.rate}%`)
  ].join(' ');
}

function buildCalendarEventSearchIndex(ev) {
  if (!ev) return '';
  const accIndex = ev.account ? buildAccountSearchIndex(ev.account) : '';
  return [
    ev.title,
    ev.typeLabel,
    ev.accountName,
    ev.bankName,
    ev.amountText,
    `${ev.rate} ${ev.rate}%`,
    dateVariants(ev.date),
    accIndex
  ].join(' ');
}

function filterAccountsForContext(ctx) {
  const q = ctx.searchTerm || '';
  const type = ctx.filterType || 'all';
  const sort = ctx.sortBy || 'balanceDesc';

  let list = (ctx.data?.accounts || []).filter(a => {
    if (type !== 'all') {
      if (type === 'active' || type === 'closed' || type === 'archived') {
        if (a.status !== type) return false;
      } else if (a.type !== type) {
        return false;
      }
    }
    return matchesSearchIndex(buildAccountSearchIndex(a), q);
  });

  list = [...list].sort((a, b) => {
    const ca = accountCalc(a);
    const cb = accountCalc(b);
    if (sort === 'balanceDesc') return cb.principalBalance - ca.principalBalance;
    if (sort === 'balanceAsc') return ca.principalBalance - cb.principalBalance;
    if (sort === 'rateDesc') return Number(b.rate || 0) - Number(a.rate || 0);
    if (sort === 'rateAsc') return Number(a.rate || 0) - Number(b.rate || 0);
    if (sort === 'endDateAsc') return (a.endDate || '9999-12-31').localeCompare(b.endDate || '9999-12-31');
    if (sort === 'nameAsc') return String(a.name || '').localeCompare(String(b.name || ''), 'ru');
    return 0;
  });

  return list;
}

function filterBanksForContext(ctx) {
  const q = ctx.bankSearchTerm || '';
  const sort = ctx.bankSortBy || 'balanceDesc';

  const bankTotal = b =>
    (ctx.data?.accounts || [])
      .filter(a => a.bankId === b.id && a.status === 'active')
      .reduce((s, a) => s + accountCalc(a).principalBalance, 0);

  return (ctx.data?.banks || [])
    .filter(b => matchesSearchIndex(buildBankSearchIndex(b), q))
    .sort((a, b) => {
      if (sort === 'balanceDesc') return bankTotal(b) - bankTotal(a);
      if (sort === 'balanceAsc') return bankTotal(a) - bankTotal(b);
      if (sort === 'nameAsc') return String(a.name || '').localeCompare(String(b.name || ''), 'ru');
      return 0;
    });
}

function renderFilteredFallbackCards(items, kind) {
  if (!items.length) {
    return `
      <div class="empty">
        <div class="emoji">🔍</div>
        <strong>Ничего не найдено</strong>
        <p>Попробуйте изменить запрос или сбросить фильтры.</p>
      </div>
    `;
  }

  if (kind === 'accounts') {
    if (viewMode === 'list') {
      return `
        <div class="acc-rows-list">
          ${items.map(a => {
            const c = accountCalc(a);
            const b = data.banks.find(x => x.id === a.bankId);
            const accent = b?.color || '#3390ec';
            const sumStr = hideBalances ? '••••••' : formatMoney(c.principalBalance, a.currency);
            return `
              <div class="acc-row" data-account="${esc(a.id)}" style="--bank-accent:${esc(accent)}">
                <div class="acc-row-main">
                  <div class="acc-row-info">
                    <div class="acc-row-title-line">
                      <strong>${esc(a.name)}</strong>
                      <span class="pill blue">${esc(a.rate)}%</span>
                    </div>
                    <small>${esc(b?.name || 'Без банка')} · ${esc(TYPE_NAMES[a.type] || 'Вклад')}${a.endDate ? ` · до ${esc(formatDate(a.endDate))}` : ''}</small>
                  </div>
                </div>
                <div class="acc-row-right">
                  <div class="acc-row-money">
                    <b>${esc(sumStr)}</b>
                    <span class="small positive">${hideBalances ? '••••' : `+${esc(formatMoney(c.netProfit, a.currency))}`}</span>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    return `
      <div class="acc-cards-grid">
        ${items.map(a => {
          const c = accountCalc(a);
          const b = data.banks.find(x => x.id === a.bankId);
          const accent = b?.color || '#3390ec';
          const sumStr = hideBalances ? '••••••' : formatMoney(c.principalBalance, a.currency);
          const profitStr = hideBalances ? '••••' : `+${formatMoney(c.netProfit, a.currency)}`;
          const tags = String(a.tags || '').split(',').map(t => t.trim()).filter(Boolean);
          return `
            <div class="acc-card" data-account="${esc(a.id)}" style="--bank-accent:${esc(accent)}">
              <div class="acc-card-stripe"></div>
              <div class="acc-card-head">
                <div class="acc-card-bank">
                  <span class="color-dot" style="background:${esc(accent)}"></span>
                  <span>${esc(b?.name || 'Без банка')}</span>
                </div>
                <span class="pill">${esc(TYPE_NAMES[a.type] || 'Вклад')}</span>
              </div>
              <div class="acc-card-title">${esc(a.name)}</div>
              <div class="acc-card-money">
                <div class="acc-card-sum">${esc(sumStr)}</div>
                <div class="acc-card-rate">${esc(a.rate)}%</div>
              </div>
              <div class="acc-card-term">
                Открыт ${esc(formatDate(a.startDate))}${a.endDate ? ` · До ${esc(formatDate(a.endDate))}` : ''}
              </div>
              ${tags.length ? `<div class="acc-card-tags">${tags.map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
              <div class="acc-card-meta">
                <span>Доход к сроку</span>
                <span class="positive">${esc(profitStr)}</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  if (kind === 'banks') {
    return `
      <div class="bank-cards-grid">
        ${items.map(b => {
          const bankAccs = (data.accounts || []).filter(a => a.bankId === b.id && a.status === 'active');
          const total = bankAccs.reduce((s, a) => s + accountCalc(a).principalBalance, 0);
          const initial = (Array.from(b.name || 'Б')[0] || 'Б').toUpperCase();
          return `
            <div class="bank-card" data-open-bank="${esc(b.id)}">
              <div class="bank-card-top">
                <div class="bank-avatar" style="background:${esc(b.color || '#2563eb')}">${esc(initial)}</div>
                <div class="bank-card-info">
                  <strong>${esc(b.name)}</strong>
                  <small>Активных счетов: ${bankAccs.length} · ${hideBalances ? '••••••' : esc(formatMoney(total, 'RUB'))}</small>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  return '';
}

function applyUniversalSearch(html, ctx) {
  const activeQuery =
    page === 'accounts' ? searchTerm :
    page === 'banks' ? bankSearchTerm :
    page === 'calendar' ? calSearchTerm : '';

  if (!activeQuery || !activeQuery.trim()) return html;

  const tpl = document.createElement('template');
  tpl.innerHTML = html;

  if (page === 'accounts') {
    const allowedIds = new Set(filterAccountsForContext(ctx).map(a => a.id));
    const domNodes = tpl.content.querySelectorAll('[data-account]');
    if (domNodes.length) {
      let visibleCount = 0;
      domNodes.forEach(node => {
        if (allowedIds.has(node.dataset.account)) {
          visibleCount++;
        } else {
          node.remove();
        }
      });
      if (visibleCount === 0) {
        const container = tpl.content.querySelector('.acc-cards-grid, .acc-rows-list') || tpl.content.querySelector('.card:last-of-type');
        if (container) {
          container.innerHTML = `
            <div class="empty" style="grid-column:1/-1">
              <div class="emoji">🔍</div>
              <strong>Ничего не найдено</strong>
              <p>По запросу «${esc(activeQuery.trim())}» совпадений не найдено.</p>
            </div>
          `;
        }
      }
    } else {
      const matched = filterAccountsForContext(ctx);
      const emptyEl = tpl.content.querySelector('.empty');
      if (emptyEl && matched.length) {
        emptyEl.outerHTML = renderFilteredFallbackCards(matched, 'accounts');
      }
    }
  } else if (page === 'banks') {
    const allowedIds = new Set(filterBanksForContext(ctx).map(b => b.id));
    const domNodes = tpl.content.querySelectorAll('[data-open-bank]');
    if (domNodes.length) {
      let visibleCount = 0;
      domNodes.forEach(node => {
        if (allowedIds.has(node.dataset.openBank)) {
          visibleCount++;
        } else {
          node.remove();
        }
      });
      if (visibleCount === 0) {
        const container = tpl.content.querySelector('.bank-cards-grid, .bank-rows-list') || tpl.content.querySelector('.card:last-of-type');
        if (container) {
          container.innerHTML = `
            <div class="empty" style="grid-column:1/-1">
              <div class="emoji">🔍</div>
              <strong>Ничего не найдено</strong>
              <p>По запросу «${esc(activeQuery.trim())}» банков не найдено.</p>
            </div>
          `;
        }
      }
    } else {
      const matched = filterBanksForContext(ctx);
      const emptyEl = tpl.content.querySelector('.empty');
      if (emptyEl && matched.length) {
        emptyEl.outerHTML = renderFilteredFallbackCards(matched, 'banks');
      }
    }
  } else if (page === 'calendar') {
    const allEvs = collectAllCalendarEvents();
    const allowedAccIds = new Set(
      allEvs
        .filter(ev => matchesSearchIndex(buildCalendarEventSearchIndex(ev), activeQuery))
        .map(ev => ev.accountId)
    );
    const eventNodes = tpl.content.querySelectorAll('.event[data-account], .timeline-item[data-account]');
    if (eventNodes.length) {
      let visibleCount = 0;
      eventNodes.forEach(node => {
        if (allowedAccIds.has(node.dataset.account)) {
          visibleCount++;
        } else {
          node.remove();
        }
      });
      if (visibleCount === 0) {
        const listEl = tpl.content.querySelector('.event-list, .timeline');
        if (listEl) {
          listEl.innerHTML = `
            <div class="empty">
              <div class="emoji">🔍</div>
              <strong>Событий не найдено</strong>
              <p>По запросу «${esc(activeQuery.trim())}» совпадений нет.</p>
            </div>
          `;
        }
      }
    }
  }

  return tpl.innerHTML;
}

function enhanceSearchInputs() {
  const inputs = $$('.toolbar input[type="search"], .toolbar input[type="text"], #search, #bank-search, #cal-search');
  const seen = new Set();

  inputs.forEach(input => {
    if (!input || seen.has(input)) return;
    seen.add(input);

    let wrap = input.closest('.search-field-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'search-field-wrap';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
    }

    let clearBtn = wrap.querySelector('.search-clear-btn');
    if (!clearBtn) {
      clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'search-clear-btn';
      clearBtn.setAttribute('aria-label', 'Очистить поиск');
      clearBtn.title = 'Очистить';
      clearBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
          <path d="M18 6 6 18M6 6l12 12"/>
        </svg>
      `;
      wrap.appendChild(clearBtn);
    }

    const syncClearVisibility = () => {
      clearBtn.classList.toggle('visible', Boolean(input.value));
    };

    syncClearVisibility();
    input.addEventListener('input', syncClearVisibility);

    clearBtn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      input.value = '';
      if (input.id === 'search') searchTerm = '';
      else if (input.id === 'bank-search') bankSearchTerm = '';
      else if (input.id === 'cal-search') calSearchTerm = '';
      render();
      const restored = input.id ? document.getElementById(input.id) : null;
      restored?.focus();
    };
  });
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

function getContext() {
  return {
    data,
    hideBalances,
    viewMode,
    filterType,
    searchTerm,
    sortBy,
    bankSearchTerm,
    bankSortBy,
    calMonth,
    calSelectedDate,
    calSearchTerm,
    calFilterType,
    calFilterBank,
    calSortBy,
    save,
    log,
    persist,
    bankName,
    activeTaxLimit,
    accountCalc,
    activeAccounts,
    generateAccountMeta,
    collectAllCalendarEvents,
    eventRecords,
    markCalendarOutdated,
    openModal,
    closeModal
  };
}

const modals = createModalController({
  get data() { return data; },
  get hideBalances() { return hideBalances; },
  save,
  log,
  bankName,
  accountCalc,
  generateAccountMeta,
  markCalendarOutdated,
  openModal,
  closeModal
});

function render() {
  if (!data) return;
  const app = $('#app');

  const headerMeta = {
    dashboard: { title: 'Обзор', eyebrow: 'Сводка портфеля' },
    accounts: { title: 'Счета и вклады', eyebrow: 'Управление активами' },
    banks: { title: 'Банки', eyebrow: 'Страхование и лимиты' },
    history: { title: 'История', eyebrow: 'Хронология событий' },
    calendar: { title: 'Календарь', eyebrow: 'Напоминания и даты' },
    settings: { title: 'Настройки', eyebrow: 'Параметры и защита' }
  };

  const views = {
    dashboard: dashboardView,
    accounts: accountsView,
    banks: banksView,
    history: historyView,
    calendar: calendarView,
    settings: settingsView
  };

  const nowDate = new Date();
  const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(nowDate);
  const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(nowDate);
  const todayFormatted = `${weekday[0].toUpperCase()}${weekday.slice(1)}, ${dayMonth}`;
  const currentMeta = headerMeta[page] || headerMeta.dashboard;
  const profile = getProfileInfo();
  const ctx = getContext();

  const activeIdx = Math.max(0, navItems.findIndex(([id]) => id === page));

  const sidebarNavHTML = navItems
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${page === id ? 'active' : ''}">
        <span class="navicon">${icon}</span>
        ${label}
      </button>
    `)
    .join('');

  const mobileNavHTML = navItems
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${page === id ? 'active' : ''}">
        <span class="m-icon">${icon}</span>
        <span class="m-label">${label}</span>
      </button>
    `)
    .join('');

  const rawViewHTML = (views[page] || dashboardView)(ctx);
  const viewHTML = applyUniversalSearch(rawViewHTML, ctx);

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
            <small>${profile.rawName ? 'Профиль' : 'Указать имя'}</small>
          </span>
          <svg class="sidebar-profile-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 5 5 5-5 5"/></svg>
        </button>
      </aside>

      <main class="main">
        <header class="topbar">
          <div class="topbar-title-group">
            <div class="topbar-heading">
              <span class="topbar-eyebrow">${currentMeta.eyebrow}</span>
              <h1>${currentMeta.title}</h1>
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

        <section class="content">
          ${viewHTML}
        </section>
      </main>
    </div>

    <nav class="mobile-nav" aria-label="Навигация">
      <div class="mobile-nav-pill" id="mobile-nav-pill" style="--tab-count:${navItems.length};--active-idx:${activeIdx}">
        <div class="mobile-nav-indicator" id="mobile-nav-indicator" aria-hidden="true"></div>
        ${mobileNavHTML}
      </div>
    </nav>

    ${modalStack.length ? modalStack[modalStack.length - 1].html : ''}
  `;

  wire();
}

function bindMobileNavSlider() {
  const pill = $('#mobile-nav-pill');
  const indicator = $('#mobile-nav-indicator');
  if (!pill || !indicator) return;

  const buttons = $$('button[data-page]', pill);
  const count = buttons.length;
  if (!count) return;

  let dragging = false;
  let moved = false;
  let startX = 0;
  let previewIdx = navItems.findIndex(([id]) => id === page);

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
    const rawOffset = clientX - rect.left - 4 - tabW / 2;
    const clampedOffset = Math.max(0, Math.min(innerWidth - tabW, rawOffset));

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
    if (!moved && Math.abs(e.clientX - startX) > 6) {
      moved = true;
    }
    if (!moved) return;

    const idx = getIndexFromClientX(e.clientX);
    if (idx !== previewIdx) {
      previewIdx = idx;
      if (navigator.vibrate) navigator.vibrate(8);
    }
    setIndicatorPosition(e.clientX, idx);
  });

  const finishDrag = e => {
    if (!dragging) return;
    dragging = false;
    pill.classList.remove('is-dragging');
    indicator.style.transition = '';
    indicator.style.transform = '';

    if (moved) {
      const targetPage = navItems[previewIdx]?.[0];
      if (targetPage && targetPage !== page) {
        modalStack = [];
        page = targetPage;
        render();
      } else {
        const currentIdx = navItems.findIndex(([id]) => id === page);
        buttons.forEach((btn, i) => btn.classList.toggle('active', i === currentIdx));
      }
    }
  };

  pill.addEventListener('pointerup', finishDrag);
  pill.addEventListener('pointercancel', finishDrag);
}

function wire() {
  $$('[data-alarm-day]').forEach(btn => {
    btn.onclick = () => btn.classList.toggle('active');
  });
  $$('[data-page]').forEach(b => (b.onclick = () => {
    modalStack = [];
    page = b.dataset.page;
    render();
  }));
  $$('[data-action]').forEach(b => (b.onclick = () => action(b.dataset.action, b.dataset.id)));
  $$('[data-view-mode]').forEach(b => (b.onclick = () => {
    const mode = b.dataset.viewMode;
    if (mode === 'cards' || mode === 'list') {
      viewMode = mode;
      localStorage.setItem('dt_view_mode', viewMode);
      render();
    }
  }));
  $$('[data-account]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openDetailView(el.dataset.account);
  }));
  $$('[data-history-item]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openHistoryDetailView(el.dataset.historyItem);
  }));
  $$('[data-edit-bank]').forEach(b => (b.onclick = () => modals.openBankForm(b.dataset.editBank)));
  $$('[data-open-bank]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openBankAccountsModal(el.dataset.openBank);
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
  $$('[data-edit-account]').forEach(b => (b.onclick = () => modals.openAccountForm(b.dataset.editAccount)));
  $$('[data-tx]').forEach(b => (b.onclick = () => modals.openTransactionForm(b.dataset.tx, b.dataset.txtype)));
  $$('[data-calendar-add]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    calendarExport(b.dataset.calendarAdd, b.dataset.caltype);
  }));
  $$('[data-cal-date]').forEach(b => (b.onclick = () => {
    const clicked = b.dataset.calDate;
    calSelectedDate = calSelectedDate === clicked ? null : clicked;
    render();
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
    render();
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
  if ($('#bank-search')) {
    $('#bank-search').oninput = e => {
      bankSearchTerm = e.target.value;
      const pos = e.target.selectionStart;
      render();
      $('#bank-search')?.focus();
      $('#bank-search')?.setSelectionRange(pos, pos);
    };
  }
  if ($('#cal-search')) {
    $('#cal-search').oninput = e => {
      calSearchTerm = e.target.value;
      const pos = e.target.selectionStart;
      render();
      $('#cal-search')?.focus();
      $('#cal-search')?.setSelectionRange(pos, pos);
    };
  }

  enhanceSearchInputs();
  enhanceSelects();
  bindMobileNavSlider();

  if ($('#type-filter')) $('#type-filter').onchange = e => { filterType = e.target.value; render(); };
  if ($('#sort')) $('#sort').onchange = e => { sortBy = e.target.value; render(); };
  if ($('#bank-sort')) $('#bank-sort').onchange = e => { bankSortBy = e.target.value; render(); };
  if ($('#cal-type-filter')) $('#cal-type-filter').onchange = e => { calFilterType = e.target.value; render(); };
  if ($('#cal-bank-filter')) $('#cal-bank-filter').onchange = e => { calFilterBank = e.target.value; render(); };
  if ($('#cal-sort')) $('#cal-sort').onchange = e => { calSortBy = e.target.value; render(); };

  const back = $('#modal-backdrop');
  if (back) {
    back.onclick = e => { if (e.target === back) closeModal(); };
    bindModalGestures(closeModal);
  }
}

function exportAll() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timePart = `${pad(now.getHours())}-${pad(now.getMinutes())}`;

  const rawName = String(data?.settings?.profile?.name || '').trim();
  const profileSlug = (rawName || 'profile')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-z0-9а-я]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'profile';

  const fileName = `capital-${profileSlug}-${datePart}_${timePart}.json`;

  downloadJSON(makeBackup(data), fileName);

  data.settings.lastBackupAt = now.toISOString();
  data.settings.backupLog ??= [];
  data.settings.backupLog.unshift({
    date: now.toISOString(),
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
      const meta = extractBackupMeta(parsed, file.name);

      confirmModal({
        title: isReplace ? 'Заменить данные из файла?' : 'Объединить данные из файла?',
        message: isReplace
          ? 'Все текущие банки, счета, операции и история на устройстве будут полностью заменены данными из выбранного JSON-файла.'
          : 'Записи из файла будут объединены с текущими по ID. При совпадении сохранится более свежая версия.',
        details: renderBackupMetaCardHTML(meta),
        confirmLabel: isReplace ? 'Заменить' : 'Объединить',
        danger: isReplace,
        onConfirm: () => {
          data = isReplace ? { ...blankData(), ...parsed.data } : mergeData(data, parsed.data);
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
    description: details ? `Сумма: ${formatMoney(accountCalc(a).principalBalance, a.currency)}; ставка: ${a.rate}%` : '',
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
  const rows = [['Название', 'Банк', 'Тип', 'Сумма вклада', 'Валюта', 'Ставка', 'Дата открытия', 'Дата окончания', 'Прибыль к сроку', 'Статус']];
  for (const a of data.accounts) {
    const c = accountCalc(a);
    rows.push([a.name, bankName(a.bankId), a.type, (c.principalBalance / 100).toFixed(2), a.currency, a.rate, a.startDate, a.endDate || '', (c.netProfit / 100).toFixed(2), a.status]);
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

function action(act, id) {
  switch (act) {
    case 'open-profile': openProfileModal(); break;
    case 'add-account': modals.openAccountForm(); break;
    case 'add-bank': modals.openBankForm(); break;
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
      if (active.length === 1) return modals.openTransactionForm(active[0].id, 'deposit');
      openModal(
        'Выберите счёт для пополнения',
        `<div class="form-grid">
          <label class="wide">Счёт или вклад
            <select name="accId">
              ${active.map(a => `<option value="${a.id}">${esc(a.name)} (${esc(bankName(a.bankId))}) — ${formatMoney(accountCalc(a).principalBalance, a.currency)}</option>`).join('')}
            </select>
          </label>
        </div>`,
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
      log(id, 'edit', accountCalc(a).principalBalance, accountCalc(a).principalBalance, 'Счёт архивирован');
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
          log(id, 'close', accountCalc(a).principalBalance, accountCalc(a).principalBalance, 'Счёт закрыт');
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
          setSessionPin('');
          localStorage.removeItem('dt_vault');
          localStorage.removeItem('dt_pin_len');
          disableBiometrics();
          location.reload();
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
  const app = $('#app');
  if (hasVault()) {
    const savedSessionPin = getSessionPin();
    if (savedSessionPin) {
      try {
        const decrypted = await decryptData(readVault(), savedSessionPin);
        data = { ...blankData(), ...decrypted };
        password = savedSessionPin;
        render();
        scheduleLock();
        if (!data.onboarded) onboarding();
        return;
      } catch {
        setSessionPin('');
      }
    }
    lockScreen(true);
    return;
  }

  setSessionPin('');

  const showPinCreator = (importedBackup = null, importedMeta = null) => {
    detachLockKeys();
    let step = 1;
    let firstPin = '';
    let currentPin = '';
    const maxLen = 6;

    app.innerHTML = `
      <div class="lock-screen">
        <div class="lock-card">
          <div class="brandmark">${appLogoSVG}</div>
          <h1 id="setup-title">Придумайте PIN-код</h1>
          <p id="setup-desc">Введите от 4 до 6 цифр для защиты данных на устройстве.</p>
          ${importedMeta ? renderBackupMetaCardHTML(importedMeta) : ''}
          <div class="pin-dots" id="pin-dots"></div>
          ${renderKeypadHTML()}
          <div class="pin-submit-row" id="pin-next-row" style="display:none">
            <button type="button" class="primary" id="pin-next-btn">Продолжить</button>
          </div>
          <div class="pin-submit-row" id="pin-reset-row" style="display:none">
            <button type="button" class="ghost" id="pin-reset-step">Задать другой PIN-код</button>
          </div>
          <div class="pin-submit-row" style="margin-top:10px">
            <button type="button" class="ghost" id="pin-back-welcome" style="font-size:13px">← Назад к выбору входа</button>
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
      [...dotsEl.children].forEach((dot, i) => dot.classList.toggle('filled', i < currentPin.length));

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
      setSessionPin(firstPin);
      localStorage.setItem('dt_pin_len', String(firstPin.length));
      if (importedBackup) {
        data = { ...blankData(), ...importedBackup.data, onboarded: true };
      } else {
        data = blankData();
      }
      writeVault(await encryptData(data, password));
      render();
      scheduleLock();
      if (importedBackup) {
        toast(`Профиль «${importedMeta?.profileName || 'Профиль'}» восстановлен`);
      } else {
        toast('Защищённое хранилище создано');
        onboarding();
      }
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
    $('#pin-back-welcome').onclick = () => showWelcomeChoice();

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
  };

  const showWelcomeChoice = () => {
    detachLockKeys();
    app.innerHTML = `
      <div class="lock-screen">
        <div class="lock-card">
          <div class="brandmark">${appLogoSVG}</div>
          <h1>Добро пожаловать</h1>
          <p>Восстановите данные из резервной копии JSON или начните с чистого профиля.</p>

          <div style="display:flex;flex-direction:column;gap:10px;margin:20px 0 14px">
            <button type="button" class="primary" id="welcome-import-btn" style="width:100%;justify-content:center">
              Загрузить JSON-бэкап
            </button>
            <button type="button" id="welcome-new-btn" style="width:100%;justify-content:center">
              Новый пользователь
            </button>
          </div>

          <p class="small">Все данные шифруются локально на вашем устройстве и никуда не передаются.</p>
        </div>
      </div>
    `;

    $('#welcome-new-btn').onclick = () => showPinCreator(null, null);

    $('#welcome-import-btn').onclick = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = async () => {
        try {
          const file = input.files[0];
          if (!file) return;
          const parsed = validateBackup(JSON.parse(await file.text()));
          const meta = extractBackupMeta(parsed, file.name);
          showPinCreator(parsed, meta);
        } catch (e) {
          toast(e.message || 'Не удалось прочитать JSON-файл');
        }
      };
      input.click();
    };
  };

  showWelcomeChoice();
}

function lockScreen(autoBio = false) {
  detachLockKeys();
  setSessionPin('');
  password = '';
  data = null;
  const bioReady = hasBiometrics();
  const savedLen = Number(localStorage.getItem('dt_pin_len')) || 4;
  let entered = '';
  let busy = false;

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
            Старое зашифрованное хранилище будет удалено с этого устройства, и откроется экран первого входа.
          </p>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="ghost" id="cancel-empty-account" style="min-height:34px;padding:6px 12px;font-size:13px">Отмена</button>
            <button type="button" class="danger" id="confirm-empty-account" style="min-height:34px;padding:6px 12px;font-size:13px">Сбросить</button>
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
    [...dotsEl.children].forEach((dot, i) => dot.classList.toggle('filled', i < entered.length));
    submitRow.style.display = (entered.length >= 4 && entered.length !== savedLen) ? 'flex' : 'none';
  };

  const tryUnlock = async pinToTry => {
    if (busy || pinToTry.length < 4) return;
    busy = true;
    try {
      const decrypted = await decryptData(readVault(), pinToTry);
      detachLockKeys();
      localStorage.setItem('dt_pin_len', String(pinToTry.length));
      data = { ...blankData(), ...decrypted };
      password = pinToTry;
      setSessionPin(pinToTry);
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
      data = { ...blankData(), ...res.data };
      password = res.password;
      setSessionPin(res.password);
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
  $('#pin-unlock-submit').onclick = () => tryUnlock(entered);

  $('#pin-empty-account').onclick = () => {
    emptyConfirmBox.style.display = emptyConfirmBox.style.display === 'none' ? 'block' : 'none';
  };
  $('#cancel-empty-account').onclick = () => { emptyConfirmBox.style.display = 'none'; };
  $('#confirm-empty-account').onclick = () => {
    detachLockKeys();
    setSessionPin('');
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
    modals.openAccountForm();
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
    setSessionPin(nextP);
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

function installSwipeRefresh() {
  const THRESHOLD = 80;
  const MAX_PULL = 115;

  const badge = document.createElement('div');
  badge.id = 'swipe-refresh-badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.style.cssText = [
    'position:fixed',
    'left:50%',
    'z-index:55',
    'display:inline-flex',
    'align-items:center',
    'gap:8px',
    'padding:8px 14px',
    'border-radius:999px',
    'background:var(--surface)',
    'color:var(--text)',
    'border:1px solid var(--border)',
    'box-shadow:0 8px 24px rgba(0,0,0,0.16)',
    'font-size:13px',
    'font-weight:600',
    'pointer-events:none',
    'opacity:0',
    'transform:translate(-50%, 0) scale(0.9)',
    'transition:opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)'
  ].join(';');

  badge.innerHTML = `
    <svg id="sr-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="transition:transform 0.2s ease;flex:none">
      <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
      <polyline points="21 3 21 9 15 9"/>
    </svg>
    <span id="sr-text">Обновить</span>
  `;
  document.body.appendChild(badge);

  const iconEl = badge.querySelector('#sr-icon');
  const textEl = badge.querySelector('#sr-text');

  let mode = null;
  let startY = 0;
  let startX = 0;
  let pull = 0;
  let readyVibrated = false;
  let reloading = false;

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
    pull = 0;
    mode = null;
    readyVibrated = false;
  };

  document.addEventListener('touchstart', e => {
    if (reloading || !data || modalStack.length > 0) return;
    if (e.touches.length !== 1) return;
    if (e.target.closest('.modal-backdrop, .tg-select-menu, .rate-wheel, .mobile-nav-pill, input, textarea, select')) return;

    const t = e.touches[0];
    startY = t.clientY;
    startX = t.clientX;
    pull = 0;
    readyVibrated = false;

    if (isAtBottom() && !isAtTop()) {
      mode = 'bottom';
    } else if (isAtTop() && isAtBottom()) {
      mode = 'both';
    } else if (isAtTop()) {
      mode = 'top';
    } else {
      mode = null;
    }
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!mode || reloading || !data || modalStack.length > 0) return;
    const t = e.touches[0];
    const dy = t.clientY - startY;
    const dx = t.clientX - startX;

    if (Math.abs(dx) > Math.abs(dy) && pull === 0) {
      mode = null;
      return;
    }

    if (mode === 'both') {
      if (dy > 10) mode = 'top';
      else if (dy < -10) mode = 'bottom';
      else return;
    }

    if (mode === 'top') {
      if (dy <= 0 || !isAtTop()) {
        if (pull > 0) resetBadge();
        return;
      }
      pull = Math.min(MAX_PULL, dy * 0.55);
      const ready = pull >= THRESHOLD;
      if (ready && !readyVibrated) {
        readyVibrated = true;
        if (navigator.vibrate) navigator.vibrate(12);
      } else if (!ready) {
        readyVibrated = false;
      }

      badge.style.top = `calc(14px + env(safe-area-inset-top) + ${Math.round(pull * 0.45)}px)`;
      badge.style.bottom = 'auto';
      badge.style.opacity = String(Math.min(1, pull / 32));
      badge.style.transform = `translate(-50%, 0) scale(${ready ? 1 : 0.94})`;
      iconEl.style.transform = `rotate(${Math.round((pull / THRESHOLD) * 220)}deg)`;
      textEl.textContent = ready ? 'Отпустите для обновления' : 'Потяните для обновления';
    } else if (mode === 'bottom') {
      if (dy >= 0 || !isAtBottom()) {
        if (pull > 0) resetBadge();
        return;
      }
      pull = Math.min(MAX_PULL, -dy * 0.55);
      const ready = pull >= THRESHOLD;
      if (ready && !readyVibrated) {
        readyVibrated = true;
        if (navigator.vibrate) navigator.vibrate(12);
      } else if (!ready) {
        readyVibrated = false;
      }

      badge.style.top = 'auto';
      badge.style.bottom = `calc(76px + env(safe-area-inset-bottom) + ${Math.round(pull * 0.45)}px)`;
      badge.style.opacity = String(Math.min(1, pull / 32));
      badge.style.transform = `translate(-50%, 0) scale(${ready ? 1 : 0.94})`;
      iconEl.style.transform = `rotate(${Math.round((pull / THRESHOLD) * 220)}deg)`;
      textEl.textContent = ready ? 'Отпустите для обновления' : 'Свайп вверх для обновления';
    }
  }, { passive: true });

  const handleTouchEnd = () => {
    if (!mode || reloading) return;
    if (pull >= THRESHOLD) {
      reloading = true;
      textEl.textContent = 'Обновление...';
      iconEl.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
        { duration: 650, iterations: Infinity }
      );
      if (navigator.vibrate) navigator.vibrate(15);
      save();
      setTimeout(() => location.reload(), 180);
    } else {
      resetBadge();
    }
  };

  document.addEventListener('touchend', handleTouchEnd, { passive: true });
  document.addEventListener('touchcancel', resetBadge, { passive: true });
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
      if (page === 'banks') {
        $('#bank-search')?.focus();
      } else if (page === 'calendar') {
        $('#cal-search')?.focus();
      } else {
        page = 'accounts';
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
installSwipeRefresh();
=======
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
  $, $$, uid, today, esc, toast, TYPE_NAMES, normalizePin, blankData
} from './core/utils.js';
import {
  appLogoSVG, navItems, renderKeypadHTML, closeAllDropdowns,
  enhanceSelects, bindModalGestures
} from './ui/components.js';
import {
  dashboardView, accountsView, banksView, historyView, calendarView, settingsView
} from './ui/views.js';
import { createModalController } from './ui/modals.js';

const SESSION_PIN_KEY = 'dt_session_pin';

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
    accountsCount,
    txCount,
    statsText: `банков: ${banksCount}, счетов: ${accountsCount}, операций: ${txCount}`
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

let data = null,
  password = '',
  page = 'dashboard',
  modalStack = [],
  searchTerm = '',
  filterType = 'all',
  sortBy = 'balanceDesc',
  bankSearchTerm = '',
  bankSortBy = 'balanceDesc',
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
  lockKeyHandler = null;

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

function getProfileInfo() {
  const rawName = String(data?.settings?.profile?.name || '').trim();
  const displayName = rawName || 'Профиль';
  const initialSource = rawName || 'П';
  const firstChar = Array.from(initialSource)[0]?.toUpperCase() || 'П';
  const color = data?.settings?.profile?.color || '#2563eb';
  return {
    rawName,
    displayName,
    initial: firstChar,
    color
  };
}

function openProfileModal() {
  const profile = getProfileInfo();
  const palette = ['#2563eb', '#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899', '#334155'];

  openModal(
    'Профиль',
    `
      <div class="profile-modal-preview">
        <div class="profile-avatar-lg" id="profile-preview-avatar" style="background:${esc(profile.color)}">
          ${esc(profile.initial)}
        </div>
        <div class="profile-preview-text">
          <strong id="profile-preview-name">${esc(profile.displayName)}</strong>
          <small class="muted">Сохраняется в локальном хранилище и JSON-бэкапе</small>
        </div>
      </div>

      <div class="form-grid">
        <label class="wide">Ваше имя
          <input id="profile-name-input" name="name" maxlength="40" placeholder="" value="${esc(profile.rawName)}" autocomplete="name">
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
    const initial = (Array.from(val || 'П')[0] || 'П').toUpperCase();
    previewAvatar.textContent = initial;
    previewName.textContent = val || 'Профиль';
    previewAvatar.style.background = colorInput.value || '#2563eb';
  };

  nameInput.addEventListener('input', syncPreview);

  $$('[data-profile-color]').forEach(btn => {
    btn.onclick = () => {
      $$('[data-profile-color]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      colorInput.value = btn.dataset.profileColor;
      syncPreview();
    };
  });

  $('#modal-form').onsubmit = e => {
    e.preventDefault();
    const form = new FormData(e.target);
    const name = String(form.get('name') || '').trim();
    const color = String(form.get('color') || '#2563eb').trim();

    data.settings.profile = {
      ...(data.settings.profile || {}),
      name,
      color,
      updatedAt: new Date().toISOString()
    };

    save();
    closeModal();
    toast('Профиль сохранён');
  };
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
        bankId: a.bankId || '',
        bankName: bName,
        type: 'end_date',
        typeLabel: 'Окончание вклада',
        title: `Окончание: ${a.name} (${bName})`,
        date: a.endDate,
        principalBalance: calc.principalBalance,
        amountText: formatMoney(calc.finalBalance, a.currency),
        rate: Number(a.rate || 0)
      });
    }
    if (a.interestPayment !== 'end' && a.nextInterestDate) {
      items.push({
        uid: `${a.id}-interest_payment`,
        account: a,
        accountId: a.id,
        accountName: a.name,
        bankId: a.bankId || '',
        bankName: bName,
        type: 'interest_payment',
        typeLabel: 'Выплата процентов',
        title: `Выплата процентов: ${a.name} (${bName})`,
        date: a.nextInterestDate,
        principalBalance: calc.principalBalance,
        amountText: formatMoney(calc.principalBalance, a.currency),
        rate: Number(a.rate || 0)
      });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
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

function markCalendarOutdated(accountId) {
  for (const e of data.calendarEvents.filter(x => x.accountId === accountId && x.status === 'active')) {
    const a = data.accounts.find(x => x.id === accountId),
      date = e.type === 'end_date' ? a?.endDate : a?.nextInterestDate;
    if (date !== e.date) e.status = 'outdated';
  }
}

/* =========================================================
   Универсальный поиск по любым данным (сумма, название, банк,
   комментарий, тег, дата, ставка, валюта и т.д.)
   ========================================================= */
function normalizeSearchText(val) {
  return String(val ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function buildSearchTokens(query) {
  return normalizeSearchText(query).split(/\s+/).filter(Boolean);
}

function matchesSearchIndex(indexText, query) {
  const tokens = buildSearchTokens(query);
  if (!tokens.length) return true;
  const hay = normalizeSearchText(indexText);
  const compactHay = hay.replace(/[\s\u00a0]+/g, '');
  return tokens.every(tok => {
    if (hay.includes(tok)) return true;
    const numTok = tok.replace(/,/g, '.');
    if (numTok !== tok && hay.includes(numTok)) return true;
    const digits = tok.replace(/[^\d.,]/g, '').replace(/,/g, '.');
    if (digits.length >= 2 && compactHay.includes(digits)) return true;
    return false;
  });
}

function currencyAliases(curr) {
  const map = {
    RUB: 'rub руб рублей ₽',
    USD: 'usd доллар долларов $',
    EUR: 'eur евро €',
    CNY: 'cny юань юаней ¥'
  };
  return map[curr] || String(curr || '');
}

function dateVariants(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${isoDate} ${parts[2]}.${parts[1]}.${parts[0]} ${formatDate(isoDate)}`;
}

function amountVariants(cents, currency = 'RUB') {
  const num = Number(cents || 0) / 100;
  const fixed2 = num.toFixed(2);
  const intPart = Math.round(num);
  const formatted = formatMoney(cents, currency);
  return `${formatted} ${fixed2} ${fixed2.replace('.', ',')} ${intPart} ${String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;
}

function buildAccountSearchIndex(a) {
  if (!a) return '';
  const calc = accountCalc(a);
  const bObj = data.banks.find(b => b.id === a.bankId);
  const statusLabels = {
    active: 'активный действующий',
    closed: 'закрытый закрыт',
    archived: 'архивный архив'
  };
  const payLabels = {
    end: 'в конце срока',
    monthly: 'ежемесячно каждый месяц',
    quarterly: 'ежеквартально раз в квартал',
    yearly: 'ежегодно раз в год',
    daily: 'ежедневно'
  };
  const accTxs = (data.transactions || []).filter(t => t.accountId === a.id);
  const accHist = (data.history || []).filter(h => h.accountId === a.id);

  return [
    a.name,
    bObj?.name || 'без банка',
    bObj?.note || bObj?.comment || '',
    a.type,
    TYPE_NAMES[a.type] || '',
    a.tags,
    a.note,
    a.comment,
    a.description,
    a.currency,
    currencyAliases(a.currency),
    `${a.rate} ${a.rate}% ${String(a.rate).replace('.', ',')}%`,
    amountVariants(calc.principalBalance, a.currency),
    amountVariants(calc.finalBalance, a.currency),
    amountVariants(calc.netProfit, a.currency),
    amountVariants(a.initialAmount, a.currency),
    dateVariants(a.startDate),
    dateVariants(a.endDate),
    dateVariants(a.nextInterestDate),
    dateVariants(a.closedAt),
    statusLabels[a.status] || a.status,
    payLabels[a.interestPayment] || a.interestPayment,
    a.capitalization ? 'капитализация с капитализацией' : 'без капитализации',
    a.replenishable ? 'пополняемый с пополнением' : '',
    a.withdrawable ? 'со снятием частичное снятие' : '',
    ...accTxs.map(t => `${t.comment || ''} ${t.note || ''} ${amountVariants(t.amount, a.currency)} ${dateVariants(t.date)}`),
    ...accHist.map(h => `${h.comment || ''} ${dateVariants(h.date)}`)
  ].join(' ');
}

function buildBankSearchIndex(b) {
  if (!b) return '';
  const bankAccs = (data.accounts || []).filter(a => a.bankId === b.id);
  const totalCents = bankAccs
    .filter(a => a.status === 'active')
    .reduce((sum, a) => sum + accountCalc(a).principalBalance, 0);

  return [
    b.name,
    b.note,
    b.comment,
    b.description,
    b.tags,
    amountVariants(totalCents, 'RUB'),
    `${bankAccs.length} счетов вкладов`,
    ...bankAccs.map(a => `${a.name} ${a.tags || ''} ${a.note || ''} ${a.comment || ''} ${a.rate}%`)
  ].join(' ');
}

function buildCalendarEventSearchIndex(ev) {
  if (!ev) return '';
  const accIndex = ev.account ? buildAccountSearchIndex(ev.account) : '';
  return [
    ev.title,
    ev.typeLabel,
    ev.accountName,
    ev.bankName,
    ev.amountText,
    `${ev.rate} ${ev.rate}%`,
    dateVariants(ev.date),
    accIndex
  ].join(' ');
}

function filterAccountsForContext(ctx) {
  const q = ctx.searchTerm || '';
  const type = ctx.filterType || 'all';
  const sort = ctx.sortBy || 'balanceDesc';

  let list = (ctx.data?.accounts || []).filter(a => {
    if (type !== 'all') {
      if (type === 'active' || type === 'closed' || type === 'archived') {
        if (a.status !== type) return false;
      } else if (a.type !== type) {
        return false;
      }
    }
    return matchesSearchIndex(buildAccountSearchIndex(a), q);
  });

  list = [...list].sort((a, b) => {
    const ca = accountCalc(a);
    const cb = accountCalc(b);
    if (sort === 'balanceDesc') return cb.principalBalance - ca.principalBalance;
    if (sort === 'balanceAsc') return ca.principalBalance - cb.principalBalance;
    if (sort === 'rateDesc') return Number(b.rate || 0) - Number(a.rate || 0);
    if (sort === 'rateAsc') return Number(a.rate || 0) - Number(b.rate || 0);
    if (sort === 'endDateAsc') return (a.endDate || '9999-12-31').localeCompare(b.endDate || '9999-12-31');
    if (sort === 'nameAsc') return String(a.name || '').localeCompare(String(b.name || ''), 'ru');
    return 0;
  });

  return list;
}

function filterBanksForContext(ctx) {
  const q = ctx.bankSearchTerm || '';
  const sort = ctx.bankSortBy || 'balanceDesc';

  const bankTotal = b =>
    (ctx.data?.accounts || [])
      .filter(a => a.bankId === b.id && a.status === 'active')
      .reduce((s, a) => s + accountCalc(a).principalBalance, 0);

  return (ctx.data?.banks || [])
    .filter(b => matchesSearchIndex(buildBankSearchIndex(b), q))
    .sort((a, b) => {
      if (sort === 'balanceDesc') return bankTotal(b) - bankTotal(a);
      if (sort === 'balanceAsc') return bankTotal(a) - bankTotal(b);
      if (sort === 'nameAsc') return String(a.name || '').localeCompare(String(b.name || ''), 'ru');
      return 0;
    });
}

function renderFilteredFallbackCards(items, kind) {
  if (!items.length) {
    return `
      <div class="empty">
        <div class="emoji">🔍</div>
        <strong>Ничего не найдено</strong>
        <p>Попробуйте изменить запрос или сбросить фильтры.</p>
      </div>
    `;
  }

  if (kind === 'accounts') {
    if (viewMode === 'list') {
      return `
        <div class="acc-rows-list">
          ${items.map(a => {
            const c = accountCalc(a);
            const b = data.banks.find(x => x.id === a.bankId);
            const accent = b?.color || '#3390ec';
            const sumStr = hideBalances ? '••••••' : formatMoney(c.principalBalance, a.currency);
            return `
              <div class="acc-row" data-account="${esc(a.id)}" style="--bank-accent:${esc(accent)}">
                <div class="acc-row-main">
                  <div class="acc-row-info">
                    <div class="acc-row-title-line">
                      <strong>${esc(a.name)}</strong>
                      <span class="pill blue">${esc(a.rate)}%</span>
                    </div>
                    <small>${esc(b?.name || 'Без банка')} · ${esc(TYPE_NAMES[a.type] || 'Вклад')}${a.endDate ? ` · до ${esc(formatDate(a.endDate))}` : ''}</small>
                  </div>
                </div>
                <div class="acc-row-right">
                  <div class="acc-row-money">
                    <b>${esc(sumStr)}</b>
                    <span class="small positive">${hideBalances ? '••••' : `+${esc(formatMoney(c.netProfit, a.currency))}`}</span>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    return `
      <div class="acc-cards-grid">
        ${items.map(a => {
          const c = accountCalc(a);
          const b = data.banks.find(x => x.id === a.bankId);
          const accent = b?.color || '#3390ec';
          const sumStr = hideBalances ? '••••••' : formatMoney(c.principalBalance, a.currency);
          const profitStr = hideBalances ? '••••' : `+${formatMoney(c.netProfit, a.currency)}`;
          const tags = String(a.tags || '').split(',').map(t => t.trim()).filter(Boolean);
          return `
            <div class="acc-card" data-account="${esc(a.id)}" style="--bank-accent:${esc(accent)}">
              <div class="acc-card-stripe"></div>
              <div class="acc-card-head">
                <div class="acc-card-bank">
                  <span class="color-dot" style="background:${esc(accent)}"></span>
                  <span>${esc(b?.name || 'Без банка')}</span>
                </div>
                <span class="pill">${esc(TYPE_NAMES[a.type] || 'Вклад')}</span>
              </div>
              <div class="acc-card-title">${esc(a.name)}</div>
              <div class="acc-card-money">
                <div class="acc-card-sum">${esc(sumStr)}</div>
                <div class="acc-card-rate">${esc(a.rate)}%</div>
              </div>
              <div class="acc-card-term">
                Открыт ${esc(formatDate(a.startDate))}${a.endDate ? ` · До ${esc(formatDate(a.endDate))}` : ''}
              </div>
              ${tags.length ? `<div class="acc-card-tags">${tags.map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
              <div class="acc-card-meta">
                <span>Доход к сроку</span>
                <span class="positive">${esc(profitStr)}</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  if (kind === 'banks') {
    return `
      <div class="bank-cards-grid">
        ${items.map(b => {
          const bankAccs = (data.accounts || []).filter(a => a.bankId === b.id && a.status === 'active');
          const total = bankAccs.reduce((s, a) => s + accountCalc(a).principalBalance, 0);
          const initial = (Array.from(b.name || 'Б')[0] || 'Б').toUpperCase();
          return `
            <div class="bank-card" data-open-bank="${esc(b.id)}">
              <div class="bank-card-top">
                <div class="bank-avatar" style="background:${esc(b.color || '#2563eb')}">${esc(initial)}</div>
                <div class="bank-card-info">
                  <strong>${esc(b.name)}</strong>
                  <small>Активных счетов: ${bankAccs.length} · ${hideBalances ? '••••••' : esc(formatMoney(total, 'RUB'))}</small>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  return '';
}

function applyUniversalSearch(html, ctx) {
  const activeQuery =
    page === 'accounts' ? searchTerm :
    page === 'banks' ? bankSearchTerm :
    page === 'calendar' ? calSearchTerm : '';

  if (!activeQuery || !activeQuery.trim()) return html;

  const tpl = document.createElement('template');
  tpl.innerHTML = html;

  if (page === 'accounts') {
    const allowedIds = new Set(filterAccountsForContext(ctx).map(a => a.id));
    const domNodes = tpl.content.querySelectorAll('[data-account]');
    if (domNodes.length) {
      let visibleCount = 0;
      domNodes.forEach(node => {
        if (allowedIds.has(node.dataset.account)) {
          visibleCount++;
        } else {
          node.remove();
        }
      });
      if (visibleCount === 0) {
        const container = tpl.content.querySelector('.acc-cards-grid, .acc-rows-list') || tpl.content.querySelector('.card:last-of-type');
        if (container) {
          container.innerHTML = `
            <div class="empty" style="grid-column:1/-1">
              <div class="emoji">🔍</div>
              <strong>Ничего не найдено</strong>
              <p>По запросу «${esc(activeQuery.trim())}» совпадений не найдено.</p>
            </div>
          `;
        }
      }
    } else {
      const matched = filterAccountsForContext(ctx);
      const emptyEl = tpl.content.querySelector('.empty');
      if (emptyEl && matched.length) {
        emptyEl.outerHTML = renderFilteredFallbackCards(matched, 'accounts');
      }
    }
  } else if (page === 'banks') {
    const allowedIds = new Set(filterBanksForContext(ctx).map(b => b.id));
    const domNodes = tpl.content.querySelectorAll('[data-open-bank]');
    if (domNodes.length) {
      let visibleCount = 0;
      domNodes.forEach(node => {
        if (allowedIds.has(node.dataset.openBank)) {
          visibleCount++;
        } else {
          node.remove();
        }
      });
      if (visibleCount === 0) {
        const container = tpl.content.querySelector('.bank-cards-grid, .bank-rows-list') || tpl.content.querySelector('.card:last-of-type');
        if (container) {
          container.innerHTML = `
            <div class="empty" style="grid-column:1/-1">
              <div class="emoji">🔍</div>
              <strong>Ничего не найдено</strong>
              <p>По запросу «${esc(activeQuery.trim())}» банков не найдено.</p>
            </div>
          `;
        }
      }
    } else {
      const matched = filterBanksForContext(ctx);
      const emptyEl = tpl.content.querySelector('.empty');
      if (emptyEl && matched.length) {
        emptyEl.outerHTML = renderFilteredFallbackCards(matched, 'banks');
      }
    }
  } else if (page === 'calendar') {
    const allEvs = collectAllCalendarEvents();
    const allowedAccIds = new Set(
      allEvs
        .filter(ev => matchesSearchIndex(buildCalendarEventSearchIndex(ev), activeQuery))
        .map(ev => ev.accountId)
    );
    const eventNodes = tpl.content.querySelectorAll('.event[data-account], .timeline-item[data-account]');
    if (eventNodes.length) {
      let visibleCount = 0;
      eventNodes.forEach(node => {
        if (allowedAccIds.has(node.dataset.account)) {
          visibleCount++;
        } else {
          node.remove();
        }
      });
      if (visibleCount === 0) {
        const listEl = tpl.content.querySelector('.event-list, .timeline');
        if (listEl) {
          listEl.innerHTML = `
            <div class="empty">
              <div class="emoji">🔍</div>
              <strong>Событий не найдено</strong>
              <p>По запросу «${esc(activeQuery.trim())}» совпадений нет.</p>
            </div>
          `;
        }
      }
    }
  }

  return tpl.innerHTML;
}

function enhanceSearchInputs() {
  const inputs = $$('.toolbar input[type="search"], .toolbar input[type="text"], #search, #bank-search, #cal-search');
  const seen = new Set();

  inputs.forEach(input => {
    if (!input || seen.has(input)) return;
    seen.add(input);

    let wrap = input.closest('.search-field-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'search-field-wrap';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
    }

    let clearBtn = wrap.querySelector('.search-clear-btn');
    if (!clearBtn) {
      clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'search-clear-btn';
      clearBtn.setAttribute('aria-label', 'Очистить поиск');
      clearBtn.title = 'Очистить';
      clearBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
          <path d="M18 6 6 18M6 6l12 12"/>
        </svg>
      `;
      wrap.appendChild(clearBtn);
    }

    const syncClearVisibility = () => {
      clearBtn.classList.toggle('visible', Boolean(input.value));
    };

    syncClearVisibility();
    input.addEventListener('input', syncClearVisibility);

    clearBtn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      input.value = '';
      if (input.id === 'search') searchTerm = '';
      else if (input.id === 'bank-search') bankSearchTerm = '';
      else if (input.id === 'cal-search') calSearchTerm = '';
      render();
      const restored = input.id ? document.getElementById(input.id) : null;
      restored?.focus();
    };
  });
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

function getContext() {
  return {
    data,
    hideBalances,
    viewMode,
    filterType,
    searchTerm,
    sortBy,
    bankSearchTerm,
    bankSortBy,
    calMonth,
    calSelectedDate,
    calSearchTerm,
    calFilterType,
    calFilterBank,
    calSortBy,
    save,
    log,
    persist,
    bankName,
    activeTaxLimit,
    accountCalc,
    activeAccounts,
    generateAccountMeta,
    collectAllCalendarEvents,
    eventRecords,
    markCalendarOutdated,
    openModal,
    closeModal
  };
}

const modals = createModalController({
  get data() { return data; },
  get hideBalances() { return hideBalances; },
  save,
  log,
  bankName,
  accountCalc,
  generateAccountMeta,
  markCalendarOutdated,
  openModal,
  closeModal
});

function render() {
  if (!data) return;
  const app = $('#app');

  const headerMeta = {
    dashboard: { title: 'Обзор', eyebrow: 'Сводка портфеля' },
    accounts: { title: 'Счета и вклады', eyebrow: 'Управление активами' },
    banks: { title: 'Банки', eyebrow: 'Страхование и лимиты' },
    history: { title: 'История', eyebrow: 'Хронология событий' },
    calendar: { title: 'Календарь', eyebrow: 'Напоминания и даты' },
    settings: { title: 'Настройки', eyebrow: 'Параметры и защита' }
  };

  const views = {
    dashboard: dashboardView,
    accounts: accountsView,
    banks: banksView,
    history: historyView,
    calendar: calendarView,
    settings: settingsView
  };

  const nowDate = new Date();
  const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(nowDate);
  const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(nowDate);
  const todayFormatted = `${weekday[0].toUpperCase()}${weekday.slice(1)}, ${dayMonth}`;
  const currentMeta = headerMeta[page] || headerMeta.dashboard;
  const profile = getProfileInfo();
  const ctx = getContext();

  const activeIdx = Math.max(0, navItems.findIndex(([id]) => id === page));

  const sidebarNavHTML = navItems
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${page === id ? 'active' : ''}">
        <span class="navicon">${icon}</span>
        ${label}
      </button>
    `)
    .join('');

  const mobileNavHTML = navItems
    .map(([id, icon, label]) => `
      <button type="button" data-page="${id}" class="${page === id ? 'active' : ''}">
        <span class="m-icon">${icon}</span>
        <span class="m-label">${label}</span>
      </button>
    `)
    .join('');

  const rawViewHTML = (views[page] || dashboardView)(ctx);
  const viewHTML = applyUniversalSearch(rawViewHTML, ctx);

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
            <small>${profile.rawName ? 'Профиль' : 'Указать имя'}</small>
          </span>
          <svg class="sidebar-profile-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 5 5 5-5 5"/></svg>
        </button>
      </aside>

      <main class="main">
        <header class="topbar">
          <div class="topbar-title-group">
            <div class="topbar-heading">
              <span class="topbar-eyebrow">${currentMeta.eyebrow}</span>
              <h1>${currentMeta.title}</h1>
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

        <section class="content">
          ${viewHTML}
        </section>
      </main>
    </div>

    <nav class="mobile-nav" aria-label="Навигация">
      <div class="mobile-nav-pill" id="mobile-nav-pill" style="--tab-count:${navItems.length};--active-idx:${activeIdx}">
        <div class="mobile-nav-indicator" id="mobile-nav-indicator" aria-hidden="true"></div>
        ${mobileNavHTML}
      </div>
    </nav>

    ${modalStack.length ? modalStack[modalStack.length - 1].html : ''}
  `;

  wire();
}

function bindMobileNavSlider() {
  const pill = $('#mobile-nav-pill');
  const indicator = $('#mobile-nav-indicator');
  if (!pill || !indicator) return;

  const buttons = $$('button[data-page]', pill);
  const count = buttons.length;
  if (!count) return;

  let dragging = false;
  let moved = false;
  let startX = 0;
  let previewIdx = navItems.findIndex(([id]) => id === page);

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
    const rawOffset = clientX - rect.left - 4 - tabW / 2;
    const clampedOffset = Math.max(0, Math.min(innerWidth - tabW, rawOffset));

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
    if (!moved && Math.abs(e.clientX - startX) > 6) {
      moved = true;
    }
    if (!moved) return;

    const idx = getIndexFromClientX(e.clientX);
    if (idx !== previewIdx) {
      previewIdx = idx;
      if (navigator.vibrate) navigator.vibrate(8);
    }
    setIndicatorPosition(e.clientX, idx);
  });

  const finishDrag = e => {
    if (!dragging) return;
    dragging = false;
    pill.classList.remove('is-dragging');
    indicator.style.transition = '';
    indicator.style.transform = '';

    if (moved) {
      const targetPage = navItems[previewIdx]?.[0];
      if (targetPage && targetPage !== page) {
        modalStack = [];
        page = targetPage;
        render();
      } else {
        const currentIdx = navItems.findIndex(([id]) => id === page);
        buttons.forEach((btn, i) => btn.classList.toggle('active', i === currentIdx));
      }
    }
  };

  pill.addEventListener('pointerup', finishDrag);
  pill.addEventListener('pointercancel', finishDrag);
}

function wire() {
  $$('[data-alarm-day]').forEach(btn => {
    btn.onclick = () => btn.classList.toggle('active');
  });
  $$('[data-page]').forEach(b => (b.onclick = () => {
    modalStack = [];
    page = b.dataset.page;
    render();
  }));
  $$('[data-action]').forEach(b => (b.onclick = () => action(b.dataset.action, b.dataset.id)));
  $$('[data-view-mode]').forEach(b => (b.onclick = () => {
    const mode = b.dataset.viewMode;
    if (mode === 'cards' || mode === 'list') {
      viewMode = mode;
      localStorage.setItem('dt_view_mode', viewMode);
      render();
    }
  }));
  $$('[data-account]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openDetailView(el.dataset.account);
  }));
  $$('[data-history-item]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openHistoryDetailView(el.dataset.historyItem);
  }));
  $$('[data-edit-bank]').forEach(b => (b.onclick = () => modals.openBankForm(b.dataset.editBank)));
  $$('[data-open-bank]').forEach(el => (el.onclick = e => {
    if (e.target.closest('button, a')) return;
    modals.openBankAccountsModal(el.dataset.openBank);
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
  $$('[data-edit-account]').forEach(b => (b.onclick = () => modals.openAccountForm(b.dataset.editAccount)));
  $$('[data-tx]').forEach(b => (b.onclick = () => modals.openTransactionForm(b.dataset.tx, b.dataset.txtype)));
  $$('[data-calendar-add]').forEach(b => (b.onclick = e => {
    e.stopPropagation();
    calendarExport(b.dataset.calendarAdd, b.dataset.caltype);
  }));
  $$('[data-cal-date]').forEach(b => (b.onclick = () => {
    const clicked = b.dataset.calDate;
    calSelectedDate = calSelectedDate === clicked ? null : clicked;
    render();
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
    render();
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
  if ($('#bank-search')) {
    $('#bank-search').oninput = e => {
      bankSearchTerm = e.target.value;
      const pos = e.target.selectionStart;
      render();
      $('#bank-search')?.focus();
      $('#bank-search')?.setSelectionRange(pos, pos);
    };
  }
  if ($('#cal-search')) {
    $('#cal-search').oninput = e => {
      calSearchTerm = e.target.value;
      const pos = e.target.selectionStart;
      render();
      $('#cal-search')?.focus();
      $('#cal-search')?.setSelectionRange(pos, pos);
    };
  }

  enhanceSearchInputs();
  enhanceSelects();
  bindMobileNavSlider();

  if ($('#type-filter')) $('#type-filter').onchange = e => { filterType = e.target.value; render(); };
  if ($('#sort')) $('#sort').onchange = e => { sortBy = e.target.value; render(); };
  if ($('#bank-sort')) $('#bank-sort').onchange = e => { bankSortBy = e.target.value; render(); };
  if ($('#cal-type-filter')) $('#cal-type-filter').onchange = e => { calFilterType = e.target.value; render(); };
  if ($('#cal-bank-filter')) $('#cal-bank-filter').onchange = e => { calFilterBank = e.target.value; render(); };
  if ($('#cal-sort')) $('#cal-sort').onchange = e => { calSortBy = e.target.value; render(); };

  const back = $('#modal-backdrop');
  if (back) {
    back.onclick = e => { if (e.target === back) closeModal(); };
    bindModalGestures(closeModal);
  }
}

function exportAll() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timePart = `${pad(now.getHours())}-${pad(now.getMinutes())}`;

  const rawName = String(data?.settings?.profile?.name || '').trim();
  const profileSlug = (rawName || 'profile')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-z0-9а-я]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'profile';

  const fileName = `capital-${profileSlug}-${datePart}_${timePart}.json`;

  downloadJSON(makeBackup(data), fileName);

  data.settings.lastBackupAt = now.toISOString();
  data.settings.backupLog ??= [];
  data.settings.backupLog.unshift({
    date: now.toISOString(),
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
      const meta = extractBackupMeta(parsed, file.name);

      confirmModal({
        title: isReplace ? 'Заменить данные из файла?' : 'Объединить данные из файла?',
        message: isReplace
          ? 'Все текущие банки, счета, операции и история на устройстве будут полностью заменены данными из выбранного JSON-файла.'
          : 'Записи из файла будут объединены с текущими по ID. При совпадении сохранится более свежая версия.',
        details: renderBackupMetaCardHTML(meta),
        confirmLabel: isReplace ? 'Заменить' : 'Объединить',
        danger: isReplace,
        onConfirm: () => {
          data = isReplace ? { ...blankData(), ...parsed.data } : mergeData(data, parsed.data);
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
    description: details ? `Сумма: ${formatMoney(accountCalc(a).principalBalance, a.currency)}; ставка: ${a.rate}%` : '',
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
  const rows = [['Название', 'Банк', 'Тип', 'Сумма вклада', 'Валюта', 'Ставка', 'Дата открытия', 'Дата окончания', 'Прибыль к сроку', 'Статус']];
  for (const a of data.accounts) {
    const c = accountCalc(a);
    rows.push([a.name, bankName(a.bankId), a.type, (c.principalBalance / 100).toFixed(2), a.currency, a.rate, a.startDate, a.endDate || '', (c.netProfit / 100).toFixed(2), a.status]);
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

function action(act, id) {
  switch (act) {
    case 'open-profile': openProfileModal(); break;
    case 'add-account': modals.openAccountForm(); break;
    case 'add-bank': modals.openBankForm(); break;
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
      if (active.length === 1) return modals.openTransactionForm(active[0].id, 'deposit');
      openModal(
        'Выберите счёт для пополнения',
        `<div class="form-grid">
          <label class="wide">Счёт или вклад
            <select name="accId">
              ${active.map(a => `<option value="${a.id}">${esc(a.name)} (${esc(bankName(a.bankId))}) — ${formatMoney(accountCalc(a).principalBalance, a.currency)}</option>`).join('')}
            </select>
          </label>
        </div>`,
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
      log(id, 'edit', accountCalc(a).principalBalance, accountCalc(a).principalBalance, 'Счёт архивирован');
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
          log(id, 'close', accountCalc(a).principalBalance, accountCalc(a).principalBalance, 'Счёт закрыт');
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
          setSessionPin('');
          localStorage.removeItem('dt_vault');
          localStorage.removeItem('dt_pin_len');
          disableBiometrics();
          location.reload();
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
  const app = $('#app');
  if (hasVault()) {
    const savedSessionPin = getSessionPin();
    if (savedSessionPin) {
      try {
        const decrypted = await decryptData(readVault(), savedSessionPin);
        data = { ...blankData(), ...decrypted };
        password = savedSessionPin;
        render();
        scheduleLock();
        if (!data.onboarded) onboarding();
        return;
      } catch {
        setSessionPin('');
      }
    }
    lockScreen(true);
    return;
  }

  setSessionPin('');

  const showPinCreator = (importedBackup = null, importedMeta = null) => {
    detachLockKeys();
    let step = 1;
    let firstPin = '';
    let currentPin = '';
    const maxLen = 6;

    app.innerHTML = `
      <div class="lock-screen">
        <div class="lock-card">
          <div class="brandmark">${appLogoSVG}</div>
          <h1 id="setup-title">Придумайте PIN-код</h1>
          <p id="setup-desc">Введите от 4 до 6 цифр для защиты данных на устройстве.</p>
          ${importedMeta ? renderBackupMetaCardHTML(importedMeta) : ''}
          <div class="pin-dots" id="pin-dots"></div>
          ${renderKeypadHTML()}
          <div class="pin-submit-row" id="pin-next-row" style="display:none">
            <button type="button" class="primary" id="pin-next-btn">Продолжить</button>
          </div>
          <div class="pin-submit-row" id="pin-reset-row" style="display:none">
            <button type="button" class="ghost" id="pin-reset-step">Задать другой PIN-код</button>
          </div>
          <div class="pin-submit-row" style="margin-top:10px">
            <button type="button" class="ghost" id="pin-back-welcome" style="font-size:13px">← Назад к выбору входа</button>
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
      [...dotsEl.children].forEach((dot, i) => dot.classList.toggle('filled', i < currentPin.length));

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
      setSessionPin(firstPin);
      localStorage.setItem('dt_pin_len', String(firstPin.length));
      if (importedBackup) {
        data = { ...blankData(), ...importedBackup.data, onboarded: true };
      } else {
        data = blankData();
      }
      writeVault(await encryptData(data, password));
      render();
      scheduleLock();
      if (importedBackup) {
        toast(`Профиль «${importedMeta?.profileName || 'Профиль'}» восстановлен`);
      } else {
        toast('Защищённое хранилище создано');
        onboarding();
      }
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
    $('#pin-back-welcome').onclick = () => showWelcomeChoice();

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
  };

  const showWelcomeChoice = () => {
    detachLockKeys();
    app.innerHTML = `
      <div class="lock-screen">
        <div class="lock-card">
          <div class="brandmark">${appLogoSVG}</div>
          <h1>Добро пожаловать</h1>
          <p>Восстановите данные из резервной копии JSON или начните с чистого профиля.</p>

          <div style="display:flex;flex-direction:column;gap:10px;margin:20px 0 14px">
            <button type="button" class="primary" id="welcome-import-btn" style="width:100%;justify-content:center">
              Загрузить JSON-бэкап
            </button>
            <button type="button" id="welcome-new-btn" style="width:100%;justify-content:center">
              Новый пользователь
            </button>
          </div>

          <p class="small">Все данные шифруются локально на вашем устройстве и никуда не передаются.</p>
        </div>
      </div>
    `;

    $('#welcome-new-btn').onclick = () => showPinCreator(null, null);

    $('#welcome-import-btn').onclick = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = async () => {
        try {
          const file = input.files[0];
          if (!file) return;
          const parsed = validateBackup(JSON.parse(await file.text()));
          const meta = extractBackupMeta(parsed, file.name);
          showPinCreator(parsed, meta);
        } catch (e) {
          toast(e.message || 'Не удалось прочитать JSON-файл');
        }
      };
      input.click();
    };
  };

  showWelcomeChoice();
}

function lockScreen(autoBio = false) {
  detachLockKeys();
  setSessionPin('');
  password = '';
  data = null;
  const bioReady = hasBiometrics();
  const savedLen = Number(localStorage.getItem('dt_pin_len')) || 4;
  let entered = '';
  let busy = false;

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
            Старое зашифрованное хранилище будет удалено с этого устройства, и откроется экран первого входа.
          </p>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="ghost" id="cancel-empty-account" style="min-height:34px;padding:6px 12px;font-size:13px">Отмена</button>
            <button type="button" class="danger" id="confirm-empty-account" style="min-height:34px;padding:6px 12px;font-size:13px">Сбросить</button>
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
    [...dotsEl.children].forEach((dot, i) => dot.classList.toggle('filled', i < entered.length));
    submitRow.style.display = (entered.length >= 4 && entered.length !== savedLen) ? 'flex' : 'none';
  };

  const tryUnlock = async pinToTry => {
    if (busy || pinToTry.length < 4) return;
    busy = true;
    try {
      const decrypted = await decryptData(readVault(), pinToTry);
      detachLockKeys();
      localStorage.setItem('dt_pin_len', String(pinToTry.length));
      data = { ...blankData(), ...decrypted };
      password = pinToTry;
      setSessionPin(pinToTry);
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
      data = { ...blankData(), ...res.data };
      password = res.password;
      setSessionPin(res.password);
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
  $('#pin-unlock-submit').onclick = () => tryUnlock(entered);

  $('#pin-empty-account').onclick = () => {
    emptyConfirmBox.style.display = emptyConfirmBox.style.display === 'none' ? 'block' : 'none';
  };
  $('#cancel-empty-account').onclick = () => { emptyConfirmBox.style.display = 'none'; };
  $('#confirm-empty-account').onclick = () => {
    detachLockKeys();
    setSessionPin('');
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
    modals.openAccountForm();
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
    setSessionPin(nextP);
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

function installSwipeRefresh() {
  const THRESHOLD = 80;
  const MAX_PULL = 115;

  const badge = document.createElement('div');
  badge.id = 'swipe-refresh-badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.style.cssText = [
    'position:fixed',
    'left:50%',
    'z-index:55',
    'display:inline-flex',
    'align-items:center',
    'gap:8px',
    'padding:8px 14px',
    'border-radius:999px',
    'background:var(--surface)',
    'color:var(--text)',
    'border:1px solid var(--border)',
    'box-shadow:0 8px 24px rgba(0,0,0,0.16)',
    'font-size:13px',
    'font-weight:600',
    'pointer-events:none',
    'opacity:0',
    'transform:translate(-50%, 0) scale(0.9)',
    'transition:opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)'
  ].join(';');

  badge.innerHTML = `
    <svg id="sr-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="transition:transform 0.2s ease;flex:none">
      <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
      <polyline points="21 3 21 9 15 9"/>
    </svg>
    <span id="sr-text">Обновить</span>
  `;
  document.body.appendChild(badge);

  const iconEl = badge.querySelector('#sr-icon');
  const textEl = badge.querySelector('#sr-text');

  let mode = null;
  let startY = 0;
  let startX = 0;
  let pull = 0;
  let readyVibrated = false;
  let reloading = false;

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
    pull = 0;
    mode = null;
    readyVibrated = false;
  };

  document.addEventListener('touchstart', e => {
    if (reloading || !data || modalStack.length > 0) return;
    if (e.touches.length !== 1) return;
    if (e.target.closest('.modal-backdrop, .tg-select-menu, .rate-wheel, .mobile-nav-pill, input, textarea, select')) return;

    const t = e.touches[0];
    startY = t.clientY;
    startX = t.clientX;
    pull = 0;
    readyVibrated = false;

    if (isAtBottom() && !isAtTop()) {
      mode = 'bottom';
    } else if (isAtTop() && isAtBottom()) {
      mode = 'both';
    } else if (isAtTop()) {
      mode = 'top';
    } else {
      mode = null;
    }
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!mode || reloading || !data || modalStack.length > 0) return;
    const t = e.touches[0];
    const dy = t.clientY - startY;
    const dx = t.clientX - startX;

    if (Math.abs(dx) > Math.abs(dy) && pull === 0) {
      mode = null;
      return;
    }

    if (mode === 'both') {
      if (dy > 10) mode = 'top';
      else if (dy < -10) mode = 'bottom';
      else return;
    }

    if (mode === 'top') {
      if (dy <= 0 || !isAtTop()) {
        if (pull > 0) resetBadge();
        return;
      }
      pull = Math.min(MAX_PULL, dy * 0.55);
      const ready = pull >= THRESHOLD;
      if (ready && !readyVibrated) {
        readyVibrated = true;
        if (navigator.vibrate) navigator.vibrate(12);
      } else if (!ready) {
        readyVibrated = false;
      }

      badge.style.top = `calc(14px + env(safe-area-inset-top) + ${Math.round(pull * 0.45)}px)`;
      badge.style.bottom = 'auto';
      badge.style.opacity = String(Math.min(1, pull / 32));
      badge.style.transform = `translate(-50%, 0) scale(${ready ? 1 : 0.94})`;
      iconEl.style.transform = `rotate(${Math.round((pull / THRESHOLD) * 220)}deg)`;
      textEl.textContent = ready ? 'Отпустите для обновления' : 'Потяните для обновления';
    } else if (mode === 'bottom') {
      if (dy >= 0 || !isAtBottom()) {
        if (pull > 0) resetBadge();
        return;
      }
      pull = Math.min(MAX_PULL, -dy * 0.55);
      const ready = pull >= THRESHOLD;
      if (ready && !readyVibrated) {
        readyVibrated = true;
        if (navigator.vibrate) navigator.vibrate(12);
      } else if (!ready) {
        readyVibrated = false;
      }

      badge.style.top = 'auto';
      badge.style.bottom = `calc(76px + env(safe-area-inset-bottom) + ${Math.round(pull * 0.45)}px)`;
      badge.style.opacity = String(Math.min(1, pull / 32));
      badge.style.transform = `translate(-50%, 0) scale(${ready ? 1 : 0.94})`;
      iconEl.style.transform = `rotate(${Math.round((pull / THRESHOLD) * 220)}deg)`;
      textEl.textContent = ready ? 'Отпустите для обновления' : 'Свайп вверх для обновления';
    }
  }, { passive: true });

  const handleTouchEnd = () => {
    if (!mode || reloading) return;
    if (pull >= THRESHOLD) {
      reloading = true;
      textEl.textContent = 'Обновление...';
      iconEl.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
        { duration: 650, iterations: Infinity }
      );
      if (navigator.vibrate) navigator.vibrate(15);
      save();
      setTimeout(() => location.reload(), 180);
    } else {
      resetBadge();
    }
  };

  document.addEventListener('touchend', handleTouchEnd, { passive: true });
  document.addEventListener('touchcancel', resetBadge, { passive: true });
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
      if (page === 'banks') {
        $('#bank-search')?.focus();
      } else if (page === 'calendar') {
        $('#cal-search')?.focus();
      } else {
        page = 'accounts';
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
installSwipeRefresh();
>>>>>>> ed7b04975f5548e3adba6dc3ddb9de0b1d08e663
setup();