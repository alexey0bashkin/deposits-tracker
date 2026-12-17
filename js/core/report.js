// js/core/report.js
import { PDFDocument, rgb } from 'https://esm.sh/pdf-lib@1.17.1';
import fontkit from 'https://esm.sh/@pdf-lib/fontkit@1.1.1';
import {
  calculateAccount,
  calculatePersonBankLimit,
  formatMoney,
  formatDate,
  ASV_INSURANCE_LIMIT
} from './calculations.js';
import { TYPE_NAMES, today, toast } from './utils.js';

const FONT_URL = './assets/fonts/Roboto-Regular.ttf';
let cachedFontBytes = null;
let fontLoadingPromise = null;

/**
 * Предзагружает кириллический TTF-шрифт в память, чтобы PDF собирался моментально.
 * Можно вызвать при старте приложения: prefetchReportFont().
 */
export function prefetchReportFont() {
  if (cachedFontBytes) return Promise.resolve(cachedFontBytes);
  if (fontLoadingPromise) return fontLoadingPromise;

  fontLoadingPromise = fetch(FONT_URL, { cache: 'force-cache' })
    .then(res => {
      if (!res.ok) throw new Error(`Шрифт не найден (${res.status})`);
      return res.arrayBuffer();
    })
    .then(buf => {
      cachedFontBytes = new Uint8Array(buf);
      return cachedFontBytes;
    })
    .catch(err => {
      fontLoadingPromise = null;
      throw err;
    });

  return fontLoadingPromise;
}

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
 * Быстро собирает векторный PDF с кириллицей и возвращает Blob.
 */
export async function generatePDFBlob(data, generatedAt = new Date().toISOString()) {
  const fontBytes = await prefetchReportFont();

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const font = await pdfDoc.embedFont(fontBytes, { subset: true });

  const banks = Array.isArray(data?.banks) ? data.banks : [];
  const owners = Array.isArray(data?.owners) ? data.owners : [];
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const transactions = Array.isArray(data?.transactions) ? data.transactions : [];
  const settings = data?.settings || {};
  const profileName = String(settings?.profile?.name || '').trim() || 'Не указано';
  const currency = settings?.currency || 'RUB';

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

  const ownerName = id => owners.find(o => o.id === id)?.name || owners[0]?.name || 'Без владельца';
  const bankName = id => banks.find(b => b.id === id)?.name || 'Без банка';
  const accountName = id => accounts.find(a => a.id === id)?.name || 'Счёт удалён';

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 28;
  const marginTop = 32;
  const marginBottom = 28;
  const contentWidth = pageWidth - marginX * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - marginTop;

  const ensureSpace = needed => {
    if (y - needed < marginBottom) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - marginTop;
    }
  };

  const drawText = (text, x, topY, size = 9, color = rgb(0.06, 0.09, 0.16)) => {
    const clean = String(text ?? '');
    page.drawText(clean, {
      x,
      y: topY - size,
      size,
      font,
      color
    });
  };

  const drawSectionTitle = title => {
    ensureSpace(24);
    y -= 10;
    drawText(title, marginX, y, 11, rgb(0.12, 0.16, 0.23));
    y -= 14;
    page.drawLine({
      start: { x: marginX, y: y + 2 },
      end: { x: pageWidth - marginX, y: y + 2 },
      thickness: 0.7,
      color: rgb(0.88, 0.91, 0.94)
    });
    y -= 6;
  };

  const drawTable = (headers, rows, colWidths) => {
    const rowHeight = 15;
    const headerHeight = 17;

    const drawHeader = () => {
      ensureSpace(headerHeight + rowHeight);
      page.drawRectangle({
        x: marginX,
        y: y - headerHeight + 2,
        width: contentWidth,
        height: headerHeight,
        color: rgb(0.12, 0.16, 0.23)
      });
      let cx = marginX + 4;
      headers.forEach((h, idx) => {
        drawText(h, cx, y - 3, 8, rgb(1, 1, 1));
        cx += colWidths[idx];
      });
      y -= headerHeight;
    };

    drawHeader();

    rows.forEach((cells, rIdx) => {
      if (y - rowHeight < marginBottom) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - marginTop;
        drawHeader();
      }

      if (rIdx % 2 === 1) {
        page.drawRectangle({
          x: marginX,
          y: y - rowHeight + 2,
          width: contentWidth,
          height: rowHeight,
          color: rgb(0.97, 0.98, 0.99)
        });
      }

      page.drawRectangle({
        x: marginX,
        y: y - rowHeight + 2,
        width: contentWidth,
        height: rowHeight,
        borderColor: rgb(0.8, 0.84, 0.88),
        borderWidth: 0.5
      });

      let cx = marginX + 4;
      cells.forEach((val, idx) => {
        const maxWidth = colWidths[idx] - 8;
        let str = String(val ?? '—');
        while (str.length > 1 && font.widthOfTextAtSize(str, 7.8) > maxWidth) {
          str = str.slice(0, -2) + '…';
        }
        drawText(str, cx, y - 3, 7.8);
        cx += colWidths[idx];
      });

      y -= rowHeight;
    });

    y -= 6;
  };

  // Шапка отчёта
  drawText('Капитал — отчёт по вкладам и счетам', marginX, y, 15, rgb(0.06, 0.09, 0.16));
  drawText(`Дата: ${formatDateTimeRu(generatedAt)}`, pageWidth - marginX - 135, y, 8.5, rgb(0.3, 0.36, 0.45));
  y -= 17;
  drawText(
    `Профиль: ${profileName} · Валюта: ${currency} · Владельцев: ${owners.length} · Банков: ${banks.length} · Счетов: ${accounts.length} · Операций: ${transactions.length}`,
    marginX,
    y,
    8.5,
    rgb(0.3, 0.36, 0.45)
  );
  y -= 10;
  page.drawLine({
    start: { x: marginX, y },
    end: { x: pageWidth - marginX, y },
    thickness: 1.5,
    color: rgb(0.11, 0.31, 0.85)
  });
  y -= 14;

  // Итоги
  drawText(
    `Активное тело: ${formatTotalsMap(totalsByCurrency)}   |   Начислено сегодня: +${formatTotalsMap(accruedByCurrency)}   |   Прибыль к сроку: +${formatTotalsMap(profitByCurrency)}`,
    marginX,
    y,
    9,
    rgb(0.08, 0.5, 0.24)
  );
  y -= 14;

  // 1. Владельцы
  drawSectionTitle(`1. Сводка по владельцам (${owners.length})`);
  drawTable(
    ['Владелец', 'Счетов', 'Тело вкладов', 'Прибыль к сроку', 'Комментарий'],
    owners.map(o => {
      const oAccs = activeAccounts.filter(a => (a.ownerId || owners[0]?.id) === o.id);
      const sumMap = {};
      const profMap = {};
      for (const a of oAccs) {
        const c = calculateAccount(a, transactions);
        const curr = a.currency || 'RUB';
        sumMap[curr] = (sumMap[curr] || 0) + c.principalBalance;
        profMap[curr] = (profMap[curr] || 0) + c.netProfit;
      }
      return [
        o.name,
        String(oAccs.length),
        formatTotalsMap(sumMap),
        formatTotalsMap(profMap),
        o.comment || '—'
      ];
    }),
    [115, 50, 125, 125, contentWidth - 415]
  );

  // 2. Банки (от больших сумм к меньшим)
  drawSectionTitle(`2. Банки и лимит АСВ (${banks.length})`);
  const sortedBanks = banks
    .map(b => {
      const bAccs = activeAccounts.filter(a => a.bankId === b.id);
      const rubAccs = bAccs.filter(a => (a.currency || 'RUB') === 'RUB');
      const rubTotal = rubAccs.reduce((s, a) => s + calculateAccount(a, transactions).principalBalance, 0);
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
      return { b, count: bAccs.length, rubTotal, statusText };
    })
    .sort((a, b) => b.rubTotal - a.rubTotal || a.b.name.localeCompare(b.b.name, 'ru'));

  drawTable(
    ['Банк', 'Счетов', 'Сумма в ₽', 'Статус АСВ', 'Комментарий / ссылка'],
    sortedBanks.map(({ b, count, rubTotal, statusText }) => [
      b.name,
      String(count),
      formatMoney(rubTotal, 'RUB'),
      statusText,
      b.comment || b.url || '—'
    ]),
    [105, 45, 95, 155, contentWidth - 400]
  );

  // 3. Счета и вклады (по ближайшей дате окончания)
  drawSectionTitle(`3. Счета и вклады (${accounts.length}, активных: ${activeAccounts.length})`);
  const sortedAccounts = [...accounts].sort((a, b) => {
    if (a.status !== b.status) {
      const order = { active: 0, archived: 1, closed: 2 };
      return (order[a.status] ?? 9) - (order[b.status] ?? 9);
    }
    const byEnd = endDateSortValue(a).localeCompare(endDateSortValue(b));
    if (byEnd !== 0) return byEnd;
    return calculateAccount(b, transactions).principalBalance - calculateAccount(a, transactions).principalBalance;
  });

  drawTable(
    ['Название', 'Владелец', 'Банк', 'Тело', 'Ставка', 'Начало', 'Окончание', 'Длит.', 'Статус'],
    sortedAccounts.map(a => {
      const c = calculateAccount(a, transactions);
      const curr = a.currency || 'RUB';
      return [
        a.name,
        ownerName(a.ownerId),
        bankName(a.bankId),
        formatMoney(c.principalBalance, curr),
        `${Number(a.rate || 0).toFixed(2)}%`,
        a.startDate ? formatDate(a.startDate) : '—',
        a.endDate ? formatDate(a.endDate) : 'Бессрочно',
        calcDurationDays(a.startDate, a.endDate),
        STATUS_LABELS[a.status] || a.status
      ];
    }),
    [105, 62, 68, 76, 42, 56, 58, 42, contentWidth - 516]
  );

  // 4. Операции
  drawSectionTitle(`4. Операции (${transactions.length})`);
  const sortedTx = [...transactions].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  drawTable(
    ['Дата', 'Счёт', 'Тип', 'Сумма', 'Комментарий'],
    sortedTx.map(t => {
      const acc = accounts.find(a => a.id === t.accountId);
      const curr = acc?.currency || 'RUB';
      const amountText =
        t.type === 'adjustment' && t.amountAfter !== undefined
          ? `${formatMoney(t.amountBefore || 0, curr)} → ${formatMoney(t.amountAfter, curr)}`
          : formatMoney(t.amount || 0, curr);
      return [
        formatDate(t.date),
        accountName(t.accountId),
        TX_TYPE_LABELS[t.type] || t.type,
        amountText,
        t.comment || '—'
      ];
    }),
    [62, 125, 78, 95, contentWidth - 360]
  );

  const bytes = await pdfDoc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * На телефоне: моментально собирает PDF и открывает системное меню «Поделиться» с PDF-файлом.
 * На ПК: моментально скачивает готовый PDF-файл.
 */
export async function exportPDFReport(data) {
  const generatedAt = new Date().toISOString();
  const fileName = `capital-report-${today()}.pdf`;

  try {
    const pdfBlob = await generatePDFBlob(data, generatedAt);
    const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

    if (isMobileDevice() && typeof navigator.share === 'function') {
      try {
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdfFile] })) {
          await navigator.share({
            title: `Отчёт Капитал — ${today()}`,
            files: [pdfFile]
          });
          return;
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }

    downloadBlob(pdfBlob, fileName);
  } catch (err) {
    console.error('PDF export error:', err);
    toast(err?.message || 'Не удалось сформировать PDF-отчёт');
  }
}
