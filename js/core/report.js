// js/core/report.js
import {
  calculateAccount,
  calculatePersonBankLimit,
  formatMoney,
  formatDate,
  ASV_INSURANCE_LIMIT,
  getAnnualTaxLimit
} from './calculations.js';
import { esc, TYPE_NAMES, today } from './utils.js';

const TX_TYPE_LABELS = {
  deposit: 'Пополнение',
  withdraw: 'Снятие',
  adjustment: 'Корректировка',
  rate: 'Смена ставки'
};

const HISTORY_TYPE_LABELS = {
  create: 'Создание',
  deposit: 'Пополнение',
  withdraw: 'Снятие',
  rate: 'Ставка',
  adjustment: 'Корректировка',
  close: 'Закрытие',
  interest: 'Проценты',
  edit: 'Изменение'
};

const STATUS_LABELS = {
  active: 'Активен',
  archived: 'В архиве',
  closed: 'Закрыт'
};

const INTEREST_PAYMENT_LABELS = {
  end: 'В конце срока',
  monthly: 'Ежемесячно',
  quarterly: 'Ежеквартально',
  daily: 'Ежедневно'
};

function formatDateTimeRu(iso) {
  if (!iso) return '—';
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

function formatTotalsMap(map) {
  const entries = Object.entries(map || {}).filter(([, val]) => Number(val) !== 0);
  if (!entries.length) return '0 ₽';
  return entries.map(([curr, val]) => formatMoney(val, curr)).join(' · ');
}

function getOwnerName(owners, id) {
  return (owners || []).find(o => o.id === id)?.name || (owners || [])[0]?.name || 'Без владельца';
}

function getBankName(banks, id) {
  return (banks || []).find(b => b.id === id)?.name || 'Без банка';
}

function getAccountName(accounts, id) {
  return (accounts || []).find(a => a.id === id)?.name || 'Счёт удалён';
}

/**
 * Генерирует компактный HTML-документ отчёта со всеми данными из JSON-состояния приложения.
 */
export function buildReportHTML(data, { generatedAt = new Date().toISOString() } = {}) {
  const banks = Array.isArray(data?.banks) ? data.banks : [];
  const owners = Array.isArray(data?.owners) ? data.owners : [];
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const transactions = Array.isArray(data?.transactions) ? data.transactions : [];
  const history = Array.isArray(data?.history) ? data.history : [];
  const calendarEvents = Array.isArray(data?.calendarEvents) ? data.calendarEvents : [];
  const settings = data?.settings || {};
  const profileName = String(settings?.profile?.name || '').trim() || 'Не указано';
  const currency = settings?.currency || 'RUB';
  const taxYear = new Date().getFullYear();
  const rawTax = Number(settings?.taxLimit || 0);
  const taxLimit = getAnnualTaxLimit(taxYear, rawTax === 150000000 ? 0 : rawTax);

  const activeAccounts = accounts.filter(a => a.status === 'active');

  // Общие итоги по активным счетам
  const totalsByCurrency = {};
  const accruedByCurrency = {};
  const profitByCurrency = {};
  for (const a of activeAccounts) {
    const c = calculateAccount(a, transactions);
    const curr = a.currency || 'RUB';
    totalsByCurrency[curr] = (totalsByCurrency[curr] || 0) + c.principalBalance;
    accruedByCurrency[curr] = (accruedByCurrency[curr] || 0) + c.interestAccrued;
    profitByCurrency[curr] = (profitByCurrency[curr] || 0) + c.netProfit;
  }

  // Сводка по владельцам
  const ownersRows = owners.map(o => {
    const oAccs = activeAccounts.filter(a => (a.ownerId || owners[0]?.id) === o.id);
    const sumMap = {};
    const profMap = {};
    for (const a of oAccs) {
      const c = calculateAccount(a, transactions);
      const curr = a.currency || 'RUB';
      sumMap[curr] = (sumMap[curr] || 0) + c.principalBalance;
      profMap[curr] = (profMap[curr] || 0) + c.netProfit;
    }
    return `
      <tr>
        <td><b>${esc(o.name)}</b></td>
        <td class="num">${oAccs.length}</td>
        <td class="num">${esc(formatTotalsMap(sumMap))}</td>
        <td class="num positive">${esc(formatTotalsMap(profMap))}</td>
        <td>${esc(o.comment || '—')}</td>
      </tr>
    `;
  }).join('');

  // Сводка по банкам и АСВ
  const banksRows = banks.map(b => {
    const bAccs = activeAccounts.filter(a => a.bankId === b.id);
    const rubAccs = bAccs.filter(a => (a.currency || 'RUB') === 'RUB');
    const rubTotal = rubAccs.reduce((s, a) => s + calculateAccount(a, transactions).principalBalance, 0);
    const ownerIds = [...new Set(rubAccs.map(a => a.ownerId || owners[0]?.id || 'default_owner'))];
    const exceededOwners = ownerIds.filter(oId =>
      calculatePersonBankLimit(accounts, transactions, oId, b.id).exceeded > 0
    ).length;

    const capacity = (ownerIds.length || 1) * ASV_INSURANCE_LIMIT;
    const free = capacity - rubTotal;
    const statusText = rubTotal === 0
      ? '—'
      : exceededOwners > 0
        ? `Превышен у ${exceededOwners} чел.`
        : `В лимите (свободно ${formatMoney(free, 'RUB')})`;

    return `
      <tr>
        <td><b>${esc(b.name)}</b></td>
        <td class="num">${bAccs.length}</td>
        <td class="num">${esc(formatMoney(rubTotal, 'RUB'))}</td>
        <td class="${exceededOwners > 0 ? 'negative' : 'muted'}">${esc(statusText)}</td>
        <td>${esc(b.comment || b.url || '—')}</td>
      </tr>
    `;
  }).join('');

  // Все счета и вклады
  const sortedAccounts = [...accounts].sort((a, b) => {
    if (a.status !== b.status) {
      const order = { active: 0, archived: 1, closed: 2 };
      return (order[a.status] ?? 9) - (order[b.status] ?? 9);
    }
    return calculateAccount(b, transactions).principalBalance - calculateAccount(a, transactions).principalBalance;
  });

  const accountsRows = sortedAccounts.map(a => {
    const c = calculateAccount(a, transactions);
    const curr = a.currency || 'RUB';
    const typeLabel = TYPE_NAMES[a.type] || a.type || '—';
    const payLabel = INTEREST_PAYMENT_LABELS[a.interestPayment] || a.interestPayment || '—';
    const term = a.endDate
      ? `${formatDate(a.startDate)} — ${formatDate(a.endDate)}`
      : `${formatDate(a.startDate)} (бессрочно)`;

    return `
      <tr>
        <td>
          <b>${esc(a.name)}</b>
          ${a.comment ? `<div class="sub">${esc(a.comment)}</div>` : ''}
          ${a.tags?.length ? `<div class="sub">Теги: ${esc(a.tags.join(', '))}</div>` : ''}
        </td>
        <td>${esc(getOwnerName(owners, a.ownerId))}</td>
        <td>${esc(getBankName(banks, a.bankId))}</td>
        <td>${esc(typeLabel)}<div class="sub">${esc(payLabel)}${a.capitalization ? ', капит.' : ''}</div></td>
        <td class="num">${esc(formatMoney(c.principalBalance, curr))}</td>
        <td class="num">${Number(a.rate || 0).toFixed(2)}%<div class="sub">эфф. ${c.effectiveRate.toFixed(2)}%</div></td>
        <td class="num positive">+${esc(formatMoney(c.interestAccrued, curr))}<div class="sub">к сроку: +${esc(formatMoney(c.netProfit, curr))}</div></td>
        <td>${esc(term)}</td>
        <td><span class="badge ${a.status === 'active' ? 'active' : ''}">${esc(STATUS_LABELS[a.status] || a.status)}</span></td>
      </tr>
    `;
  }).join('');

  // Операции
  const sortedTx = [...transactions].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const txRows = sortedTx.map(t => {
    const acc = accounts.find(a => a.id === t.accountId);
    const curr = acc?.currency || 'RUB';
    const label = TX_TYPE_LABELS[t.type] || t.type;
    const amountText = t.type === 'adjustment' && t.amountAfter !== undefined
      ? `${formatMoney(t.amountBefore || 0, curr)} → ${formatMoney(t.amountAfter, curr)}`
      : formatMoney(t.amount || 0, curr);

    return `
      <tr>
        <td>${esc(formatDate(t.date))}</td>
        <td>${esc(getAccountName(accounts, t.accountId))}</td>
        <td>${esc(label)}</td>
        <td class="num">${esc(amountText)}</td>
        <td>${esc(t.comment || '—')}</td>
      </tr>
    `;
  }).join('');

  // История изменений
  const sortedHistory = [...history].sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) ||
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const historyRows = sortedHistory.map(h => {
    const acc = accounts.find(a => a.id === h.accountId);
    const curr = acc?.currency || h.snapshot?.currency || 'RUB';
    const isRate = h.type === 'rate';
    const before = h.amountBefore !== undefined && h.amountBefore !== null
      ? (isRate ? `${Number(h.amountBefore).toFixed(2)}%` : formatMoney(h.amountBefore, curr))
      : '—';
    const after = h.amountAfter !== undefined && h.amountAfter !== null
      ? (isRate ? `${Number(h.amountAfter).toFixed(2)}%` : formatMoney(h.amountAfter, curr))
      : '—';

    return `
      <tr>
        <td>${esc(formatDate(h.date))}</td>
        <td>${esc(HISTORY_TYPE_LABELS[h.type] || h.type)}</td>
        <td>${esc(getAccountName(accounts, h.accountId))}</td>
        <td class="num">${esc(before)} → ${esc(after)}</td>
        <td>${esc(h.comment || '—')}</td>
      </tr>
    `;
  }).join('');

  // События календаря
  const calendarRows = [...calendarEvents]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    .map(ev => `
      <tr>
        <td>${esc(formatDate(ev.date))}</td>
        <td>${esc(ev.title || ev.type)}</td>
        <td>${esc(getAccountName(accounts, ev.accountId))}</td>
        <td>${esc(ev.status || 'active')}</td>
        <td>${esc(ev.alarmTime || settings?.calendar?.alarmTime || '09:00')}</td>
      </tr>
    `).join('');

  const alarmDays = (settings?.calendar?.alarmDays || [14, 7, 1]).join(', ');

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Отчёт Капитал — ${esc(today())}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 11mm 10mm 12mm 10mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      font-size: 9px;
      line-height: 1.32;
      color: #0f172a;
      background: #ffffff;
    }
    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      padding-bottom: 8px;
      margin-bottom: 10px;
      border-bottom: 2px solid #1d4ed8;
    }
    .report-title h1 {
      margin: 0;
      font-size: 16px;
      letter-spacing: -0.02em;
      color: #0f172a;
    }
    .report-title p {
      margin: 2px 0 0;
      font-size: 9px;
      color: #475569;
    }
    .report-meta {
      text-align: right;
      font-size: 8.5px;
      color: #475569;
      line-height: 1.4;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
      margin-bottom: 12px;
    }
    .kpi-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 6px 8px;
      background: #f8fafc;
    }
    .kpi-card small {
      display: block;
      font-size: 7.5px;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      margin-bottom: 2px;
    }
    .kpi-card strong {
      font-size: 11px;
      color: #0f172a;
    }
    .kpi-card strong.positive { color: #15803d; }
    h2 {
      font-size: 10.5px;
      margin: 11px 0 4px;
      padding-bottom: 2px;
      border-bottom: 1px solid #e2e8f0;
      color: #1e293b;
      page-break-after: avoid;
      break-after: avoid;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
      font-size: 8px;
      table-layout: auto;
    }
    thead { display: table-header-group; }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 3.5px 5px;
      text-align: left;
      vertical-align: top;
      word-break: break-word;
    }
    th {
      background: #1e293b;
      color: #ffffff;
      font-weight: 600;
      font-size: 7.6px;
      white-space: nowrap;
    }
    tbody tr:nth-child(even) td {
      background: #f8fafc;
    }
    td.num, th.num {
      text-align: right;
      white-space: nowrap;
    }
    .sub {
      font-size: 7.1px;
      color: #64748b;
      margin-top: 1px;
    }
    .positive { color: #15803d; font-weight: 600; }
    .negative { color: #b91c1c; font-weight: 600; }
    .muted { color: #64748b; }
    .badge {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 999px;
      font-size: 7px;
      background: #e2e8f0;
      color: #334155;
      white-space: nowrap;
    }
    .badge.active {
      background: #dcfce7;
      color: #166534;
    }
    .empty-note {
      font-size: 8px;
      color: #64748b;
      margin: 2px 0 8px;
    }
    .settings-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
      margin-top: 4px;
    }
    .settings-box {
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 4px 6px;
      font-size: 7.8px;
      background: #f8fafc;
    }
    .report-footer {
      margin-top: 10px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      font-size: 7.5px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <header class="report-header">
    <div class="report-title">
      <h1>Капитал — полный отчёт по вкладам и счетам</h1>
      <p>Профиль: <b>${esc(profileName)}</b> · Основная валюта: <b>${esc(currency)}</b></p>
    </div>
    <div class="report-meta">
      <div>Дата составления: <b>${esc(formatDateTimeRu(generatedAt))}</b></div>
      <div>Обновлено в БД: <b>${esc(formatDateTimeRu(settings?.updatedAt))}</b></div>
      <div>Владельцев: ${owners.length} · Банков: ${banks.length} · Счетов: ${accounts.length} · Операций: ${transactions.length}</div>
    </div>
  </header>

  <section class="kpi-grid">
    <div class="kpi-card">
      <small>Активное тело (итого)</small>
      <strong>${esc(formatTotalsMap(totalsByCurrency))}</strong>
    </div>
    <div class="kpi-card">
      <small>Начислено на сегодня</small>
      <strong class="positive">+${esc(formatTotalsMap(accruedByCurrency))}</strong>
    </div>
    <div class="kpi-card">
      <small>Прибыль к сроку</small>
      <strong class="positive">+${esc(formatTotalsMap(profitByCurrency))}</strong>
    </div>
    <div class="kpi-card">
      <small>Налоговый порог (${taxYear})</small>
      <strong>${esc(formatMoney(taxLimit, 'RUB'))}</strong>
    </div>
  </section>

  <h2>1. Сводка по владельцам (${owners.length})</h2>
  ${owners.length ? `
    <table>
      <thead>
        <tr>
          <th>Владелец</th>
          <th class="num">Актив. счетов</th>
          <th class="num">Тело вкладов</th>
          <th class="num">Прибыль к сроку</th>
          <th>Комментарий</th>
        </tr>
      </thead>
      <tbody>${ownersRows}</tbody>
    </table>
  ` : '<p class="empty-note">Нет данных по владельцам.</p>'}

  <h2>2. Банки и лимит АСВ (${banks.length})</h2>
  ${banks.length ? `
    <table>
      <thead>
        <tr>
          <th>Банк</th>
          <th class="num">Актив. счетов</th>
          <th class="num">Сумма в ₽</th>
          <th>Статус АСВ (1,4 млн ₽ / чел.)</th>
          <th>Комментарий / ссылка</th>
        </tr>
      </thead>
      <tbody>${banksRows}</tbody>
    </table>
  ` : '<p class="empty-note">Нет добавленных банков.</p>'}

  <h2>3. Счета и вклады (${accounts.length}, активных: ${activeAccounts.length})</h2>
  ${accounts.length ? `
    <table>
      <thead>
        <tr>
          <th>Название / детали</th>
          <th>Владелец</th>
          <th>Банк</th>
          <th>Тип</th>
          <th class="num">Тело</th>
          <th class="num">Ставка</th>
          <th class="num">Начислено / прибыль</th>
          <th>Срок</th>
          <th>Статус</th>
        </tr>
      </thead>
      <tbody>${accountsRows}</tbody>
    </table>
  ` : '<p class="empty-note">Нет счетов или вкладов.</p>'}

  <h2>4. Операции (${transactions.length})</h2>
  ${transactions.length ? `
    <table>
      <thead>
        <tr>
          <th>Дата</th>
          <th>Счёт</th>
          <th>Тип</th>
          <th class="num">Сумма</th>
          <th>Комментарий</th>
        </tr>
      </thead>
      <tbody>${txRows}</tbody>
    </table>
  ` : '<p class="empty-note">Операций нет.</p>'}

  <h2>5. История изменений (${history.length})</h2>
  ${history.length ? `
    <table>
      <thead>
        <tr>
          <th>Дата</th>
          <th>Событие</th>
          <th>Счёт</th>
          <th class="num">Было → Стало</th>
          <th>Комментарий</th>
        </tr>
      </thead>
      <tbody>${historyRows}</tbody>
    </table>
  ` : '<p class="empty-note">История пуста.</p>'}

  ${calendarEvents.length ? `
    <h2>6. Экспортированные события календаря (${calendarEvents.length})</h2>
    <table>
      <thead>
        <tr>
          <th>Дата</th>
          <th>Событие</th>
          <th>Счёт</th>
          <th>Статус</th>
          <th>Время</th>
        </tr>
      </thead>
      <tbody>${calendarRows}</tbody>
    </table>
  ` : ''}

  <h2>Настройки приложения</h2>
  <div class="settings-grid">
    <div class="settings-box"><b>Тема:</b> ${esc(settings?.theme || 'auto')} · <b>Валюта:</b> ${esc(currency)}</div>
    <div class="settings-box"><b>Автоблокировка:</b> ${Number(settings?.security?.autoLock ?? 5)} мин.</div>
    <div class="settings-box"><b>Календарь:</b> за ${esc(alarmDays)} дн. в ${esc(settings?.calendar?.alarmTime || '09:00')}</div>
  </div>

  <footer class="report-footer">
    <span>Сформировано в приложении «Капитал»</span>
    <span>Дата формирования: ${esc(formatDateTimeRu(generatedAt))}</span>
  </footer>
</body>
</html>`;
}

/**
 * Открывает компактный отчёт в новом окне/вкладке и запускает диалог печати / сохранения в PDF.
 */
export function exportPDFReport(data) {
  const generatedAt = new Date().toISOString();
  const html = buildReportHTML(data, { generatedAt });

  const win = window.open('', '_blank');
  if (!win) {
    // Запасной вариант через скрытый iframe (если браузер заблокировал popup)
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => iframe.remove(), 1500);
    }, 250);
    return;
  }

  win.document.open();
  win.document.write(html);
  win.document.close();

  win.onload = () => {
    setTimeout(() => {
      win.focus();
      win.print();
    }, 250);
  };
}