<<<<<<< HEAD
import {
  formatMoney, formatDate, daysTo,
  getAnnualTaxLimit, CBR_MAX_RATES, ASV_INSURANCE_LIMIT
} from '../core/calculations.js';
import { hasBiometrics } from '../core/security.js';
import {
  esc, today, TYPE_NAMES,
  accountDurationDays, formatTermText, accountRemainingBadge
} from '../core/utils.js';
import { navIcons } from './components.js';

function normalizeSearch(val) {
  return String(val ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function moneySearchTokens(cents, currency = 'RUB') {
  const num = Number(cents || 0) / 100;
  const fixed = num.toFixed(2);
  const intPart = Math.round(num);
  return [
    formatMoney(cents, currency),
    fixed,
    fixed.replace('.', ','),
    String(intPart),
    String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  ].join(' ');
}

function dateSearchTokens(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${iso} ${parts[2]}.${parts[1]}.${parts[0]} ${formatDate(iso)}`;
}

function currencySearchTokens(curr) {
  const map = {
    RUB: 'rub руб рублей ₽',
    USD: 'usd доллар долларов $',
    EUR: 'eur евро €',
    GBP: 'gbp фунт фунтов £',
    CHF: 'chf франк франков',
    CNY: 'cny юань юаней ¥'
  };
  return map[curr] || String(curr || '');
}

function matchesAnyInfo(parts, query) {
  const tokens = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;

  const hay = normalizeSearch(parts.flat().filter(Boolean).join(' '));
  const compactHay = hay.replace(/[\s\u00a0]+/g, '');

  return tokens.every(tok => {
    if (hay.includes(tok)) return true;
    const dotTok = tok.replace(/,/g, '.');
    if (dotTok !== tok && hay.includes(dotTok)) return true;
    const digits = tok.replace(/[^\d.,]/g, '').replace(/,/g, '.');
    if (digits.length >= 2 && compactHay.includes(digits)) return true;
    return false;
  });
}

function accountSearchParts(a, data, bankName, accountCalc) {
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const statusMap = {
    active: 'активный действующий',
    closed: 'закрытый закрыт',
    archived: 'архивный архив'
  };
  const accTxs = (data.transactions || []).filter(t => t.accountId === a.id);
  const accHist = (data.history || []).filter(h => h.accountId === a.id);

  return [
    a.name,
    bankName(a.bankId),
    bankObj?.comment,
    a.type,
    TYPE_NAMES[a.type],
    a.comment,
    a.note,
    a.description,
    ...(Array.isArray(a.tags) ? a.tags : [a.tags]),
    a.currency,
    currencySearchTokens(a.currency),
    `${a.rate} ${a.rate}% ${String(a.rate).replace('.', ',')}%`,
    moneySearchTokens(c.principalBalance, a.currency),
    moneySearchTokens(c.finalBalance, a.currency),
    moneySearchTokens(c.netProfit, a.currency),
    moneySearchTokens(a.initialAmount, a.currency),
    dateSearchTokens(a.startDate),
    dateSearchTokens(a.endDate),
    dateSearchTokens(a.nextInterestDate),
    dateSearchTokens(a.closedAt),
    statusMap[a.status] || a.status,
    a.capitalization ? 'капитализация' : 'без капитализации',
    a.replenishable ? 'пополняемый' : '',
    a.withdrawable ? 'со снятием' : '',
    ...accTxs.map(t => `${t.comment || ''} ${moneySearchTokens(t.amount, a.currency)} ${dateSearchTokens(t.date)}`),
    ...accHist.map(h => `${h.comment || ''} ${dateSearchTokens(h.date)}`)
  ];
}

function viewToggleHTML(viewMode) {
  return `
    <div class="view-toggle" role="group" aria-label="Режим отображения">
      <button type="button" class="view-toggle-btn ${viewMode === 'cards' ? 'active' : ''}" data-view-mode="cards" title="Карточки" aria-label="Вид: карточки">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>
          <rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
        </svg>
      </button>
      <button type="button" class="view-toggle-btn ${viewMode === 'list' ? 'active' : ''}" data-view-mode="list" title="Список" aria-label="Вид: список">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/>
          <circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>
        </svg>
      </button>
    </div>
  `;
}

export function accountCardItem(a, ctx, calendarEvent = null) {
  const { data, hideBalances, bankName, accountCalc } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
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
        <div class="acc-card-sum">${mask(formatMoney(c.principalBalance, a.currency))}</div>
        <div class="acc-card-rate">${Number(a.rate || 0).toFixed(2)}%</div>
      </div>

      <div class="acc-card-term">${esc(termText)}</div>

      <div class="acc-card-meta">
        <span>К концу срока: <b class="positive">+${mask(formatMoney(c.netProfit, a.currency))}</b></span>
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

export function accountRowItem(a, ctx, calendarEvent = null) {
  const { data, hideBalances, bankName, accountCalc } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const bankColor = bankObj?.color || '#3390ec';
  const badge = accountRemainingBadge(a, calendarEvent?.date || null);
  const dateInfo = calendarEvent
    ? `${esc(calendarEvent.typeLabel)} · ${formatDate(calendarEvent.date)}`
    : (a.endDate ? `до ${formatDate(a.endDate)}` : 'без срока');

  return `
    <div class="acc-row" data-account="${a.id}" style="--bank-accent:${esc(bankColor)}">
      <div class="acc-row-main">
        <span class="color-dot" style="background:${esc(bankColor)}"></span>
        <div class="acc-row-info">
          <div class="acc-row-title-line">
            <strong>${esc(a.name)}</strong>
            <span class="pill ${badge.cls}">${badge.text}</span>
          </div>
          <small>${esc(bankName(a.bankId))} · ${Number(a.rate || 0).toFixed(2)}% · ${dateInfo}</small>
        </div>
      </div>

      <div class="acc-row-right">
        <div class="acc-row-money">
          <b>${mask(formatMoney(c.principalBalance, a.currency))}</b>
          <span class="positive small">+${mask(formatMoney(c.netProfit, a.currency))}</span>
        </div>
        ${calendarEvent ? `
          <button type="button" class="ghost acc-row-ics" data-calendar-add="${a.id}" data-caltype="${calendarEvent.type}" title="Добавить в календарь (.ics)">.ics</button>
        ` : ''}
      </div>
    </div>
  `;
}

export function dashboardView(ctx) {
  const { data, hideBalances, activeAccounts, accountCalc, bankName, activeTaxLimit, eventRecords } = ctx;
  const accounts = activeAccounts();
  const sortedByBiggest = [...accounts].sort(
    (a, b) => accountCalc(b).principalBalance - accountCalc(a).principalBalance
  );

  const mask = str => (hideBalances ? '••••••' : str);
  const currentYear = new Date().getFullYear();

  const totals = {};
  accounts.forEach(a => {
    totals[a.currency] = (totals[a.currency] || 0) + accountCalc(a).principalBalance;
  });
  const currencies = Object.entries(totals);
  const primaryCurrency = totals[data.settings.currency] !== undefined
    ? data.settings.currency
    : (currencies[0]?.[0] || data.settings.currency || 'RUB');
  const primaryTotal = totals[primaryCurrency] || 0;

  const primaryAccounts = accounts.filter(a => a.currency === primaryCurrency);
  const profitEndOfTerm = primaryAccounts.reduce((s, a) => s + accountCalc(a).netProfit, 0);
  const taxableInterest = primaryAccounts
    .filter(a => !(a.currency === 'RUB' && Number(a.rate || 0) <= 1))
    .reduce((s, a) => s + accountCalc(a).interest, 0);

  const weightedRate = primaryTotal > 0
    ? primaryAccounts.reduce((s, a) => s + accountCalc(a).principalBalance * Number(a.rate || 0), 0) / primaryTotal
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
    cur.sum += calc.principalBalance;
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
        .reduce((s, a) => s + accountCalc(a).principalBalance, 0)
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

  const banksCardHTML = primaryAccounts.length ? `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Распределение по банкам</h2>
          <p>Лимит страхования АСВ 1 400 000 ₽ на один банк</p>
        </div>
      </div>
      <div class="stacked-bar">
        ${bankStats.map(b => {
          const pct = primaryTotal > 0 ? (b.sum / primaryTotal) * 100 : 0;
          return `<span style="width:${pct.toFixed(2)}%;background:${esc(b.color)}" title="${esc(b.name)}: ${pct.toFixed(1)}%"></span>`;
        }).join('')}
      </div>
      <div class="legend-list" style="gap:10px">
        ${bankStats.map(b => {
          const pct = primaryTotal > 0 ? Math.round((b.sum / primaryTotal) * 100) : 0;
          const isNamedBank = b.id !== 'none' && primaryCurrency === 'RUB';
          const asvPct = Math.min(100, Math.round((b.sum / ASV_INSURANCE_LIMIT) * 100));
          const asvLeft = ASV_INSURANCE_LIMIT - b.sum;
          return `
            <div class="bank-legend-item" ${b.id !== 'none' ? `data-open-bank="${esc(b.id)}"` : ''}>
              <div class="legend-row">
                <span class="color-dot" style="background:${esc(b.color)}"></span>
                <span class="legend-name">${esc(b.name)}</span>
                <span class="muted small">${pct}%</span>
                <b>${mask(formatMoney(b.sum, primaryCurrency))}</b>
              </div>
              ${isNamedBank ? `
                <div style="margin-top:6px;padding-left:21px">
                  <div class="row-between small" style="margin-bottom:4px">
                    <span class="muted">${asvLeft >= 0 ? 'До лимита АСВ 1,4 млн ₽' : 'Превышение лимита АСВ'}</span>
                    <span class="${asvLeft < 0 ? 'negative' : 'muted'}">
                      ${asvLeft >= 0 ? `осталось ${mask(formatMoney(asvLeft, 'RUB'))}` : `+${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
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
  ` : '';

  const activeAccountsCardHTML = `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Активные вклады (${sortedByBiggest.length})</h2>
          <p>Сумма вклада и прибыль к концу срока</p>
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
              <b>${mask(formatMoney(c.principalBalance, a.currency))}</b>
              <div class="positive small">+${mask(formatMoney(c.netProfit, a.currency))} к сроку</div>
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
  `;

  const eventsCardHTML = `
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
  `;

  const structureTaxCardHTML = primaryAccounts.length ? `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Структура и налог (${currentYear})</h2>
          <p>Лимит: 1 млн ₽ × ${cbrPeakRate}% (пик ЦБ) = ${formatMoney(taxLimit, 'RUB')}</p>
        </div>
      </div>
      <div class="type-bars">
        ${typeStats.map(t => {
          const pct = primaryTotal > 0 ? Math.round((t.sum / primaryTotal) * 100) : 0;
          return `
            <div class="type-row">
              <div class="row-between small">
                <span><b>${t.label}</b> · ${pct}%</span>
                <span>${mask(formatMoney(t.sum, primaryCurrency))}</span>
              </div>
              <div class="progress"><span style="width:${pct}%"></span></div>
            </div>`;
        }).join('')}
      </div>
      ${primaryCurrency === 'RUB' && taxLimit > 0 ? `
        <div class="tax-box">
          <div class="row-between small">
            <span class="muted">Проценты за год / необлагаемый лимит</span>
            <b>${mask(formatMoney(taxableInterest, 'RUB'))} / ${formatMoney(taxLimit, 'RUB')}</b>
          </div>
          <div class="progress" style="margin-top:7px">
            <span style="width:${taxPct}%;background:${taxableInterest > taxLimit ? 'var(--red)' : taxPct > 75 ? 'var(--yellow)' : 'var(--green)'}"></span>
          </div>
          <div class="row-between small" style="margin-top:7px;margin-bottom:0">
            ${taxableInterest > taxLimit
              ? `<span class="negative">Налог 13% с превышения: ~${mask(formatMoney(estimatedTax, 'RUB'))}</span><span class="muted">уплата до 01.12.${currentYear + 1}</span>`
              : `<span class="muted">До налога ещё: ${mask(formatMoney(taxRemaining, 'RUB'))}</span><span class="muted">ставка ≤ 1% не облагается</span>`}
          </div>
        </div>
      ` : ''}
    </div>
  ` : '';

  return `
    <div class="hero-wallet">
      <div class="hero-top">
        <div>
          <div class="hero-label">Общий капитал (без процентов) · ${primaryCurrency}</div>
          <div class="hero-balance">${mask(formatMoney(primaryTotal, primaryCurrency))}</div>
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
            <span class="hero-curr-pill">${c}: <b>${mask(formatMoney(v, c))}</b></span>
          `).join('')}
        </div>
      ` : ''}

      <div class="hero-metrics">
        <div class="hero-metric">
          <span>Проценты к сроку</span>
          <strong>+${mask(formatMoney(profitEndOfTerm, primaryCurrency))}</strong>
        </div>
        <div class="hero-metric">
          <span>В месяц (~)</span>
          <strong>+${mask(formatMoney(monthlyIncome, primaryCurrency))}</strong>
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

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      ${banksCardHTML}
      ${activeAccountsCardHTML}
    </div>

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      ${eventsCardHTML}
      ${structureTaxCardHTML}
    </div>`;
}

export function accountsView(ctx) {
  const { data, filterType, searchTerm, sortBy, viewMode = 'cards', bankName, accountCalc } = ctx;
  let arr = data.accounts
    .filter(a => filterType === 'all' || a.type === filterType)
    .filter(a => matchesAnyInfo(accountSearchParts(a, data, bankName, accountCalc), searchTerm));

  if (sortBy === 'balanceDesc') {
    arr.sort((a, b) => accountCalc(b).principalBalance - accountCalc(a).principalBalance);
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
          <h2>Активы и продукты</h2>
          <p>${arr.length} ${arr.length === 1 ? 'счёт' : arr.length < 5 ? 'счёта' : 'счетов'}</p>
        </div>
        <button class="primary" data-action="add-account">＋ Новый счёт</button>
      </div>

      <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
        <input id="search" placeholder="Поиск по названию, сумме, банку, тегу…" value="${esc(searchTerm)}">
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
        ${viewToggleHTML(viewMode)}
      </div>

      ${arr.length ? (viewMode === 'list' ? `
        <div class="acc-rows-list">
          ${arr.map(a => accountRowItem(a, ctx)).join('')}
        </div>
      ` : `
        <div class="acc-cards-grid">
          ${arr.map(a => accountCardItem(a, ctx)).join('')}
        </div>
      `) : `
        <div class="empty">
          <div class="emoji">▤</div>
          <strong>${data.accounts.length ? 'Ничего не найдено' : 'Пока нет вкладов и счетов'}</strong>
          <span>${data.accounts.length ? 'Попробуйте изменить запрос или сбросить фильтры.' : 'Добавьте первый продукт, чтобы начать учёт.'}</span>
          ${!data.accounts.length ? `<p><button class="primary" data-action="add-account">Добавить первый</button></p>` : ''}
        </div>
      `}
    </div>
  `;
}

export function banksView(ctx) {
  const { data, hideBalances, activeAccounts, accountCalc, bankName, bankSearchTerm = '', bankSortBy = 'balanceDesc', viewMode = 'cards' } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const active = activeAccounts();

  const items = data.banks
    .filter(b => {
      const allBankAccs = data.accounts.filter(a => a.bankId === b.id);
      const totalRub = active
        .filter(x => x.bankId === b.id && x.currency === 'RUB')
        .reduce((s, x) => s + accountCalc(x).principalBalance, 0);

      const parts = [
        b.name,
        b.comment,
        b.url,
        moneySearchTokens(totalRub, 'RUB'),
        `${allBankAccs.length} счетов вкладов`,
        ...allBankAccs.flatMap(a => accountSearchParts(a, data, bankName, accountCalc))
      ];
      return matchesAnyInfo(parts, bankSearchTerm);
    })
    .map(b => {
      const allBankAccs = data.accounts.filter(a => a.bankId === b.id);
      const bankAccs = active.filter(x => x.bankId === b.id && x.currency === 'RUB');
      const bankTotal = bankAccs.reduce((s, x) => s + accountCalc(x).principalBalance, 0);
      const asvLeft = ASV_INSURANCE_LIMIT - bankTotal;
      return {
        bank: b,
        allCount: allBankAccs.length,
        totalRub: bankTotal,
        asvLeft
      };
    });

  if (bankSortBy === 'balanceDesc') {
    items.sort((a, b) => b.totalRub - a.totalRub || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'balanceAsc') {
    items.sort((a, b) => a.totalRub - b.totalRub || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'asvFreeDesc') {
    items.sort((a, b) => b.asvLeft - a.asvLeft || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'accountsDesc') {
    items.sort((a, b) => b.allCount - a.allCount || b.totalRub - a.totalRub);
  } else if (bankSortBy === 'name') {
    items.sort((a, b) => a.bank.name.localeCompare(b.bank.name, 'ru'));
  }

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Финансовые организации</h2>
          <p>${items.length} ${items.length === 1 ? 'банк' : items.length < 5 ? 'банка' : 'банков'} · страховка АСВ до 1 400 000 ₽ в каждом</p>
        </div>
        <button class="primary" data-action="add-bank">＋ Добавить</button>
      </div>

      ${data.banks.length ? `
        <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
          <input id="bank-search" placeholder="Поиск по банку, сумме, вкладу, комментарию…" value="${esc(bankSearchTerm)}">
          <select id="bank-sort">
            <option value="balanceDesc" ${bankSortBy === 'balanceDesc' ? 'selected' : ''}>По сумме (крупные)</option>
            <option value="balanceAsc" ${bankSortBy === 'balanceAsc' ? 'selected' : ''}>По сумме (меньшие)</option>
            <option value="asvFreeDesc" ${bankSortBy === 'asvFreeDesc' ? 'selected' : ''}>По остатку лимита АСВ</option>
            <option value="accountsDesc" ${bankSortBy === 'accountsDesc' ? 'selected' : ''}>По количеству счетов</option>
            <option value="name" ${bankSortBy === 'name' ? 'selected' : ''}>По названию</option>
          </select>
          ${viewToggleHTML(viewMode)}
        </div>
      ` : ''}

      ${items.length ? (viewMode === 'list' ? `
  <div class="bank-rows-list">
    ${items.map(({ bank: b, allCount, totalRub, asvLeft }) => {
      const asvPct = Math.min(100, Math.round((totalRub / ASV_INSURANCE_LIMIT) * 100));
      const color = b.color || '#2563eb';
      const initial = (b.name || 'Б').trim().slice(0, 1).toUpperCase();

      return `
        <div class="bank-row" data-open-bank="${b.id}" style="--bank-accent:${esc(color)}">
          <div class="bank-row-main">
            <div class="bank-avatar bank-avatar-sm" style="background:${esc(color)}">${esc(initial)}</div>
            <div class="bank-row-info">
              <strong>${esc(b.name)}</strong>
              <small class="${asvLeft < 0 ? 'negative' : 'positive'}">
                ${asvLeft >= 0
                  ? `Свободно АСВ: ${mask(formatMoney(asvLeft, 'RUB'))}`
                  : `Превышение АСВ: +${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
              </small>
              <div class="progress" style="height:4px;margin-top:5px;max-width:160px">
                <span style="width:${asvPct}%;background:${asvLeft < 0 ? 'var(--red)' : asvPct > 85 ? 'var(--yellow)' : 'var(--green)'}"></span>
              </div>
            </div>
          </div>

          <div class="bank-row-right">
            <div class="bank-row-money">
              <b>${mask(formatMoney(totalRub, 'RUB'))}</b>
              <span class="small muted">${allCount} ${allCount === 1 ? 'счёт' : allCount < 5 ? 'счёта' : 'счетов'}</span>
            </div>
            <div class="bank-row-actions">
              <button type="button" class="ghost" data-edit-bank="${b.id}" title="Изменить">✎</button>
              <button type="button" class="ghost danger" data-delete-bank="${b.id}" title="Удалить">✕</button>
            </div>
          </div>
        </div>
      `;
    }).join('')}
  </div>
` : `
        <div class="bank-cards-grid">
          ${items.map(({ bank: b, allCount, totalRub, asvLeft }) => {
            const asvPct = Math.min(100, Math.round((totalRub / ASV_INSURANCE_LIMIT) * 100));
            const color = b.color || '#2563eb';
            const initial = (b.name || 'Б').trim().slice(0, 1).toUpperCase();

            return `
              <article class="bank-card" data-open-bank="${b.id}" style="--bank-accent:${esc(color)}">
                <div class="bank-card-top">
                  <div class="bank-avatar" style="background:${esc(color)}">${esc(initial)}</div>
                  <div class="bank-card-info">
                    <strong>${esc(b.name)}</strong>
                    <small>${allCount} ${allCount === 1 ? 'счёт' : allCount < 5 ? 'счёта' : 'счетов'}${b.comment ? ` · ${esc(b.comment)}` : ''}</small>
                  </div>
                  ${b.url ? `<a class="link-pill" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer" title="${esc(b.url)}">Сайт ↗</a>` : ''}
                </div>

                <div class="bank-card-asv">
                  <div class="row-between">
                    <span class="muted small">Размещено в ₽</span>
                    <b style="font-size:16px">${mask(formatMoney(totalRub, 'RUB'))}</b>
                  </div>
                  <div class="progress" style="height:7px;margin:8px 0">
                    <span style="width:${asvPct}%;background:${asvLeft < 0 ? 'var(--red)' : asvPct > 85 ? 'var(--yellow)' : 'var(--green)'}"></span>
                  </div>
                  <div class="row-between small" style="margin-bottom:0">
                    <span class="muted">Лимит АСВ 1,4 млн ₽</span>
                    <span class="${asvLeft < 0 ? 'negative' : 'positive'}">
                      ${asvLeft >= 0 ? `Свободно: ${mask(formatMoney(asvLeft, 'RUB'))}` : `Превышение: +${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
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
      `) : `
        <div class="empty">
          <div class="emoji">▦</div>
          <strong>${data.banks.length ? 'Ничего не найдено' : 'Пока нет банков'}</strong>
          <span>${data.banks.length ? 'Попробуйте изменить поисковый запрос.' : 'Добавьте банк, чтобы привязать к нему вклад и отслеживать лимит АСВ.'}</span>
          ${!data.banks.length ? `<p><button class="primary" data-action="add-bank">Добавить банк</button></p>` : ''}
        </div>
      `}
    </div>
  `;
}

export function historyView(ctx) {
  const { data, hideBalances } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const rows = data.history;
  const labels = {
    create: 'Создание',
    deposit: 'Пополнение',
    withdraw: 'Снятие',
    rate: 'Изменение ставки',
    adjustment: 'Корректировка суммы',
    close: 'Закрытие',
    interest: 'Начисление процентов',
    edit: 'Изменение данных'
  };

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Журнал операций</h2>
          <p>${rows.length} событий · нажмите на запись для подробностей</p>
        </div>
        <button data-action="export-csv">Экспорт CSV</button>
      </div>
      ${rows.length ? `
        <div class="timeline">
          ${rows.slice(0, 250).map(h => {
            const acc = data.accounts.find(a => a.id === h.accountId) || h.snapshot || {};
            const accName = acc.name || 'Счёт удалён';
            const currency = acc.currency || data.settings.currency || 'RUB';
            const isRate = h.type === 'rate';

            let valueText = '';
            if (isRate && h.amountAfter !== undefined) {
              valueText = `${Number(h.amountAfter).toFixed(2)}%`;
            } else if (h.amountAfter !== undefined) {
              valueText = mask(formatMoney(h.amountAfter, currency));
            }

            return `
              <div class="timeline-item" data-history-item="${esc(h.id)}" role="button" tabindex="0" style="cursor:pointer">
                <span class="event-dot"></span>
                <div class="event-main">
                  <strong>${esc(labels[h.type] || h.type)} · ${esc(accName)}</strong>
                  <small>${formatDate(h.date)}${h.comment ? ` · ${esc(h.comment)}` : ''}</small>
                </div>
                <span class="event-date">${valueText}</span>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="empty">
          <div class="emoji">◷</div>
          <strong>История пока пуста</strong>
          <span>Здесь появятся операции и изменения счетов.</span>
        </div>
      `}
    </div>
  `;
}

export function calendarView(ctx) {
  const {
    data,
    calMonth,
    calSelectedDate,
    calSearchTerm = '',
    calFilterType = 'all',
    calFilterBank = 'all',
    calSortBy = 'dateAsc',
    viewMode = 'cards',
    bankName,
    accountCalc,
    collectAllCalendarEvents
  } = ctx;

  const allEvents = collectAllCalendarEvents();
  const nowStr = today();

  const filteredEvents = allEvents.filter(ev => {
    if (calFilterType !== 'all' && ev.type !== calFilterType) return false;
    if (calFilterBank !== 'all') {
      if (calFilterBank === 'none' && ev.bankId) return false;
      if (calFilterBank !== 'none' && ev.bankId !== calFilterBank) return false;
    }
    if (calSearchTerm) {
      const parts = [
        ev.title,
        ev.accountName,
        ev.bankName,
        ev.typeLabel,
        ev.amountText,
        dateSearchTokens(ev.date),
        ...(ev.account ? accountSearchParts(ev.account, data, bankName, accountCalc) : [])
      ];
      if (!matchesAnyInfo(parts, calSearchTerm)) return false;
    }
    return true;
  });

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
  for (const ev of filteredEvents) {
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

  const hasSelectedDayInMonth = calSelectedDate && calSelectedDate.startsWith(calMonth);
  const monthEvents = filteredEvents.filter(ev => ev.date.startsWith(calMonth));
  const rawList = hasSelectedDayInMonth
    ? (eventsByDate.get(calSelectedDate) || [])
    : monthEvents;

  const listToShow = [...rawList].sort((a, b) => {
    if (calSortBy === 'balanceDesc') {
      return b.principalBalance - a.principalBalance || a.date.localeCompare(b.date);
    }
    if (calSortBy === 'rateDesc') {
      return b.rate - a.rate || a.date.localeCompare(b.date);
    }
    return a.date.localeCompare(b.date) || b.principalBalance - a.principalBalance;
  });

  const listHeading = hasSelectedDayInMonth
    ? `События на ${formatDate(calSelectedDate)}`
    : `Вклады и события за ${monthTitle.toLowerCase()}`;

  const usedBankIds = new Set(allEvents.map(ev => ev.bankId).filter(Boolean));
  const hasNoBankEvents = allEvents.some(ev => !ev.bankId);
  const bankOptions = data.banks.filter(b => usedBankIds.has(b.id));

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>График выплат и сроков</h2>
          <p>Сначала показаны все вклады за выбранный месяц · нажмите на день для отбора</p>
        </div>
        ${allEvents.length ? `
          <button type="button" class="primary" data-action="export-ics-all">Экспорт всех (.ics)</button>
        ` : ''}
      </div>

      <div class="cal-nav">
        <div class="cal-month-title">${esc(monthTitle)}</div>
        <div class="cal-nav-btns">
          <button type="button" class="cal-nav-btn" data-cal-nav="prev" aria-label="Предыдущий месяц">‹</button>
          <button type="button" class="ghost" data-cal-nav="today">Текущий месяц</button>
          <button type="button" class="cal-nav-btn" data-cal-nav="next" aria-label="Следующий месяц">›</button>
        </div>
      </div>

      <div class="cal-weekdays">
        <span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span class="weekend">Сб</span><span class="weekend">Вс</span>
      </div>

      <div class="cal-grid">
        ${cells.map(c => {
          if (c.muted) return `<div class="cal-cell muted-day"><span>${c.day}</span></div>`;
          const dayEvs = eventsByDate.get(c.date) || [];
          const isToday = c.date === nowStr;
          const isSelected = hasSelectedDayInMonth && c.date === calSelectedDate;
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
          <p>${listToShow.length ? `${listToShow.length} ${listToShow.length === 1 ? 'событие' : listToShow.length < 5 ? 'события' : 'событий'}` : 'Нет подходящих событий'}</p>
        </div>
        ${hasSelectedDayInMonth ? `
          <button type="button" class="ghost" data-cal-nav="all-month">Показать весь месяц (${monthEvents.length})</button>
        ` : ''}
      </div>

      ${allEvents.length ? `
        <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
          <input id="cal-search" placeholder="Поиск по вкладу, сумме, банку, тегу…" value="${esc(calSearchTerm)}">
          <select id="cal-type-filter">
            <option value="all" ${calFilterType === 'all' ? 'selected' : ''}>Все события</option>
            <option value="end_date" ${calFilterType === 'end_date' ? 'selected' : ''}>Окончание вклада</option>
            <option value="interest_payment" ${calFilterType === 'interest_payment' ? 'selected' : ''}>Выплата процентов</option>
          </select>
          <select id="cal-bank-filter">
            <option value="all" ${calFilterBank === 'all' ? 'selected' : ''}>Все банки</option>
            ${bankOptions.map(b => `<option value="${b.id}" ${calFilterBank === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
            ${hasNoBankEvents ? `<option value="none" ${calFilterBank === 'none' ? 'selected' : ''}>Без банка</option>` : ''}
          </select>
          <select id="cal-sort">
            <option value="dateAsc" ${calSortBy === 'dateAsc' ? 'selected' : ''}>По дате (сначала ближайшие)</option>
            <option value="balanceDesc" ${calSortBy === 'balanceDesc' ? 'selected' : ''}>По сумме (крупные)</option>
            <option value="rateDesc" ${calSortBy === 'rateDesc' ? 'selected' : ''}>По ставке (%)</option>
          </select>
          ${viewToggleHTML(viewMode)}
        </div>
      ` : ''}

      ${listToShow.length ? (viewMode === 'list' ? `
        <div class="acc-rows-list">
          ${listToShow.map(ev => accountRowItem(ev.account, ctx, ev)).join('')}
        </div>
      ` : `
        <div class="acc-cards-grid">
          ${listToShow.map(ev => accountCardItem(ev.account, ctx, ev)).join('')}
        </div>
      `) : `
        <div class="empty">
          <div class="emoji">◷</div>
          <strong>Событий нет</strong>
          <span>${hasSelectedDayInMonth ? 'На выбранный день событий нет. Нажмите «Показать весь месяц» или выберите другой день.' : 'В этом месяце нет запланированных окончаний вкладов или выплат процентов.'}</span>
        </div>
      `}
    </div>
  `;
}

export function settingsView(ctx) {
  const { data } = ctx;
  const s = data.settings;
  const currentYear = new Date().getFullYear();
  const autoLimitRub = getAnnualTaxLimit(currentYear, 0) / 100;
  const rawStored = Number(s.taxLimit || 0);
  const customRub = rawStored === 150000000 ? 0 : rawStored / 100;

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Внешний вид и расчёты</h2>
          <p>Налоговый лимит: 1 000 000 ₽ × пик ключевой ставки ЦБ за год (в ${currentYear} г. — ${autoLimitRub.toLocaleString('ru-RU')} ₽)</p>
        </div>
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
        <button type="button" class="import-replace" data-action="import-replace">Импорт · заменить</button>
        <button type="button" class="import-merge" data-action="import-merge">Импорт · объединить</button>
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
      <p class="footer-note">Версия 1.3.0 · схема данных 1.</p>
    </div>
  `;
=======
import {
  formatMoney, formatDate, daysTo,
  getAnnualTaxLimit, CBR_MAX_RATES, ASV_INSURANCE_LIMIT
} from '../core/calculations.js';
import { hasBiometrics } from '../core/security.js';
import {
  esc, today, TYPE_NAMES,
  accountDurationDays, formatTermText, accountRemainingBadge
} from '../core/utils.js';
import { navIcons } from './components.js';

function normalizeSearch(val) {
  return String(val ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function moneySearchTokens(cents, currency = 'RUB') {
  const num = Number(cents || 0) / 100;
  const fixed = num.toFixed(2);
  const intPart = Math.round(num);
  return [
    formatMoney(cents, currency),
    fixed,
    fixed.replace('.', ','),
    String(intPart),
    String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  ].join(' ');
}

function dateSearchTokens(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${iso} ${parts[2]}.${parts[1]}.${parts[0]} ${formatDate(iso)}`;
}

function currencySearchTokens(curr) {
  const map = {
    RUB: 'rub руб рублей ₽',
    USD: 'usd доллар долларов $',
    EUR: 'eur евро €',
    GBP: 'gbp фунт фунтов £',
    CHF: 'chf франк франков',
    CNY: 'cny юань юаней ¥'
  };
  return map[curr] || String(curr || '');
}

function matchesAnyInfo(parts, query) {
  const tokens = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;

  const hay = normalizeSearch(parts.flat().filter(Boolean).join(' '));
  const compactHay = hay.replace(/[\s\u00a0]+/g, '');

  return tokens.every(tok => {
    if (hay.includes(tok)) return true;
    const dotTok = tok.replace(/,/g, '.');
    if (dotTok !== tok && hay.includes(dotTok)) return true;
    const digits = tok.replace(/[^\d.,]/g, '').replace(/,/g, '.');
    if (digits.length >= 2 && compactHay.includes(digits)) return true;
    return false;
  });
}

function accountSearchParts(a, data, bankName, accountCalc) {
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const statusMap = {
    active: 'активный действующий',
    closed: 'закрытый закрыт',
    archived: 'архивный архив'
  };
  const accTxs = (data.transactions || []).filter(t => t.accountId === a.id);
  const accHist = (data.history || []).filter(h => h.accountId === a.id);

  return [
    a.name,
    bankName(a.bankId),
    bankObj?.comment,
    a.type,
    TYPE_NAMES[a.type],
    a.comment,
    a.note,
    a.description,
    ...(Array.isArray(a.tags) ? a.tags : [a.tags]),
    a.currency,
    currencySearchTokens(a.currency),
    `${a.rate} ${a.rate}% ${String(a.rate).replace('.', ',')}%`,
    moneySearchTokens(c.principalBalance, a.currency),
    moneySearchTokens(c.finalBalance, a.currency),
    moneySearchTokens(c.netProfit, a.currency),
    moneySearchTokens(a.initialAmount, a.currency),
    dateSearchTokens(a.startDate),
    dateSearchTokens(a.endDate),
    dateSearchTokens(a.nextInterestDate),
    dateSearchTokens(a.closedAt),
    statusMap[a.status] || a.status,
    a.capitalization ? 'капитализация' : 'без капитализации',
    a.replenishable ? 'пополняемый' : '',
    a.withdrawable ? 'со снятием' : '',
    ...accTxs.map(t => `${t.comment || ''} ${moneySearchTokens(t.amount, a.currency)} ${dateSearchTokens(t.date)}`),
    ...accHist.map(h => `${h.comment || ''} ${dateSearchTokens(h.date)}`)
  ];
}

function viewToggleHTML(viewMode) {
  return `
    <div class="view-toggle" role="group" aria-label="Режим отображения">
      <button type="button" class="view-toggle-btn ${viewMode === 'cards' ? 'active' : ''}" data-view-mode="cards" title="Карточки" aria-label="Вид: карточки">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>
          <rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
        </svg>
      </button>
      <button type="button" class="view-toggle-btn ${viewMode === 'list' ? 'active' : ''}" data-view-mode="list" title="Список" aria-label="Вид: список">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/>
          <circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>
        </svg>
      </button>
    </div>
  `;
}

export function accountCardItem(a, ctx, calendarEvent = null) {
  const { data, hideBalances, bankName, accountCalc } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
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
        <div class="acc-card-sum">${mask(formatMoney(c.principalBalance, a.currency))}</div>
        <div class="acc-card-rate">${Number(a.rate || 0).toFixed(2)}%</div>
      </div>

      <div class="acc-card-term">${esc(termText)}</div>

      <div class="acc-card-meta">
        <span>К концу срока: <b class="positive">+${mask(formatMoney(c.netProfit, a.currency))}</b></span>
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

export function accountRowItem(a, ctx, calendarEvent = null) {
  const { data, hideBalances, bankName, accountCalc } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const bankColor = bankObj?.color || '#3390ec';
  const badge = accountRemainingBadge(a, calendarEvent?.date || null);
  const dateInfo = calendarEvent
    ? `${esc(calendarEvent.typeLabel)} · ${formatDate(calendarEvent.date)}`
    : (a.endDate ? `до ${formatDate(a.endDate)}` : 'без срока');

  return `
    <div class="acc-row" data-account="${a.id}" style="--bank-accent:${esc(bankColor)}">
      <div class="acc-row-main">
        <span class="color-dot" style="background:${esc(bankColor)}"></span>
        <div class="acc-row-info">
          <div class="acc-row-title-line">
            <strong>${esc(a.name)}</strong>
            <span class="pill ${badge.cls}">${badge.text}</span>
          </div>
          <small>${esc(bankName(a.bankId))} · ${Number(a.rate || 0).toFixed(2)}% · ${dateInfo}</small>
        </div>
      </div>

      <div class="acc-row-right">
        <div class="acc-row-money">
          <b>${mask(formatMoney(c.principalBalance, a.currency))}</b>
          <span class="positive small">+${mask(formatMoney(c.netProfit, a.currency))}</span>
        </div>
        ${calendarEvent ? `
          <button type="button" class="ghost acc-row-ics" data-calendar-add="${a.id}" data-caltype="${calendarEvent.type}" title="Добавить в календарь (.ics)">.ics</button>
        ` : ''}
      </div>
    </div>
  `;
}

export function dashboardView(ctx) {
  const { data, hideBalances, activeAccounts, accountCalc, bankName, activeTaxLimit, eventRecords } = ctx;
  const accounts = activeAccounts();
  const sortedByBiggest = [...accounts].sort(
    (a, b) => accountCalc(b).principalBalance - accountCalc(a).principalBalance
  );

  const mask = str => (hideBalances ? '••••••' : str);
  const currentYear = new Date().getFullYear();

  const totals = {};
  accounts.forEach(a => {
    totals[a.currency] = (totals[a.currency] || 0) + accountCalc(a).principalBalance;
  });
  const currencies = Object.entries(totals);
  const primaryCurrency = totals[data.settings.currency] !== undefined
    ? data.settings.currency
    : (currencies[0]?.[0] || data.settings.currency || 'RUB');
  const primaryTotal = totals[primaryCurrency] || 0;

  const primaryAccounts = accounts.filter(a => a.currency === primaryCurrency);
  const profitEndOfTerm = primaryAccounts.reduce((s, a) => s + accountCalc(a).netProfit, 0);
  const taxableInterest = primaryAccounts
    .filter(a => !(a.currency === 'RUB' && Number(a.rate || 0) <= 1))
    .reduce((s, a) => s + accountCalc(a).interest, 0);

  const weightedRate = primaryTotal > 0
    ? primaryAccounts.reduce((s, a) => s + accountCalc(a).principalBalance * Number(a.rate || 0), 0) / primaryTotal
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
    cur.sum += calc.principalBalance;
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
        .reduce((s, a) => s + accountCalc(a).principalBalance, 0)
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
          <div class="hero-label">Общий капитал (тело вкладов) · ${primaryCurrency}</div>
          <div class="hero-balance">${mask(formatMoney(primaryTotal, primaryCurrency))}</div>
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
            <span class="hero-curr-pill">${c}: <b>${mask(formatMoney(v, c))}</b></span>
          `).join('')}
        </div>
      ` : ''}

      <div class="hero-metrics">
        <div class="hero-metric">
          <span>Проценты к сроку</span>
          <strong>+${mask(formatMoney(profitEndOfTerm, primaryCurrency))}</strong>
        </div>
        <div class="hero-metric">
          <span>В месяц (~)</span>
          <strong>+${mask(formatMoney(monthlyIncome, primaryCurrency))}</strong>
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
              <h2>Распределение по банкам</h2>
              <p>Лимит страхования АСВ 1 400 000 ₽ на один банк</p>
            </div>
          </div>
          <div class="stacked-bar">
            ${bankStats.map(b => {
              const pct = primaryTotal > 0 ? (b.sum / primaryTotal) * 100 : 0;
              return `<span style="width:${pct.toFixed(2)}%;background:${esc(b.color)}" title="${esc(b.name)}: ${pct.toFixed(1)}%"></span>`;
            }).join('')}
          </div>
          <div class="legend-list" style="gap:10px">
            ${bankStats.map(b => {
              const pct = primaryTotal > 0 ? Math.round((b.sum / primaryTotal) * 100) : 0;
              const isNamedBank = b.id !== 'none' && primaryCurrency === 'RUB';
              const asvPct = Math.min(100, Math.round((b.sum / ASV_INSURANCE_LIMIT) * 100));
              const asvLeft = ASV_INSURANCE_LIMIT - b.sum;
              return `
                <div class="bank-legend-item" ${b.id !== 'none' ? `data-open-bank="${esc(b.id)}"` : ''}>
                  <div class="legend-row">
                    <span class="color-dot" style="background:${esc(b.color)}"></span>
                    <span class="legend-name">${esc(b.name)}</span>
                    <span class="muted small">${pct}%</span>
                    <b>${mask(formatMoney(b.sum, primaryCurrency))}</b>
                  </div>
                  ${isNamedBank ? `
                    <div style="margin-top:6px;padding-left:21px">
                      <div class="row-between small" style="margin-bottom:4px">
                        <span class="muted">${asvLeft >= 0 ? 'До лимита АСВ 1,4 млн ₽' : 'Превышение лимита АСВ'}</span>
                        <span class="${asvLeft < 0 ? 'negative' : 'muted'}">
                          ${asvLeft >= 0 ? `осталось ${mask(formatMoney(asvLeft, 'RUB'))}` : `+${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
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
              <p>Лимит: 1 млн ₽ × ${cbrPeakRate}% (пик ЦБ) = ${formatMoney(taxLimit, 'RUB')}</p>
            </div>
          </div>
          <div class="type-bars">
            ${typeStats.map(t => {
              const pct = primaryTotal > 0 ? Math.round((t.sum / primaryTotal) * 100) : 0;
              return `
                <div class="type-row">
                  <div class="row-between small">
                    <span><b>${t.label}</b> · ${pct}%</span>
                    <span>${mask(formatMoney(t.sum, primaryCurrency))}</span>
                  </div>
                  <div class="progress"><span style="width:${pct}%"></span></div>
                </div>`;
            }).join('')}
          </div>
          ${primaryCurrency === 'RUB' && taxLimit > 0 ? `
            <div class="tax-box">
              <div class="row-between small">
                <span class="muted">Проценты за год / необлагаемый лимит</span>
                <b>${mask(formatMoney(taxableInterest, 'RUB'))} / ${formatMoney(taxLimit, 'RUB')}</b>
              </div>
              <div class="progress" style="margin-top:7px">
                <span style="width:${taxPct}%;background:${taxableInterest > taxLimit ? 'var(--red)' : taxPct > 75 ? 'var(--yellow)' : 'var(--green)'}"></span>
              </div>
              <div class="row-between small" style="margin-top:7px;margin-bottom:0">
                ${taxableInterest > taxLimit
                  ? `<span class="negative">Налог 13% с превышения: ~${mask(formatMoney(estimatedTax, 'RUB'))}</span><span class="muted">уплата до 01.12.${currentYear + 1}</span>`
                  : `<span class="muted">До налога ещё: ${mask(formatMoney(taxRemaining, 'RUB'))}</span><span class="muted">ставка ≤ 1% не облагается</span>`}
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
            <h2>Активные вклады (${sortedByBiggest.length})</h2>
            <p>Сумма вклада и прибыль к концу срока</p>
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
                <b>${mask(formatMoney(c.principalBalance, a.currency))}</b>
                <div class="positive small">+${mask(formatMoney(c.netProfit, a.currency))} к сроку</div>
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

export function accountsView(ctx) {
  const { data, filterType, searchTerm, sortBy, viewMode = 'cards', bankName, accountCalc } = ctx;
  let arr = data.accounts
    .filter(a => filterType === 'all' || a.type === filterType)
    .filter(a => matchesAnyInfo(accountSearchParts(a, data, bankName, accountCalc), searchTerm));

  if (sortBy === 'balanceDesc') {
    arr.sort((a, b) => accountCalc(b).principalBalance - accountCalc(a).principalBalance);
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
          <h2>Активы и продукты</h2>
          <p>${arr.length} ${arr.length === 1 ? 'счёт' : arr.length < 5 ? 'счёта' : 'счетов'}</p>
        </div>
        <button class="primary" data-action="add-account">＋ Новый счёт</button>
      </div>

      <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
        <input id="search" placeholder="Поиск по названию, сумме, банку, тегу…" value="${esc(searchTerm)}">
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
        ${viewToggleHTML(viewMode)}
      </div>

      ${arr.length ? (viewMode === 'list' ? `
        <div class="acc-rows-list">
          ${arr.map(a => accountRowItem(a, ctx)).join('')}
        </div>
      ` : `
        <div class="acc-cards-grid">
          ${arr.map(a => accountCardItem(a, ctx)).join('')}
        </div>
      `) : `
        <div class="empty">
          <div class="emoji">▤</div>
          <strong>${data.accounts.length ? 'Ничего не найдено' : 'Пока нет вкладов и счетов'}</strong>
          <span>${data.accounts.length ? 'Попробуйте изменить запрос или сбросить фильтры.' : 'Добавьте первый продукт, чтобы начать учёт.'}</span>
          ${!data.accounts.length ? `<p><button class="primary" data-action="add-account">Добавить первый</button></p>` : ''}
        </div>
      `}
    </div>
  `;
}

export function banksView(ctx) {
  const { data, hideBalances, activeAccounts, accountCalc, bankName, bankSearchTerm = '', bankSortBy = 'balanceDesc', viewMode = 'cards' } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const active = activeAccounts();

  const items = data.banks
    .filter(b => {
      const allBankAccs = data.accounts.filter(a => a.bankId === b.id);
      const totalRub = active
        .filter(x => x.bankId === b.id && x.currency === 'RUB')
        .reduce((s, x) => s + accountCalc(x).principalBalance, 0);

      const parts = [
        b.name,
        b.comment,
        b.url,
        moneySearchTokens(totalRub, 'RUB'),
        `${allBankAccs.length} счетов вкладов`,
        ...allBankAccs.flatMap(a => accountSearchParts(a, data, bankName, accountCalc))
      ];
      return matchesAnyInfo(parts, bankSearchTerm);
    })
    .map(b => {
      const allBankAccs = data.accounts.filter(a => a.bankId === b.id);
      const bankAccs = active.filter(x => x.bankId === b.id && x.currency === 'RUB');
      const bankTotal = bankAccs.reduce((s, x) => s + accountCalc(x).principalBalance, 0);
      const asvLeft = ASV_INSURANCE_LIMIT - bankTotal;
      return {
        bank: b,
        allCount: allBankAccs.length,
        totalRub: bankTotal,
        asvLeft
      };
    });

  if (bankSortBy === 'balanceDesc') {
    items.sort((a, b) => b.totalRub - a.totalRub || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'balanceAsc') {
    items.sort((a, b) => a.totalRub - b.totalRub || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'asvFreeDesc') {
    items.sort((a, b) => b.asvLeft - a.asvLeft || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'accountsDesc') {
    items.sort((a, b) => b.allCount - a.allCount || b.totalRub - a.totalRub);
  } else if (bankSortBy === 'name') {
    items.sort((a, b) => a.bank.name.localeCompare(b.bank.name, 'ru'));
  }

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Финансовые организации</h2>
          <p>${items.length} ${items.length === 1 ? 'банк' : items.length < 5 ? 'банка' : 'банков'} · страховка АСВ до 1 400 000 ₽ в каждом</p>
        </div>
        <button class="primary" data-action="add-bank">＋ Добавить</button>
      </div>

      ${data.banks.length ? `
        <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
          <input id="bank-search" placeholder="Поиск по банку, сумме, вкладу, комментарию…" value="${esc(bankSearchTerm)}">
          <select id="bank-sort">
            <option value="balanceDesc" ${bankSortBy === 'balanceDesc' ? 'selected' : ''}>По сумме (крупные)</option>
            <option value="balanceAsc" ${bankSortBy === 'balanceAsc' ? 'selected' : ''}>По сумме (меньшие)</option>
            <option value="asvFreeDesc" ${bankSortBy === 'asvFreeDesc' ? 'selected' : ''}>По остатку лимита АСВ</option>
            <option value="accountsDesc" ${bankSortBy === 'accountsDesc' ? 'selected' : ''}>По количеству счетов</option>
            <option value="name" ${bankSortBy === 'name' ? 'selected' : ''}>По названию</option>
          </select>
          ${viewToggleHTML(viewMode)}
        </div>
      ` : ''}

      ${items.length ? (viewMode === 'list' ? `
  <div class="bank-rows-list">
    ${items.map(({ bank: b, allCount, totalRub, asvLeft }) => {
      const asvPct = Math.min(100, Math.round((totalRub / ASV_INSURANCE_LIMIT) * 100));
      const color = b.color || '#2563eb';
      const initial = (b.name || 'Б').trim().slice(0, 1).toUpperCase();

      return `
        <div class="bank-row" data-open-bank="${b.id}" style="--bank-accent:${esc(color)}">
          <div class="bank-row-main">
            <div class="bank-avatar bank-avatar-sm" style="background:${esc(color)}">${esc(initial)}</div>
            <div class="bank-row-info">
              <strong>${esc(b.name)}</strong>
              <small class="${asvLeft < 0 ? 'negative' : 'positive'}">
                ${asvLeft >= 0
                  ? `Свободно АСВ: ${mask(formatMoney(asvLeft, 'RUB'))}`
                  : `Превышение АСВ: +${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
              </small>
              <div class="progress" style="height:4px;margin-top:5px;max-width:160px">
                <span style="width:${asvPct}%;background:${asvLeft < 0 ? 'var(--red)' : asvPct > 85 ? 'var(--yellow)' : 'var(--green)'}"></span>
              </div>
            </div>
          </div>

          <div class="bank-row-right">
            <div class="bank-row-money">
              <b>${mask(formatMoney(totalRub, 'RUB'))}</b>
              <span class="small muted">${allCount} ${allCount === 1 ? 'счёт' : allCount < 5 ? 'счёта' : 'счетов'}</span>
            </div>
            <div class="bank-row-actions">
              <button type="button" class="ghost" data-edit-bank="${b.id}" title="Изменить">✎</button>
              <button type="button" class="ghost danger" data-delete-bank="${b.id}" title="Удалить">✕</button>
            </div>
          </div>
        </div>
      `;
    }).join('')}
  </div>
` : `
        <div class="bank-cards-grid">
          ${items.map(({ bank: b, allCount, totalRub, asvLeft }) => {
            const asvPct = Math.min(100, Math.round((totalRub / ASV_INSURANCE_LIMIT) * 100));
            const color = b.color || '#2563eb';
            const initial = (b.name || 'Б').trim().slice(0, 1).toUpperCase();

            return `
              <article class="bank-card" data-open-bank="${b.id}" style="--bank-accent:${esc(color)}">
                <div class="bank-card-top">
                  <div class="bank-avatar" style="background:${esc(color)}">${esc(initial)}</div>
                  <div class="bank-card-info">
                    <strong>${esc(b.name)}</strong>
                    <small>${allCount} ${allCount === 1 ? 'счёт' : allCount < 5 ? 'счёта' : 'счетов'}${b.comment ? ` · ${esc(b.comment)}` : ''}</small>
                  </div>
                  ${b.url ? `<a class="link-pill" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer" title="${esc(b.url)}">Сайт ↗</a>` : ''}
                </div>

                <div class="bank-card-asv">
                  <div class="row-between">
                    <span class="muted small">Размещено в ₽</span>
                    <b style="font-size:16px">${mask(formatMoney(totalRub, 'RUB'))}</b>
                  </div>
                  <div class="progress" style="height:7px;margin:8px 0">
                    <span style="width:${asvPct}%;background:${asvLeft < 0 ? 'var(--red)' : asvPct > 85 ? 'var(--yellow)' : 'var(--green)'}"></span>
                  </div>
                  <div class="row-between small" style="margin-bottom:0">
                    <span class="muted">Лимит АСВ 1,4 млн ₽</span>
                    <span class="${asvLeft < 0 ? 'negative' : 'positive'}">
                      ${asvLeft >= 0 ? `Свободно: ${mask(formatMoney(asvLeft, 'RUB'))}` : `Превышение: +${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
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
      `) : `
        <div class="empty">
          <div class="emoji">▦</div>
          <strong>${data.banks.length ? 'Ничего не найдено' : 'Пока нет банков'}</strong>
          <span>${data.banks.length ? 'Попробуйте изменить поисковый запрос.' : 'Добавьте банк, чтобы привязать к нему вклад и отслеживать лимит АСВ.'}</span>
          ${!data.banks.length ? `<p><button class="primary" data-action="add-bank">Добавить банк</button></p>` : ''}
        </div>
      `}
    </div>
  `;
}

export function historyView(ctx) {
  const { data, hideBalances } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const rows = data.history;
  const labels = {
    create: 'Создание',
    deposit: 'Пополнение',
    withdraw: 'Снятие',
    rate: 'Изменение ставки',
    adjustment: 'Корректировка суммы',
    close: 'Закрытие',
    interest: 'Начисление процентов',
    edit: 'Изменение данных'
  };

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Журнал операций</h2>
          <p>${rows.length} событий · нажмите на запись для подробностей</p>
        </div>
        <button data-action="export-csv">Экспорт CSV</button>
      </div>
      ${rows.length ? `
        <div class="timeline">
          ${rows.slice(0, 250).map(h => {
            const acc = data.accounts.find(a => a.id === h.accountId) || h.snapshot || {};
            const accName = acc.name || 'Счёт удалён';
            const currency = acc.currency || data.settings.currency || 'RUB';
            const isRate = h.type === 'rate';

            let valueText = '';
            if (isRate && h.amountAfter !== undefined) {
              valueText = `${Number(h.amountAfter).toFixed(2)}%`;
            } else if (h.amountAfter !== undefined) {
              valueText = mask(formatMoney(h.amountAfter, currency));
            }

            return `
              <div class="timeline-item" data-history-item="${esc(h.id)}" role="button" tabindex="0" style="cursor:pointer">
                <span class="event-dot"></span>
                <div class="event-main">
                  <strong>${esc(labels[h.type] || h.type)} · ${esc(accName)}</strong>
                  <small>${formatDate(h.date)}${h.comment ? ` · ${esc(h.comment)}` : ''}</small>
                </div>
                <span class="event-date">${valueText}</span>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="empty">
          <div class="emoji">◷</div>
          <strong>История пока пуста</strong>
          <span>Здесь появятся операции и изменения счетов.</span>
        </div>
      `}
    </div>
  `;
}

export function calendarView(ctx) {
  const {
    data,
    calMonth,
    calSelectedDate,
    calSearchTerm = '',
    calFilterType = 'all',
    calFilterBank = 'all',
    calSortBy = 'dateAsc',
    viewMode = 'cards',
    bankName,
    accountCalc,
    collectAllCalendarEvents
  } = ctx;

  const allEvents = collectAllCalendarEvents();
  const nowStr = today();

  const filteredEvents = allEvents.filter(ev => {
    if (calFilterType !== 'all' && ev.type !== calFilterType) return false;
    if (calFilterBank !== 'all') {
      if (calFilterBank === 'none' && ev.bankId) return false;
      if (calFilterBank !== 'none' && ev.bankId !== calFilterBank) return false;
    }
    if (calSearchTerm) {
      const parts = [
        ev.title,
        ev.accountName,
        ev.bankName,
        ev.typeLabel,
        ev.amountText,
        dateSearchTokens(ev.date),
        ...(ev.account ? accountSearchParts(ev.account, data, bankName, accountCalc) : [])
      ];
      if (!matchesAnyInfo(parts, calSearchTerm)) return false;
    }
    return true;
  });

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
  for (const ev of filteredEvents) {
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

  const hasSelectedDayInMonth = calSelectedDate && calSelectedDate.startsWith(calMonth);
  const monthEvents = filteredEvents.filter(ev => ev.date.startsWith(calMonth));
  const rawList = hasSelectedDayInMonth
    ? (eventsByDate.get(calSelectedDate) || [])
    : monthEvents;

  const listToShow = [...rawList].sort((a, b) => {
    if (calSortBy === 'balanceDesc') {
      return b.principalBalance - a.principalBalance || a.date.localeCompare(b.date);
    }
    if (calSortBy === 'rateDesc') {
      return b.rate - a.rate || a.date.localeCompare(b.date);
    }
    return a.date.localeCompare(b.date) || b.principalBalance - a.principalBalance;
  });

  const listHeading = hasSelectedDayInMonth
    ? `События на ${formatDate(calSelectedDate)}`
    : `Вклады и события за ${monthTitle.toLowerCase()}`;

  const usedBankIds = new Set(allEvents.map(ev => ev.bankId).filter(Boolean));
  const hasNoBankEvents = allEvents.some(ev => !ev.bankId);
  const bankOptions = data.banks.filter(b => usedBankIds.has(b.id));

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>График выплат и сроков</h2>
          <p>Сначала показаны все вклады за выбранный месяц · нажмите на день для отбора</p>
        </div>
        ${allEvents.length ? `
          <button type="button" class="primary" data-action="export-ics-all">Экспорт всех (.ics)</button>
        ` : ''}
      </div>

      <div class="cal-nav">
        <div class="cal-month-title">${esc(monthTitle)}</div>
        <div class="cal-nav-btns">
          <button type="button" class="cal-nav-btn" data-cal-nav="prev" aria-label="Предыдущий месяц">‹</button>
          <button type="button" class="ghost" data-cal-nav="today">Текущий месяц</button>
          <button type="button" class="cal-nav-btn" data-cal-nav="next" aria-label="Следующий месяц">›</button>
        </div>
      </div>

      <div class="cal-weekdays">
        <span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span class="weekend">Сб</span><span class="weekend">Вс</span>
      </div>

      <div class="cal-grid">
        ${cells.map(c => {
          if (c.muted) return `<div class="cal-cell muted-day"><span>${c.day}</span></div>`;
          const dayEvs = eventsByDate.get(c.date) || [];
          const isToday = c.date === nowStr;
          const isSelected = hasSelectedDayInMonth && c.date === calSelectedDate;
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
          <p>${listToShow.length ? `${listToShow.length} ${listToShow.length === 1 ? 'событие' : listToShow.length < 5 ? 'события' : 'событий'}` : 'Нет подходящих событий'}</p>
        </div>
        ${hasSelectedDayInMonth ? `
          <button type="button" class="ghost" data-cal-nav="all-month">Показать весь месяц (${monthEvents.length})</button>
        ` : ''}
      </div>

      ${allEvents.length ? `
        <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
          <input id="cal-search" placeholder="Поиск по вкладу, сумме, банку, тегу…" value="${esc(calSearchTerm)}">
          <select id="cal-type-filter">
            <option value="all" ${calFilterType === 'all' ? 'selected' : ''}>Все события</option>
            <option value="end_date" ${calFilterType === 'end_date' ? 'selected' : ''}>Окончание вклада</option>
            <option value="interest_payment" ${calFilterType === 'interest_payment' ? 'selected' : ''}>Выплата процентов</option>
          </select>
          <select id="cal-bank-filter">
            <option value="all" ${calFilterBank === 'all' ? 'selected' : ''}>Все банки</option>
            ${bankOptions.map(b => `<option value="${b.id}" ${calFilterBank === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
            ${hasNoBankEvents ? `<option value="none" ${calFilterBank === 'none' ? 'selected' : ''}>Без банка</option>` : ''}
          </select>
          <select id="cal-sort">
            <option value="dateAsc" ${calSortBy === 'dateAsc' ? 'selected' : ''}>По дате (сначала ближайшие)</option>
            <option value="balanceDesc" ${calSortBy === 'balanceDesc' ? 'selected' : ''}>По сумме (крупные)</option>
            <option value="rateDesc" ${calSortBy === 'rateDesc' ? 'selected' : ''}>По ставке (%)</option>
          </select>
          ${viewToggleHTML(viewMode)}
        </div>
      ` : ''}

      ${listToShow.length ? (viewMode === 'list' ? `
        <div class="acc-rows-list">
          ${listToShow.map(ev => accountRowItem(ev.account, ctx, ev)).join('')}
        </div>
      ` : `
        <div class="acc-cards-grid">
          ${listToShow.map(ev => accountCardItem(ev.account, ctx, ev)).join('')}
        </div>
      `) : `
        <div class="empty">
          <div class="emoji">◷</div>
          <strong>Событий нет</strong>
          <span>${hasSelectedDayInMonth ? 'На выбранный день событий нет. Нажмите «Показать весь месяц» или выберите другой день.' : 'В этом месяце нет запланированных окончаний вкладов или выплат процентов.'}</span>
        </div>
      `}
    </div>
  `;
}

export function settingsView(ctx) {
  const { data } = ctx;
  const s = data.settings;
  const currentYear = new Date().getFullYear();
  const autoLimitRub = getAnnualTaxLimit(currentYear, 0) / 100;
  const rawStored = Number(s.taxLimit || 0);
  const customRub = rawStored === 150000000 ? 0 : rawStored / 100;

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Внешний вид и расчёты</h2>
          <p>Налоговый лимит: 1 000 000 ₽ × пик ключевой ставки ЦБ за год (в ${currentYear} г. — ${autoLimitRub.toLocaleString('ru-RU')} ₽)</p>
        </div>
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
      <p class="footer-note">Версия 1.3.0 · схема данных 1.</p>
    </div>
  `;
>>>>>>> ed7b04975f5548e3adba6dc3ddb9de0b1d08e663
}