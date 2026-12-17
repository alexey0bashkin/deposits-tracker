// js/core/report.js
import {
  calculateAccount,
  calculatePersonBankLimit,
  formatMoney,
  formatDate,
  ASV_INSURANCE_LIMIT
} from './calculations.js';
import { TYPE_NAMES, today } from './utils.js';

const TX_TYPE_LABELS = {
  deposit: 'Пополнение',
  withdraw: 'Снятие',
  adjustment: 'Корректировка',
  rate: 'Смена ставки'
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

function calcDurationDays(startDate, endDate) {
  if (!startDate || !endDate) return '—';
  const s = Date.parse(startDate);
  const e = Date.parse(endDate);
  if (Number.isNaN(s) || Number.isNaN(e)) return '—';
  const days = Math.max(0, Math.round((e - s) / 86400000));
  return `${days} дн.`;
}

function endDateSortValue(acc) {
  return acc?.endDate ? String(acc.endDate) : '9999-12-31';
}

function isMobileDevice() {
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }
  if (navigator.maxTouchPoints > 1 && window.innerWidth <= 900) {
    return true;
  }
  return false;
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1500);
}

/**
 * Подготавливает структурированные данные отчёта для сборки PDF.
 */
export function buildReportData(data, generatedAt = new Date().toISOString()) {
  const banks = Array.isArray(data?.banks) ? data.banks : [];
  const owners = Array.isArray(data?.owners) ? data.owners : [];
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const transactions = Array.isArray(data?.transactions) ? data.transactions : [];
  const settings = data?.settings || {};

  const activeAccounts = accounts.filter(a => a.status === 'active');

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

  const ownerName = id =>
    owners.find(o => o.id === id)?.name || owners[0]?.name || 'Без владельца';
  const bankName = id =>
    banks.find(b => b.id === id)?.name || 'Без банка';
  const accountName = id =>
    accounts.find(a => a.id === id)?.name || 'Счёт удалён';

  const ownersSummary = owners.map(o => {
    const oAccs = activeAccounts.filter(a => (a.ownerId || owners[0]?.id) === o.id);
    const sumMap = {};
    const profMap = {};
    for (const a of oAccs) {
      const c = calculateAccount(a, transactions);
      const curr = a.currency || 'RUB';
      sumMap[curr] = (sumMap[curr] || 0) + c.principalBalance;
      profMap[curr] = (profMap[curr] || 0) + c.netProfit;
    }
    return {
      name: o.name,
      activeCount: oAccs.length,
      principalText: formatTotalsMap(sumMap),
      profitText: formatTotalsMap(profMap),
      comment: o.comment || '—'
    };
  });

  const banksSummary = banks
    .map(b => {
      const bAccs = activeAccounts.filter(a => a.bankId === b.id);
      const rubAccs = bAccs.filter(a => (a.currency || 'RUB') === 'RUB');
      const rubTotal = rubAccs.reduce(
        (s, a) => s + calculateAccount(a, transactions).principalBalance,
        0
      );
      const ownerIds = [...new Set(rubAccs.map(a => a.ownerId || owners[0]?.id || 'default_owner'))];
      const exceededOwners = ownerIds.filter(
        oId => calculatePersonBankLimit(accounts, transactions, oId, b.id).exceeded > 0
      ).length;
      const capacity = (ownerIds.length || 1) * ASV_INSURANCE_LIMIT;
      const free = capacity - rubTotal;
      const statusText =
        rubTotal === 0
          ? '—'
          : exceededOwners > 0
            ? `Превышен у ${exceededOwners} чел.`
            : `В лимите (свободно ${formatMoney(free, 'RUB')})`;

      return {
        name: b.name,
        activeCount: bAccs.length,
        rubTotal,
        rubTotalText: formatMoney(rubTotal, 'RUB'),
        statusText,
        comment: b.comment || b.url || '—'
      };
    })
    .sort((a, b) => b.rubTotal - a.rubTotal || a.name.localeCompare(b.name, 'ru'));

  const sortedAccounts = [...accounts].sort((a, b) => {
    if (a.status !== b.status) {
      const order = { active: 0, archived: 1, closed: 2 };
      return (order[a.status] ?? 9) - (order[b.status] ?? 9);
    }
    const byEnd = endDateSortValue(a).localeCompare(endDateSortValue(b));
    if (byEnd !== 0) return byEnd;
    return (
      calculateAccount(b, transactions).principalBalance -
      calculateAccount(a, transactions).principalBalance
    );
  });

  const accountsRows = sortedAccounts.map(a => {
    const c = calculateAccount(a, transactions);
    const curr = a.currency || 'RUB';
    return {
      name: a.name,
      comment: a.comment || '',
      owner: ownerName(a.ownerId),
      bank: bankName(a.bankId),
      type: TYPE_NAMES[a.type] || a.type || '—',
      payment: `${INTEREST_PAYMENT_LABELS[a.interestPayment] || a.interestPayment || '—'}${a.capitalization ? ', капит.' : ''}`,
      principalText: formatMoney(c.principalBalance, curr),
      rateText: `${Number(a.rate || 0).toFixed(2)}%`,
      accruedText: `+${formatMoney(c.interestAccrued, curr)}`,
      profitText: `+${formatMoney(c.netProfit, curr)}`,
      startDateText: a.startDate ? formatDate(a.startDate) : '—',
      endDateText: a.endDate ? formatDate(a.endDate) : 'Бессрочно',
      durationText: calcDurationDays(a.startDate, a.endDate),
      statusText: STATUS_LABELS[a.status] || a.status
    };
  });

  const operationsRows = [...transactions]
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .map(t => {
      const acc = accounts.find(a => a.id === t.accountId);
      const curr = acc?.currency || 'RUB';
      const amountText =
        t.type === 'adjustment' && t.amountAfter !== undefined
          ? `${formatMoney(t.amountBefore || 0, curr)} → ${formatMoney(t.amountAfter, curr)}`
          : formatMoney(t.amount || 0, curr);
      return {
        dateText: formatDate(t.date),
        account: accountName(t.accountId),
        typeText: TX_TYPE_LABELS[t.type] || t.type,
        amountText,
        comment: t.comment || '—'
      };
    });

  return {
    generatedAt,
    generatedAtText: formatDateTimeRu(generatedAt),
    updatedAtText: formatDateTimeRu(settings?.updatedAt),
    profileName: String(settings?.profile?.name || '').trim() || 'Не указано',
    currency: settings?.currency || 'RUB',
    counts: {
      owners: owners.length,
      banks: banks.length,
      accounts: accounts.length,
      activeAccounts: activeAccounts.length,
      transactions: transactions.length
    },
    totalsText: formatTotalsMap(totalsByCurrency),
    accruedText: `+${formatTotalsMap(accruedByCurrency)}`,
    profitText: `+${formatTotalsMap(profitByCurrency)}`,
    ownersSummary,
    banksSummary,
    accountsRows,
    operationsRows
  };
}

/**
 * Генерирует PDF Blob.
 * Подключите сюда ваш сборщик PDF с кириллическим TTF-шрифтом (например, через pdf-lib + fontkit).
 */
export async function generatePDFBlob(data, generatedAt = new Date().toISOString()) {
  const report = buildReportData(data, generatedAt);
  throw new Error(
    `Подключите генератор PDF (например, pdf-lib с кириллическим TTF-шрифтом) для отчёта "${report.profileName}"`
  );
}

function buildShareSummaryText(data, generatedAt) {
  const report = buildReportData(data, generatedAt);
  return [
    `Отчёт «Капитал» (${report.generatedAtText})`,
    `Профиль: ${report.profileName}`,
    `Активное тело: ${report.totalsText}`,
    `Прибыль к сроку: ${report.profitText}`,
    `Счетов: ${report.counts.activeAccounts} из ${report.counts.accounts} · Банков: ${report.counts.banks} · Владельцев: ${report.counts.owners}`
  ].join('\n');
}

/**
 * На телефоне: сразу создаёт PDF и открывает системное меню «Поделиться» с PDF-файлом.
 * На ПК: сразу скачивает готовый PDF-файл.
 */
export async function exportPDFReport(data) {
  const generatedAt = new Date().toISOString();
  const fileName = `capital-report-${today()}.pdf`;
  const pdfBlob = await generatePDFBlob(data, generatedAt);
  const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

  if (isMobileDevice() && typeof navigator.share === 'function') {
    const shareText = buildShareSummaryText(data, generatedAt);
    const title = `Отчёт Капитал — ${today()}`;

    try {
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          title,
          text: shareText,
          files: [pdfFile]
        });
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }

    try {
      await navigator.share({
        title,
        text: shareText
      });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  downloadBlob(pdfBlob, fileName);
}
