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

const HISTORY_PAGE_SIZE = 10;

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

function accountSearchParts(a, data, bankName, accountCalc, txByAccount = null, histByAccount = null) {
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const statusMap = {
    active: 'активный действующий',
    closed: 'закрытый закрыт',
    archived: 'архивный архив'
  };
  const accTxs = txByAccount ? (txByAccount.get(a.id) || []) : (data.transactions || []).filter(t => t.accountId === a.id);
  const accHist = histByAccount ? (histByAccount.get(a.id) || []) : (data.history || []).filter(h => h.accountId === a.id);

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
      <button type="button" class="view-toggle-btn ${viewMode === 'cards' ? 'active' : ''}" data-view-mode="cards" title="Плитки" aria-label="Вид: плитки">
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

function renderCardActionsHTML(actions = []) {
  if (!actions.length) return '';
  return `
    <div class="acc-card-actions" style="display:flex;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border);flex-wrap:wrap">
      ${actions.map(act => `
        <button
          type="button"
          class="${act.cls || ''}"
          ${act.attrs || ''}
          style="flex:1 1 0;min-width:96px;justify-content:center;padding:7px 10px;font-size:13px"
        >${act.label}</button>
      `).join('')}
    </div>
  `;
}

function renderRowActionsHTML(actions = []) {
  if (!actions.length) return '';
  return `
    <div class="bank-row-actions" style="display:flex;gap:6px;flex:none;align-items:center">
      ${actions.map(act => `
        <button
          type="button"
          class="ghost ${act.cls || ''}"
          ${act.attrs || ''}
          title="${esc(act.title || act.label)}"
          aria-label="${esc(act.title || act.label)}"
          style="padding:6px 8px;font-size:13px"
        >${act.icon || act.label}</button>
      `).join('')}
    </div>
  `;
}

export function accountCardItem(a, ctx, calendarEvent = null, { showActions = true } = {}) {
  const { data, hideBalances, bankName, ownerName, accountCalc } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const bankColor = bankObj?.color || '#3390ec';
  const badge = accountRemainingBadge(a, calendarEvent?.date || null);
  const termText = formatTermText(a);

  const extraButtons = [];
  if (calendarEvent) {
    extraButtons.push({
      label: 'В календарь (.ics)',
      attrs: `data-calendar-add="${a.id}" data-caltype="${calendarEvent.type}"`
    });
  }
  if (showActions) {
    extraButtons.push(
      { label: 'Изменить', attrs: `data-edit-account="${a.id}"` },
      { label: 'Удалить', cls: 'danger', attrs: `data-delete-account="${a.id}"` }
    );
  }

  return `
    <article class="acc-card" data-account="${a.id}" style="--bank-accent:${esc(bankColor)};min-width:0;display:flex;flex-direction:column">
      <div class="acc-card-stripe"></div>
      <div class="acc-card-head" style="gap:8px;min-width:0">
        <div class="acc-card-bank" style="min-width:0;overflow:hidden;text-overflow:ellipsis">
          <span class="color-dot" style="background:${esc(bankColor)};flex:none"></span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(bankName(a.bankId))} · ${esc(ownerName(a.ownerId))}</span>
        </div>
        <span class="pill ${badge.cls}" style="flex:none">${badge.text}</span>
      </div>

      <div class="acc-card-title" style="word-break:break-word">${esc(a.name)}</div>

      <div class="acc-card-money" style="gap:8px;flex-wrap:wrap">
        <div class="acc-card-sum">${mask(formatMoney(c.principalBalance, a.currency))}</div>
        <div class="acc-card-rate">${Number(a.rate || 0).toFixed(2)}%</div>
      </div>

      <div class="acc-card-term" style="word-break:break-word">${esc(termText)}</div>

      <div class="acc-card-meta" style="gap:6px;flex-wrap:wrap">
        <span>К концу срока: <b class="positive">+${mask(formatMoney(c.netProfit, a.currency))}</b></span>
        <span>${calendarEvent ? `${esc(calendarEvent.typeLabel)} · ${formatDate(calendarEvent.date)}` : (a.endDate ? `До ${formatDate(a.endDate)}` : 'Без срока')}</span>
      </div>

      ${(a.tags && a.tags.length) ? `
        <div class="acc-card-tags" style="flex-wrap:wrap">
          ${a.tags.slice(0, 4).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}
        </div>
      ` : ''}

      <div style="margin-top:auto">
        ${renderCardActionsHTML(extraButtons)}
      </div>
    </article>
  `;
}

export function accountRowItem(a, ctx, calendarEvent = null, { showActions = true } = {}) {
  const { data, hideBalances, bankName, ownerName, accountCalc } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const c = accountCalc(a);
  const bankObj = data.banks.find(b => b.id === a.bankId);
  const bankColor = bankObj?.color || '#3390ec';
  const badge = accountRemainingBadge(a, calendarEvent?.date || null);
  const dateInfo = calendarEvent
    ? `${esc(calendarEvent.typeLabel)} · ${formatDate(calendarEvent.date)}`
    : (a.endDate ? `до ${formatDate(a.endDate)}` : 'без срока');

  const rowActions = [];
  if (calendarEvent) {
    rowActions.push({
      label: '.ics',
      title: 'Добавить в календарь (.ics)',
      attrs: `data-calendar-add="${a.id}" data-caltype="${calendarEvent.type}"`
    });
  }
  if (showActions) {
    rowActions.push(
      { label: 'Изменить', icon: '✎', title: 'Изменить счёт', attrs: `data-edit-account="${a.id}"` },
      { label: 'Удалить', icon: '✕', cls: 'danger', title: 'Удалить счёт', attrs: `data-delete-account="${a.id}"` }
    );
  }

  return `
    <div class="acc-row" data-account="${a.id}" style="--bank-accent:${esc(bankColor)};min-width:0;flex-wrap:wrap;gap:10px">
      <div class="acc-row-main" style="min-width:0;flex:1 1 240px">
        <span class="color-dot" style="background:${esc(bankColor)};flex:none"></span>
        <div class="acc-row-info" style="min-width:0;flex:1">
          <div class="acc-row-title-line" style="display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-width:0">
            <strong style="min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.name)}</strong>
            <span class="pill ${badge.cls}" style="flex:none">${badge.text}</span>
          </div>
          <small style="display:block;word-break:break-word">${esc(bankName(a.bankId))} · ${esc(ownerName(a.ownerId))} · ${Number(a.rate || 0).toFixed(2)}% · ${dateInfo}</small>
        </div>
      </div>

      <div class="acc-row-right" style="gap:10px;flex-wrap:wrap;justify-content:flex-end">
        <div class="acc-row-money" style="text-align:right">
          <b>${mask(formatMoney(c.principalBalance, a.currency))}</b>
          <span class="positive small" style="display:block">+${mask(formatMoney(c.netProfit, a.currency))}</span>
        </div>
        ${renderRowActionsHTML(rowActions)}
      </div>
    </div>
  `;
}

export function dashboardView(ctx) {
  const { data, hideBalances, activeAccounts, accountCalc, bankName, ownerName, activeTaxLimit, eventRecords } = ctx;
  const accounts = activeAccounts();
  const calcEntries = accounts.map(a => ({ a, c: accountCalc(a) }));

  const sortedByBiggest = [...calcEntries]
    .sort((x, y) => y.c.principalBalance - x.c.principalBalance)
    .map(x => x.a);

  const mask = str => (hideBalances ? '••••••' : str);
  const currentYear = new Date().getFullYear();

  const totals = {};
  for (const { a, c } of calcEntries) {
    totals[a.currency] = (totals[a.currency] || 0) + c.principalBalance;
  }
  const currencies = Object.entries(totals);
  const primaryCurrency = totals[data.settings.currency] !== undefined
    ? data.settings.currency
    : (currencies[0]?.[0] || data.settings.currency || 'RUB');
  const primaryTotal = totals[primaryCurrency] || 0;

  const primaryEntries = calcEntries.filter(({ a }) => a.currency === primaryCurrency);
  const ownersById = new Map((data.owners || []).map(p => [p.id, p]));
  const banksById = new Map((data.banks || []).map(b => [b.id, b]));

  const ownerTotalsMap = new Map();
  for (const { a, c } of primaryEntries) {
    const oId = a.ownerId || 'default_owner';
    const cur = ownerTotalsMap.get(oId) || { ownerId: oId, total: 0, accountsCount: 0 };
    cur.total += c.principalBalance;
    cur.accountsCount += 1;
    ownerTotalsMap.set(oId, cur);
  }

  const ownerTotals = [...ownerTotalsMap.values()]
    .map(o => {
      const personObj = ownersById.get(o.ownerId);
      const exactPct = primaryTotal > 0 ? (o.total / primaryTotal) * 100 : 0;
      return {
        ...o,
        personName: ownerName(o.ownerId),
        color: personObj?.color || '#38bdf8',
        exactPct,
        pct: Math.round(exactPct)
      };
    })
    .sort((a, b) => b.total - a.total);

  let profitEndOfTerm = 0;
  let taxableInterest = 0;
  let weightedRateNum = 0;
  let dailyIncome = 0;

  for (const { a, c } of primaryEntries) {
    profitEndOfTerm += c.netProfit;
    const rate = Number(a.rate || 0);
    if (!(a.currency === 'RUB' && rate <= 1)) taxableInterest += c.interest;
    weightedRateNum += c.principalBalance * rate;

    const principal = Number(c.principalBalance ?? a.initialAmount ?? 0) || 0;
    const daily = Number.isFinite(Number(c.dailyInterest))
      ? Number(c.dailyInterest)
      : Number.isFinite(Number(c.dailyAccrual))
        ? Number(c.dailyAccrual)
        : (principal * (rate / 100)) / 365;
    dailyIncome += daily;
  }

  const weightedRate = primaryTotal > 0 ? weightedRateNum / primaryTotal : 0;
  const monthlyIncome = Math.round((primaryTotal * (weightedRate / 100)) / 12);

  const bankMap = new Map();
  for (const { a, c } of primaryEntries) {
    const bId = a.bankId || 'none';
    const bObj = banksById.get(bId);
    const cur = bankMap.get(bId) || {
      id: bId,
      name: bObj?.name || 'Без банка',
      color: bObj?.color || '#3390ec',
      sum: 0,
      finalSum: 0,
      ownerMap: new Map()
    };
    cur.sum += c.principalBalance;
    cur.finalSum += c.finalBalance;
    const oId = a.ownerId || 'default_owner';
    const o = cur.ownerMap.get(oId) || { total: 0, accountsCount: 0 };
    o.total += c.principalBalance;
    o.accountsCount += 1;
    cur.ownerMap.set(oId, o);
    bankMap.set(bId, cur);
  }

  const bankStats = [...bankMap.values()]
    .map(b => {
      const perOwner = [...b.ownerMap.entries()].map(([oId, o]) => {
        const personObj = ownersById.get(oId);
        const remaining = ASV_INSURANCE_LIMIT - o.total;
        const exceeded = Math.max(0, o.total - ASV_INSURANCE_LIMIT);
        const pct = Math.min(100, Math.round((o.total / ASV_INSURANCE_LIMIT) * 100));
        return {
          ownerId: oId,
          personName: ownerName(oId),
          personColor: personObj?.color || 'var(--accent)',
          totalRub: o.total,
          remaining,
          exceeded,
          pct,
          accountsCount: o.accountsCount
        };
      });
      return { ...b, perOwner };
    })
    .sort((a, b) => b.sum - a.sum);

  const typeMap = new Map();
  for (const { a, c } of primaryEntries) {
    typeMap.set(a.type, (typeMap.get(a.type) || 0) + c.principalBalance);
  }
  const typeLabels = {
    deposit: 'Вклады',
    savings: 'Накопительные счета',
    current: 'Текущие счета',
    card: 'Карты'
  };
  const typeStats = [...typeMap.entries()]
    .map(([key, sum]) => ({ key, label: typeLabels[key] || TYPE_NAMES[key] || key, sum }))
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

  const banksCardHTML = primaryEntries.length ? `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Распределение по банкам</h2>
          <p>Лимит АСВ 1,4 млн ₽ на человека в банке</p>
        </div>
      </div>
      <div class="stacked-bar">
        ${bankStats.map(b => {
          const pct = primaryTotal > 0 ? (b.sum / primaryTotal) * 100 : 0;
          return `<span style="width:${pct.toFixed(2)}%;background:${esc(b.color)}" title="${esc(b.name)}: ${pct.toFixed(1)}%"></span>`;
        }).join('')}
      </div>
      <div class="legend-list">
        ${bankStats.map(b => {
          const pct = primaryTotal > 0 ? Math.round((b.sum / primaryTotal) * 100) : 0;
          const isNamedBank = b.id !== 'none' && primaryCurrency === 'RUB';
          const showOwners = isNamedBank && b.perOwner && b.perOwner.length > 0;
          return `
            <div class="bank-legend-item" ${b.id !== 'none' ? `data-open-bank="${esc(b.id)}"` : ''}>
              <div class="legend-row">
                <span class="color-dot" style="background:${esc(b.color)}"></span>
                <span class="legend-name">${esc(b.name)}</span>
                <span class="muted small">${pct}%</span>
                <b>${mask(formatMoney(b.sum, primaryCurrency))}</b>
              </div>
              ${showOwners ? `
                <div class="bank-owners-sublist">
                  ${b.perOwner.map(p => {
                    const col = p.exceeded > 0 ? 'var(--red)' : p.pct > 85 ? 'var(--yellow)' : 'var(--green)';
                    return `
                      <div class="bank-owner-subrow">
                        <div class="bank-owner-subhead">
                          <span class="bank-owner-label">
                            <i class="color-dot" style="width:7px;height:7px;background:${esc(p.personColor)}"></i>
                            <b>${esc(p.personName)}</b>
                            <span class="muted">· ${mask(formatMoney(p.totalRub, 'RUB'))}</span>
                          </span>
                          <span class="bank-owner-limit ${p.exceeded > 0 ? 'negative' : 'muted'}">
                            ${p.exceeded > 0
                              ? `превышение +${mask(formatMoney(p.exceeded, 'RUB'))}`
                              : `свободно ${mask(formatMoney(p.remaining, 'RUB'))}`}
                          </span>
                        </div>
                        <div class="progress" style="height:4px">
                          <span style="width:${p.pct}%;background:${col}"></span>
                        </div>
                      </div>
                    `;
                  }).join('')}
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
        const color = banksById.get(a.bankId)?.color || 'var(--accent)';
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

  const structureTaxCardHTML = primaryEntries.length ? `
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

      ${ownerTotals.length > 1 ? `
        <div class="hero-owners">
          <div class="hero-owners-bar">
            ${ownerTotals.map((o, idx) => `
              <span style="width:${Math.max(o.exactPct, 4).toFixed(2)}%;opacity:${Math.max(0.45, 1 - idx * 0.22)}" title="${esc(o.personName)}: ${o.pct}%"></span>
            `).join('')}
          </div>
          <div class="hero-owners-grid">
            ${ownerTotals.map(o => `
              <div class="hero-owner-chip" data-open-person="${esc(o.ownerId)}" role="button" tabindex="0">
                <div class="hero-owner-chip-top">
                  <span class="hero-owner-dot" style="background:${esc(o.color)}"></span>
                  <span class="hero-owner-name">${esc(o.personName)}</span>
                  <span class="hero-owner-pct">${o.pct}%</span>
                </div>
                <div class="hero-owner-sum">${mask(formatMoney(o.total, primaryCurrency))}</div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${currencies.length > 1 ? `
        <div class="hero-currencies">
          ${currencies.filter(([c]) => c !== primaryCurrency).map(([c, v]) => `
            <span class="hero-curr-pill">${c}: <b>${mask(formatMoney(v, c))}</b></span>
          `).join('')}
        </div>
      ` : ''}

      <div class="hero-metrics">
        <div class="hero-metric">
          <span>За день (~)</span>
          <strong>+${mask(formatMoney(dailyIncome, primaryCurrency))}</strong>
        </div>
        <div class="hero-metric">
          <span>В месяц (~)</span>
          <strong>+${mask(formatMoney(monthlyIncome, primaryCurrency))}</strong>
        </div>
        <div class="hero-metric">
          <span>Проценты к сроку</span>
          <strong>+${mask(formatMoney(profitEndOfTerm, primaryCurrency))}</strong>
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
          <span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg></span>
          PDF-отчёт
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
  const txByAccount = new Map();
  for (const t of data.transactions || []) {
    const list = txByAccount.get(t.accountId);
    if (list) list.push(t);
    else txByAccount.set(t.accountId, [t]);
  }
  const histByAccount = new Map();
  for (const h of data.history || []) {
    const list = histByAccount.get(h.accountId);
    if (list) list.push(h);
    else histByAccount.set(h.accountId, [h]);
  }

  const filtered = data.accounts
    .filter(a => filterType === 'all' || a.type === filterType)
    .filter(a => matchesAnyInfo(accountSearchParts(a, data, bankName, accountCalc, txByAccount, histByAccount), searchTerm))
    .map(a => ({ a, c: accountCalc(a), dur: accountDurationDays(a) }));

  if (sortBy === 'balanceDesc') {
    filtered.sort((x, y) => y.c.principalBalance - x.c.principalBalance);
  } else if (sortBy === 'rateDesc') {
    filtered.sort((x, y) => Number(y.a.rate || 0) - Number(x.a.rate || 0));
  } else if (sortBy === 'durationAsc') {
    filtered.sort((x, y) => (x.dur ?? Number.MAX_SAFE_INTEGER) - (y.dur ?? Number.MAX_SAFE_INTEGER));
  } else if (sortBy === 'durationDesc') {
    filtered.sort((x, y) => (y.dur ?? -1) - (x.dur ?? -1));
  } else {
    filtered.sort((x, y) => String(x.a[sortBy] || '9999').localeCompare(String(y.a[sortBy] || '9999')));
  }

  const arr = filtered.map(x => x.a);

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
  const { data, hideBalances, activeAccounts, accountCalc, bankName, ownerName, bankSearchTerm = '', bankSortBy = 'balanceDesc', viewMode = 'cards' } = ctx;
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

      const ownerIds = [...new Set(bankAccs.map(x => x.ownerId || 'default_owner'))];
      const perOwner = ownerIds.map(oId => {
        const accs = bankAccs.filter(x => (x.ownerId || 'default_owner') === oId);
        const total = accs.reduce((s, x) => s + accountCalc(x).principalBalance, 0);
        const remaining = ASV_INSURANCE_LIMIT - total;
        const exceeded = Math.max(0, total - ASV_INSURANCE_LIMIT);
        const pct = Math.min(100, Math.round((total / ASV_INSURANCE_LIMIT) * 100));
        return {
          ownerId: oId,
          personName: ownerName(oId),
          totalRub: total,
          remaining,
          exceeded,
          pct,
          accountsCount: accs.length
        };
      });

      const totalFree = perOwner.reduce((s, p) => s + (p.exceeded > 0 ? -p.exceeded : p.remaining), 0);

      return {
        bank: b,
        allCount: allBankAccs.length,
        totalRub: bankTotal,
        perOwner,
        totalFree
      };
    });

  if (bankSortBy === 'balanceDesc') {
    items.sort((a, b) => b.totalRub - a.totalRub || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'balanceAsc') {
    items.sort((a, b) => a.totalRub - b.totalRub || a.bank.name.localeCompare(b.bank.name, 'ru'));
  } else if (bankSortBy === 'asvFreeDesc') {
    items.sort((a, b) => b.totalFree - a.totalFree || a.bank.name.localeCompare(b.bank.name, 'ru'));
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
          <p>${items.length} ${items.length === 1 ? 'банк' : items.length < 5 ? 'банка' : 'банков'} · лимит АСВ 1 400 000 ₽ на каждого человека в каждом банке</p>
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
          ${items.map(({ bank: b, allCount, totalRub, perOwner }) => {
            const color = b.color || '#2563eb';
            const initial = (b.name || 'Б').trim().slice(0, 1).toUpperCase();

            return `
              <div class="bank-row" data-open-bank="${b.id}" style="--bank-accent:${esc(color)};min-width:0;flex-wrap:wrap;gap:10px;cursor:pointer">
                <div class="bank-row-main" style="min-width:0;flex:1 1 220px">
                  <div class="bank-avatar bank-avatar-sm" style="background:${esc(color)};flex:none">${esc(initial)}</div>
                  <div class="bank-row-info" style="min-width:0">
                    <strong style="word-break:break-word">${esc(b.name)}</strong>
                    ${perOwner.length ? perOwner.map(p => {
                      const col = p.exceeded > 0 ? 'negative' : 'positive';
                      return `
                        <small class="${col}" style="display:block;word-break:break-word">
                          ${esc(p.personName)} · ${mask(formatMoney(p.totalRub, 'RUB'))} / ${formatMoney(ASV_INSURANCE_LIMIT, 'RUB')} ·
                          ${p.exceeded > 0 ? `Превышение: +${mask(formatMoney(p.exceeded, 'RUB'))}` : `Свободно: ${mask(formatMoney(p.remaining, 'RUB'))}`}
                        </small>
                        <div class="progress" style="height:4px;margin-top:4px;max-width:200px">
                          <span style="width:${p.pct}%;background:${p.exceeded > 0 ? 'var(--red)' : p.pct > 85 ? 'var(--yellow)' : 'var(--green)'}"></span>
                        </div>
                      `;
                    }).join('') : `<small class="muted">Нет активных вкладов в ₽</small>`}
                  </div>
                </div>

                <div class="bank-row-right" style="gap:10px;flex-wrap:wrap;justify-content:flex-end">
                  <div class="bank-row-money" style="text-align:right">
                    <b>${mask(formatMoney(totalRub, 'RUB'))}</b>
                    <span class="small muted" style="display:block">${allCount} ${allCount === 1 ? 'счёт' : allCount < 5 ? 'счёта' : 'счетов'}</span>
                  </div>
                  ${renderRowActionsHTML([
                    { label: 'Изменить', icon: '✎', title: 'Изменить банк', attrs: `data-edit-bank="${b.id}"` },
                    { label: 'Удалить', icon: '✕', cls: 'danger', title: 'Удалить банк', attrs: `data-delete-bank="${b.id}"` }
                  ])}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="bank-cards-grid">
          ${items.map(({ bank: b, allCount, totalRub, perOwner }) => {
            const color = b.color || '#2563eb';
            const initial = (b.name || 'Б').trim().slice(0, 1).toUpperCase();

            return `
              <article class="bank-card" data-open-bank="${b.id}" style="--bank-accent:${esc(color)};min-width:0;display:flex;flex-direction:column;cursor:pointer">
                <div class="bank-card-top" style="gap:10px;min-width:0">
                  <div class="bank-avatar" style="background:${esc(color)};flex:none">${esc(initial)}</div>
                  <div class="bank-card-info" style="min-width:0;flex:1">
                    <strong style="word-break:break-word">${esc(b.name)}</strong>
                    <small style="display:block;word-break:break-word">${allCount} ${allCount === 1 ? 'счёт' : allCount < 5 ? 'счёта' : 'счетов'}${b.comment ? ` · ${esc(b.comment)}` : ''}</small>
                  </div>
                  ${b.url ? `<a class="link-pill" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer" title="${esc(b.url)}" style="flex:none">Сайт ↗</a>` : ''}
                </div>

                <div class="bank-card-asv">
                  <div class="row-between" style="gap:8px;flex-wrap:wrap">
                    <span class="muted small">Размещено в ₽</span>
                    <b style="font-size:16px">${mask(formatMoney(totalRub, 'RUB'))}</b>
                  </div>
                  ${perOwner.length ? `
                    <div style="display:grid;gap:8px;margin-top:8px">
                      ${perOwner.map(p => {
                        const col = p.exceeded > 0 ? 'var(--red)' : p.pct > 85 ? 'var(--yellow)' : 'var(--green)';
                        return `
                          <div>
                            <div class="row-between small" style="margin-bottom:4px;gap:6px;flex-wrap:wrap">
                              <b>${esc(p.personName)}</b>
                              <span>${mask(formatMoney(p.totalRub, 'RUB'))} / ${formatMoney(ASV_INSURANCE_LIMIT, 'RUB')}</span>
                            </div>
                            <div class="progress" style="height:6px;margin-bottom:4px">
                              <span style="width:${p.pct}%;background:${col}"></span>
                            </div>
                            <div class="row-between small" style="margin-bottom:0;gap:6px;flex-wrap:wrap">
                              <span class="muted">${p.accountsCount} ${p.accountsCount === 1 ? 'вклад' : p.accountsCount < 5 ? 'вклада' : 'вкладов'}</span>
                              <span class="${p.exceeded > 0 ? 'negative' : 'positive'}">
                                ${p.exceeded > 0
                                  ? `Превышение: +${mask(formatMoney(p.exceeded, 'RUB'))}`
                                  : `Свободно: ${mask(formatMoney(p.remaining, 'RUB'))}`}
                              </span>
                            </div>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  ` : `<div class="muted small" style="margin-top:8px">Нет активных вкладов в ₽</div>`}
                </div>

                <div style="margin-top:auto">
                  ${renderCardActionsHTML([
                    { label: 'Изменить', attrs: `data-edit-bank="${b.id}"` },
                    { label: 'Удалить', cls: 'danger', attrs: `data-delete-bank="${b.id}"` }
                  ])}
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
  const {
    data,
    hideBalances,
    historySearchTerm = '',
    historyFilterType = 'all',
    historySortBy = 'dateDesc',
    historyLimit = HISTORY_PAGE_SIZE,
    viewMode = 'cards'
  } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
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

  const accountsById = new Map((data.accounts || []).map(a => [a.id, a]));
  const rawHistory = data.history || [];
  const hasQuery = Boolean(normalizeSearch(historySearchTerm));

  const enriched = rawHistory.map(h => {
    const acc = accountsById.get(h.accountId) || h.snapshot || {};
    const accName = acc.name || 'Счёт удалён';
    const currency = acc.currency || data.settings.currency || 'RUB';
    const isRate = h.type === 'rate';

    let valueText = '';
    let numVal = Number(h.amountAfter ?? h.amountBefore ?? 0);
    if (isRate && h.amountAfter !== undefined) {
      valueText = `${Number(h.amountAfter).toFixed(2)}%`;
      numVal = Number(h.amountAfter || 0);
    } else if (h.amountAfter !== undefined) {
      valueText = mask(formatMoney(h.amountAfter, currency));
    }

    return {
      h,
      accName,
      currency,
      isRate,
      valueText,
      numVal,
      label: labels[h.type] || h.type
    };
  });

  const filtered = enriched.filter(({ h, accName, currency, valueText, label }) => {
    if (historyFilterType !== 'all' && h.type !== historyFilterType) return false;
    if (hasQuery) {
      const parts = [
        label,
        h.type,
        accName,
        h.comment,
        valueText,
        h.amountAfter !== undefined && !h.isRate ? moneySearchTokens(h.amountAfter, currency) : '',
        dateSearchTokens(h.date)
      ];
      if (!matchesAnyInfo(parts, historySearchTerm)) return false;
    }
    return true;
  });

  if (historySortBy === 'dateAsc') {
    filtered.sort((a, b) => String(a.h.date || '').localeCompare(String(b.h.date || '')) || String(a.h.createdAt || '').localeCompare(String(b.h.createdAt || '')));
  } else if (historySortBy === 'amountDesc') {
    filtered.sort((a, b) => b.numVal - a.numVal || String(b.h.date || '').localeCompare(String(a.h.date || '')));
  } else {
    filtered.sort((a, b) => String(b.h.date || '').localeCompare(String(a.h.date || '')) || String(b.h.createdAt || '').localeCompare(String(a.h.createdAt || '')));
  }

  const effectiveLimit = Math.max(HISTORY_PAGE_SIZE, Number(historyLimit) || HISTORY_PAGE_SIZE);
  const shown = filtered.slice(0, effectiveLimit);
  const remaining = Math.max(0, filtered.length - shown.length);

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Журнал операций</h2>
          <p>Показано ${shown.length} из ${filtered.length} ${filtered.length === 1 ? 'записи' : 'записей'} · нажмите на запись для просмотра</p>
        </div>
        <button data-action="export-csv">Экспорт CSV</button>
      </div>

      ${rawHistory.length ? `
        <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
          <input id="history-search" placeholder="Поиск по всей истории: счёт, операция, сумма, дата…" value="${esc(historySearchTerm)}">
          <select id="history-type-filter">
            <option value="all" ${historyFilterType === 'all' ? 'selected' : ''}>Все операции</option>
            ${Object.entries(labels).map(([k, v]) => `<option value="${k}" ${historyFilterType === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
          <select id="history-sort">
            <option value="dateDesc" ${historySortBy === 'dateDesc' ? 'selected' : ''}>Сначала новые</option>
            <option value="dateAsc" ${historySortBy === 'dateAsc' ? 'selected' : ''}>Сначала старые</option>
            <option value="amountDesc" ${historySortBy === 'amountDesc' ? 'selected' : ''}>По значению (большие)</option>
          </select>
          ${viewToggleHTML(viewMode)}
        </div>
      ` : ''}

      ${shown.length ? (viewMode === 'list' ? `
        <div class="acc-rows-list">
          ${shown.map(({ h, accName, valueText, label }) => `
            <div class="acc-row" data-history-item="${esc(h.id)}" style="--bank-accent:var(--accent);min-width:0;flex-wrap:wrap;gap:10px;cursor:pointer">
              <div class="acc-row-main" style="min-width:0;flex:1 1 220px">
                <span class="color-dot" style="background:var(--accent);flex:none"></span>
                <div class="acc-row-info" style="min-width:0">
                  <div class="acc-row-title-line">
                    <strong style="word-break:break-word">${esc(label)} · ${esc(accName)}</strong>
                  </div>
                  <small style="display:block;word-break:break-word">${formatDate(h.date)}${h.comment ? ` · ${esc(h.comment)}` : ''}</small>
                </div>
              </div>
              <div class="acc-row-right" style="gap:10px;flex-wrap:wrap;justify-content:flex-end">
                <div class="acc-row-money" style="text-align:right">
                  <b>${valueText || '—'}</b>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="acc-cards-grid">
          ${shown.map(({ h, accName, valueText, label }) => `
            <article class="acc-card" data-history-item="${esc(h.id)}" style="--bank-accent:var(--accent);min-width:0;display:flex;flex-direction:column;cursor:pointer">
              <div class="acc-card-stripe"></div>
              <div class="acc-card-head" style="gap:8px;min-width:0">
                <div class="acc-card-bank" style="min-width:0">
                  <span class="color-dot" style="background:var(--accent);flex:none"></span>
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</span>
                </div>
                <span class="pill" style="flex:none">${formatDate(h.date)}</span>
              </div>
              <div class="acc-card-title" style="word-break:break-word">${esc(accName)}</div>
              <div class="acc-card-money">
                <div class="acc-card-sum">${valueText || '—'}</div>
              </div>
              ${h.comment ? `<div class="acc-card-term" style="word-break:break-word">${esc(h.comment)}</div>` : ''}
            </article>
          `).join('')}
        </div>
      `) : `
        <div class="empty">
          <div class="emoji">◷</div>
          <strong>${rawHistory.length ? 'Ничего не найдено' : 'История пока пуста'}</strong>
          <span>${rawHistory.length ? 'Попробуйте изменить запрос или фильтр.' : 'Здесь появятся операции и изменения счетов.'}</span>
        </div>
      `}

      ${remaining > 0 ? `
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid var(--border)">
          <span class="muted small">Осталось ещё ${remaining} ${remaining === 1 ? 'запись' : remaining < 5 ? 'записи' : 'записей'}</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="primary" data-action="history-load-more">Показать ещё ${Math.min(HISTORY_PAGE_SIZE, remaining)}</button>
            <button type="button" data-action="history-show-all">Показать все</button>
          </div>
        </div>
      ` : ''}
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
          ${listToShow.map(ev => accountRowItem(ev.account, ctx, ev, { showActions: false })).join('')}
        </div>
      ` : `
        <div class="acc-cards-grid">
          ${listToShow.map(ev => accountCardItem(ev.account, ctx, ev, { showActions: false })).join('')}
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
  const { data, cloudUser, profile } = ctx;
  const s = data.settings;
  const currentYear = new Date().getFullYear();
  const autoLimitRub = getAnnualTaxLimit(currentYear, 0) / 100;
  const rawStored = Number(s.taxLimit || 0);
  const customRub = rawStored === 150000000 ? 0 : rawStored / 100;

  const profileName = profile?.displayName || s.profile?.name || 'Профиль';
  const profileInitial = profile?.initial || (Array.from(profileName)[0] || 'П').toUpperCase();
  const profileColor = profile?.color || s.profile?.color || '#2563eb';
  const accountEmail = cloudUser?.email || 'Авторизован';
  const alarmTime = s.calendar?.alarmTime || '09:00';

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Профиль и аккаунт</h2>
          <p>Синхронизация с сервером выполняется автоматически при каждом изменении</p>
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;border-radius:14px;background:var(--surface2);border:1px solid var(--border);margin-bottom:14px;min-width:0">
        <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1 1 200px">
          <span class="profile-avatar" style="width:42px;height:42px;font-size:17px;flex:none;background:${esc(profileColor)}">${esc(profileInitial)}</span>
          <div style="min-width:0">
            <strong style="display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(profileName)}</strong>
            <small class="muted" style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(accountEmail)}</small>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" data-action="open-profile">Профиль и JSON</button>
          <button type="button" class="danger" data-action="logout">Выйти</button>
        </div>
      </div>
    </div>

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
        <label>Время напоминания (МСК, UTC+3)
          <input id="alarm-time" type="time" value="${esc(alarmTime)}">
        </label>
        <label class="checkline"><input id="ics-details" type="checkbox" ${s.calendar?.includeDetails ? 'checked' : ''}> Включать детали счёта в календарь</label>
        <div class="wide">
          <label>Напоминать о событиях календаря (в ${esc(alarmTime)} по МСК)</label>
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
        <button type="button" class="export-csv" data-action="export-csv">Экспорт CSV</button>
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
}

export function peopleView(ctx) {
  const {
    data,
    hideBalances,
    activeTaxLimit,
    peopleSearchTerm = '',
    peopleFilterStatus = 'all',
    peopleSortBy = 'balanceDesc',
    viewMode = 'cards'
  } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const owners = data.owners || [];
  const canDelete = owners.length > 1;
  const currentYear = new Date().getFullYear();
  const taxLimit = activeTaxLimit(currentYear);

  const activeByOwner = new Map();
  for (const a of data.accounts || []) {
    if (a.status !== 'active') continue;
    const oId = a.ownerId || 'default_owner';
    const list = activeByOwner.get(oId);
    if (list) list.push(a);
    else activeByOwner.set(oId, [a]);
  }

  const enriched = owners.map(person => {
    const accs = activeByOwner.get(person.id) || [];
    let totalRub = 0;
    let profitRub = 0;
    const bankRubMap = new Map();

    for (const a of accs) {
      if (a.currency !== 'RUB') continue;
      const c = ctx.accountCalc(a);
      totalRub += c.principalBalance;
      profitRub += c.netProfit;
      const bId = a.bankId || 'none';
      bankRubMap.set(bId, (bankRubMap.get(bId) || 0) + c.principalBalance);
    }

    let hasExceeded = false;
    for (const sum of bankRubMap.values()) {
      if (sum > ASV_INSURANCE_LIMIT) {
        hasExceeded = true;
        break;
      }
    }

    return { person, accs, totalRub, profitRub, hasExceeded };
  });

  const filtered = enriched.filter(({ person, accs, totalRub, hasExceeded }) => {
    if (peopleFilterStatus === 'withAccounts' && !accs.length) return false;
    if (peopleFilterStatus === 'noAccounts' && accs.length > 0) return false;
    if (peopleFilterStatus === 'exceeded' && !hasExceeded) return false;

    if (peopleSearchTerm) {
      const parts = [
        person.name,
        person.comment,
        moneySearchTokens(totalRub, 'RUB'),
        ...accs.flatMap(a => accountSearchParts(a, data, ctx.bankName, ctx.accountCalc))
      ];
      if (!matchesAnyInfo(parts, peopleSearchTerm)) return false;
    }
    return true;
  });

  if (peopleSortBy === 'balanceAsc') {
    filtered.sort((a, b) => a.totalRub - b.totalRub || a.person.name.localeCompare(b.person.name, 'ru'));
  } else if (peopleSortBy === 'accountsDesc') {
    filtered.sort((a, b) => b.accs.length - a.accs.length || b.totalRub - a.totalRub);
  } else if (peopleSortBy === 'name') {
    filtered.sort((a, b) => a.person.name.localeCompare(b.person.name, 'ru'));
  } else {
    filtered.sort((a, b) => b.totalRub - a.totalRub || a.person.name.localeCompare(b.person.name, 'ru'));
  }

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>Люди</h2>
          <p>${filtered.length} ${filtered.length === 1 ? 'человек' : filtered.length < 5 ? 'человека' : 'человек'} · владельцы счетов, суммы и лимиты АСВ (1,4 млн ₽)</p>
        </div>
        <button type="button" class="primary" data-action="add-person">＋ Добавить</button>
      </div>

      ${owners.length ? `
        <div class="toolbar toolbar-with-view" style="margin-bottom:16px">
          <input id="people-search" placeholder="Поиск по имени, комментарию, сумме, вкладу…" value="${esc(peopleSearchTerm)}">
          <select id="people-filter">
            <option value="all" ${peopleFilterStatus === 'all' ? 'selected' : ''}>Все владельцы</option>
            <option value="withAccounts" ${peopleFilterStatus === 'withAccounts' ? 'selected' : ''}>С активными счетами</option>
            <option value="noAccounts" ${peopleFilterStatus === 'noAccounts' ? 'selected' : ''}>Без активных счетов</option>
            <option value="exceeded" ${peopleFilterStatus === 'exceeded' ? 'selected' : ''}>С превышением АСВ</option>
          </select>
          <select id="people-sort">
            <option value="balanceDesc" ${peopleSortBy === 'balanceDesc' ? 'selected' : ''}>По сумме (крупные)</option>
            <option value="balanceAsc" ${peopleSortBy === 'balanceAsc' ? 'selected' : ''}>По сумме (меньшие)</option>
            <option value="accountsDesc" ${peopleSortBy === 'accountsDesc' ? 'selected' : ''}>По числу счетов</option>
            <option value="name" ${peopleSortBy === 'name' ? 'selected' : ''}>По имени</option>
          </select>
          ${viewToggleHTML(viewMode)}
        </div>
      ` : ''}

      ${filtered.length ? (viewMode === 'list' ? `
        <div class="bank-rows-list">
          ${filtered.map(({ person, accs, totalRub, profitRub, hasExceeded }) => {
            const color = person.color || '#2563eb';
            const initial = (person.name || 'Ч').trim().slice(0, 1).toUpperCase();

            return `
              <div class="bank-row" data-open-person="${person.id}" style="--bank-accent:${esc(color)};min-width:0;flex-wrap:wrap;gap:10px;cursor:pointer">
                <div class="bank-row-main" style="min-width:0;flex:1 1 220px">
                  <div class="bank-avatar bank-avatar-sm" style="background:${esc(color)};flex:none">${esc(initial)}</div>
                  <div class="bank-row-info" style="min-width:0">
                    <strong style="word-break:break-word">${esc(person.name)}</strong>
                    <small class="muted" style="display:block;word-break:break-word">
                      ${accs.length} ${accs.length === 1 ? 'активный счёт' : accs.length < 5 ? 'активных счёта' : 'активных счетов'}${person.comment ? ` · ${esc(person.comment)}` : ''}
                    </small>
                    <small class="${hasExceeded ? 'negative' : 'positive'}" style="display:block;word-break:break-word">
                      Прибыль к сроку: +${mask(formatMoney(profitRub, 'RUB'))}${hasExceeded ? ' · Есть превышение лимита АСВ' : ''}
                    </small>
                  </div>
                </div>

                <div class="bank-row-right" style="gap:10px;flex-wrap:wrap;justify-content:flex-end">
                  <div class="bank-row-money" style="text-align:right">
                    <b>${mask(formatMoney(totalRub, 'RUB'))}</b>
                  </div>
                  ${renderRowActionsHTML([
                    { label: 'Изменить', icon: '✎', title: 'Изменить человека', attrs: `data-edit-person="${person.id}"` },
                    ...(canDelete ? [{ label: 'Удалить', icon: '✕', cls: 'danger', title: 'Удалить человека', attrs: `data-delete-person="${person.id}"` }] : [])
                  ])}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="bank-cards-grid">
          ${filtered.map(({ person, accs, totalRub, profitRub, hasExceeded }) => {
            const color = person.color || '#2563eb';
            const initial = (person.name || 'Ч').trim().slice(0, 1).toUpperCase();

            return `
              <article class="bank-card" data-open-person="${person.id}" style="--bank-accent:${esc(color)};min-width:0;display:flex;flex-direction:column;cursor:pointer">
                <div class="bank-card-top" style="gap:10px;min-width:0">
                  <div class="bank-avatar" style="background:${esc(color)};flex:none">${esc(initial)}</div>
                  <div class="bank-card-info" style="min-width:0;flex:1">
                    <strong style="word-break:break-word">${esc(person.name)}</strong>
                    <small style="display:block;word-break:break-word">${accs.length} ${accs.length === 1 ? 'активный счёт' : accs.length < 5 ? 'активных счёта' : 'активных счетов'}${person.comment ? ` · ${esc(person.comment)}` : ''}</small>
                  </div>
                  ${hasExceeded ? `<span class="pill red" style="flex:none">АСВ > 1,4M</span>` : ''}
                </div>

                <div class="bank-card-asv">
                  <div class="row-between" style="gap:8px;flex-wrap:wrap">
                    <span class="muted small">Капитал в ₽</span>
                    <b style="font-size:16px">${mask(formatMoney(totalRub, 'RUB'))}</b>
                  </div>
                  <div class="row-between small" style="margin-top:6px;margin-bottom:0;gap:8px;flex-wrap:wrap">
                    <span class="muted">Прибыль к сроку</span>
                    <span class="positive">+${mask(formatMoney(profitRub, 'RUB'))}</span>
                  </div>
                </div>

                <div style="margin-top:auto">
                  ${renderCardActionsHTML([
                    { label: 'Изменить', attrs: `data-edit-person="${person.id}"` },
                    ...(canDelete ? [{ label: 'Удалить', cls: 'danger', attrs: `data-delete-person="${person.id}"` }] : [])
                  ])}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `) : `
        <div class="empty">
          <div class="emoji">👥</div>
          <strong>${owners.length ? 'Ничего не найдено' : 'Пока нет людей'}</strong>
          <span>${owners.length ? 'Попробуйте изменить поисковый запрос или фильтр.' : 'Добавьте владельца счетов, чтобы разделять вклады и лимиты АСВ.'}</span>
          ${!owners.length ? `<p><button type="button" class="primary" data-action="add-person">Добавить человека</button></p>` : ''}
        </div>
      `}
      ${taxLimit ? `<p class="footer-note">Годовой налоговый лимит (${currentYear}): ${formatMoney(taxLimit, 'RUB')}</p>` : ''}
    </div>
  `;
}

export function personDetailView(ctx) {
  const { data, hideBalances, selectedPersonId, viewMode = 'cards' } = ctx;
  const mask = str => (hideBalances ? '••••••' : str);
  const owners = data.owners || [];
  const person = owners.find(o => o.id === selectedPersonId) || owners[0];

  if (!person) {
    return `
      <div class="card">
        <div class="empty">
          <strong>Человек не найден</strong>
          <p><button type="button" class="ghost" data-page="people">← К списку людей</button></p>
        </div>
      </div>
    `;
  }

  const personAccs = (data.accounts || []).filter(
    a => (a.ownerId || 'default_owner') === person.id
  );
  const activePersonAccs = personAccs.filter(a => a.status === 'active');
  const totalRub = activePersonAccs
    .filter(a => a.currency === 'RUB')
    .reduce((s, a) => s + ctx.accountCalc(a).principalBalance, 0);

  return `
    <div class="card">
      <div class="section-head">
        <div>
          <h2>${esc(person.name)}</h2>
          <p>${person.comment ? esc(person.comment) : 'Профиль владельца вкладов и счетов'}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="ghost" data-page="people">← Назад</button>
          <button type="button" data-edit-person="${person.id}">Изменить</button>
          ${owners.length > 1 ? `<button type="button" class="danger" data-delete-person="${person.id}">Удалить</button>` : ''}
          <button type="button" class="primary" data-action="add-account" data-preset-owner="${person.id}">＋ Вклад</button>
        </div>
      </div>

      <div class="detail-grid" style="margin-bottom:16px">
        <div class="detail-box">
          <small>Активно в ₽</small>
          <strong>${mask(formatMoney(totalRub, 'RUB'))}</strong>
        </div>
        <div class="detail-box">
          <small>Активных счетов</small>
          <strong>${activePersonAccs.length}</strong>
        </div>
        <div class="detail-box">
          <small>Всего продуктов</small>
          <strong>${personAccs.length}</strong>
        </div>
      </div>

      ${personAccs.length ? (viewMode === 'list' ? `
        <div class="acc-rows-list">
          ${personAccs.map(a => accountRowItem(a, ctx)).join('')}
        </div>
      ` : `
        <div class="acc-cards-grid">
          ${personAccs.map(a => accountCardItem(a, ctx)).join('')}
        </div>
      `) : `
        <div class="empty">
          <div class="emoji">▤</div>
          <strong>У этого человека пока нет счетов</strong>
          <span>Добавьте вклад или накопительный счёт на имя «${esc(person.name)}».</span>
        </div>
      `}
    </div>
  `;
}
