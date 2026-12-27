// js/core/report.js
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

const PDF_LIB_URLS = [
  './assets/vendor/pdf-lib.esm.min.js',
  'https://esm.sh/pdf-lib@1.17.1',
  'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm',
  'https://unpkg.com/pdf-lib@1.17.1?module'
];

const FONTKIT_URLS = [
  './assets/vendor/fontkit.esm.min.js',
  'https://esm.sh/@pdf-lib/fontkit@1.1.1',
  'https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/+esm',
  'https://unpkg.com/@pdf-lib/fontkit@1.1.1?module'
];

let pdfLibsPromise = null;

async function importFirstAvailable(urls, timeoutMs = 4500, label = 'модуль') {
  for (const url of urls) {
    let timerId = null;
    try {
      const mod = await Promise.race([
        import(/* @vite-ignore */ url),
        new Promise((_, reject) => {
          timerId = setTimeout(() => reject(new Error(`Timeout (${timeoutMs}ms)`)), timeoutMs);
        })
      ]);
      clearTimeout(timerId);
      if (mod) return mod;
    } catch (err) {
      clearTimeout(timerId);
      console.warn(`[report.js] Не удалось загрузить ${label} с ${url}:`, err?.message || err);
    }
  }
  throw new Error(`Не удалось загрузить ${label} ни с одного источника`);
}

async function getPdfLibs() {
  if (!pdfLibsPromise) {
    pdfLibsPromise = Promise.all([
      importFirstAvailable(PDF_LIB_URLS, 4500, 'pdf-lib'),
      importFirstAvailable(FONTKIT_URLS, 4500, 'fontkit')
    ])
      .then(([pdfLibMod, fontkitMod]) => {
        if (!pdfLibMod?.PDFDocument || !pdfLibMod?.rgb) {
          throw new Error('Некорректный модуль pdf-lib');
        }
        return {
          PDFDocument: pdfLibMod.PDFDocument,
          rgb: pdfLibMod.rgb,
          fontkit: fontkitMod?.default || fontkitMod
        };
      })
      .catch(err => {
        pdfLibsPromise = null;
        throw err;
      });
  }
  return pdfLibsPromise;
}

/**
 * Предзагружает кириллический TTF-шрифт в память, чтобы PDF собирался моментально.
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

const INTEREST_PAYMENT_LABELS = {
  end: 'В конце срока',
  monthly: 'Ежемесячно',
  quarterly: 'Ежеквартально',
  daily: 'Ежедневно'
};

/**
 * Убирает символы, которых может не быть в Roboto-Regular.ttf (например ₽ и спецпробелы).
 */
function sanitizePdfText(text) {
  return String(text ?? '')
    .replace(/₽/g, 'руб.')
    .replace(/[\u00A0\u202F\u2007]/g, ' ')
    .replace(/→/g, '->')
    .replace(/—/g, '-');
}

function formatDateTimeRu(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return sanitizePdfText(iso);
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
  if (!entries.length) return '0 руб.';
  return entries.map(([curr, val]) => sanitizePdfText(formatMoney(val, curr))).join(' · ');
}

function calcDurationDays(startDate, endDate) {
  if (!startDate || !endDate) return '-';
  const s = Date.parse(startDate);
  const e = Date.parse(endDate);
  if (Number.isNaN(s) || Number.isNaN(e)) return '-';
  const days = Math.max(0, Math.round((e - s) / 86400000));
  return `${days} дн.`;
}

function endDateSortValue(acc) {
  return acc?.endDate ? String(acc.endDate) : '9999-12-31';
}

function getAccountMetrics(account, transactions) {
  const c = calculateAccount(account, transactions) || {};
  const principal = Number(c.principalBalance ?? account?.principal ?? 0) || 0;
  const netProfit = Number(c.netProfit ?? c.projectedProfit ?? c.interest ?? 0) || 0;
  const accruedToday = Number(c.interestAccrued ?? c.accruedInterest ?? c.interest ?? 0) || 0;

  const receivedInterest = Number(
    c.paidInterest ??
    c.interestPaid ??
    c.receivedInterest ??
    accruedToday
  ) || 0;

  const closingAmount = Number(
    c.finalBalance ??
    c.maturityBalance ??
    c.closingAmount ??
    (principal + netProfit)
  ) || 0;

  let dailyInterest = Number(c.dailyInterest ?? c.dailyAccrual ?? NaN);
  if (!Number.isFinite(dailyInterest)) {
    const rate = Number(account?.rate || 0);
    dailyInterest = (principal * (rate / 100)) / 365;
  }

  return {
    principal,
    accruedToday,
    receivedInterest,
    netProfit,
    closingAmount,
    dailyInterest
  };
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
 * Автоподбор ширин колонок ровно под доступную ширину листа contentWidth.
 */
function normalizeColumnWidths(columnConfig, contentWidth) {
  const totalWeight = columnConfig.reduce((sum, col) => sum + Math.max(1, Number(col.width) || 1), 0);
  let used = 0;
  return columnConfig.map((col, idx) => {
    if (idx === columnConfig.length - 1) {
      return { ...col, width: Math.max(20, contentWidth - used) };
    }
    const w = (Math.max(1, Number(col.width) || 1) / totalWeight) * contentWidth;
    used += w;
    return { ...col, width: w };
  });
}

/**
 * Красиво собирает векторный PDF с автоподбором ширин таблиц под лист и поддержкой кириллицы.
 */
export async function generatePDFBlob(data, generatedAt = new Date().toISOString()) {
  const [fontBytes, { PDFDocument, rgb, fontkit }] = await Promise.all([
    prefetchReportFont(),
    getPdfLibs()
  ]);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const font = await pdfDoc.embedFont(fontBytes, { subset: true });

  const banks = Array.isArray(data?.banks) ? data.banks : [];
  const owners = Array.isArray(data?.owners) ? data.owners : [];
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const transactions = Array.isArray(data?.transactions) ? data.transactions : [];
  const settings = data?.settings || {};
  const profileName = sanitizePdfText(String(settings?.profile?.name || '').trim() || 'Не указано');
  const currency = sanitizePdfText(settings?.currency || 'RUB');

  const activeAccounts = accounts.filter(a => a.status === 'active');

  const principalByCurrency = {};
  const interestTodayByCurrency = {};
  const dailyByCurrency = {};
  const todayByCurrency = {};
  const closingByCurrency = {};
  const profitByCurrency = {};
  const metricsByAccountId = new Map();

  for (const a of accounts) {
    const m = getAccountMetrics(a, transactions);
    metricsByAccountId.set(a.id, m);
  }

  for (const a of activeAccounts) {
    const m = metricsByAccountId.get(a.id);
    const curr = a.currency || 'RUB';
    principalByCurrency[curr] = (principalByCurrency[curr] || 0) + m.principal;
    interestTodayByCurrency[curr] = (interestTodayByCurrency[curr] || 0) + m.accruedToday;
    dailyByCurrency[curr] = (dailyByCurrency[curr] || 0) + m.dailyInterest;
    todayByCurrency[curr] = (todayByCurrency[curr] || 0) + (m.principal + m.accruedToday);
    closingByCurrency[curr] = (closingByCurrency[curr] || 0) + m.closingAmount;
    profitByCurrency[curr] = (profitByCurrency[curr] || 0) + m.netProfit;
  }

  const ownerName = id => owners.find(o => o.id === id)?.name || owners[0]?.name || 'Без владельца';
  const bankName = id => banks.find(b => b.id === id)?.name || 'Без банка';
  const accountName = id => accounts.find(a => a.id === id)?.name || 'Счёт удалён';

  const C_TEXT = rgb(0.06, 0.09, 0.16);
  const C_MUTED = rgb(0.39, 0.45, 0.55);
  const C_HEADER_BG = rgb(0.12, 0.16, 0.24);
  const C_ZEBRA = rgb(0.97, 0.98, 0.99);
  const C_BORDER = rgb(0.75, 0.8, 0.86);
  const C_ACCENT = rgb(0.11, 0.31, 0.85);
  const C_CARD_BG = rgb(0.97, 0.98, 1);
  const C_POSITIVE = rgb(0.08, 0.5, 0.24);
  const C_NEGATIVE = rgb(0.73, 0.11, 0.11);
  const C_WHITE = rgb(1, 1, 1);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 22;
  const marginTop = 26;
  const marginBottom = 28;
  const contentWidth = pageWidth - marginX * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - marginTop;

  const drawFooter = targetPage => {
    const footerY = 14;
    targetPage.drawLine({
      start: { x: marginX, y: footerY + 10 },
      end: { x: pageWidth - marginX, y: footerY + 10 },
      thickness: 0.6,
      color: C_BORDER
    });
    targetPage.drawText(sanitizePdfText('Сформировано в приложении «Капитал»'), {
      x: marginX,
      y: footerY,
      size: 7.5,
      font,
      color: C_MUTED
    });
    const rightText = sanitizePdfText(`Сформировано: ${formatDateTimeRu(generatedAt)}`);
    const rw = font.widthOfTextAtSize(rightText, 7.5);
    targetPage.drawText(rightText, {
      x: pageWidth - marginX - rw,
      y: footerY,
      size: 7.5,
      font,
      color: C_MUTED
    });
  };

  const addPage = () => {
    drawFooter(page);
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    y = pageHeight - marginTop;
  };

  const ensureSpace = needed => {
    if (y - needed < marginBottom) {
      addPage();
    }
  };

  const drawText = (text, x, topY, { size = 8.5, color = C_TEXT, align = 'left', maxWidth = null } = {}) => {
    let str = sanitizePdfText(text);
    if (maxWidth && maxWidth > 0) {
      while (str.length > 1 && font.widthOfTextAtSize(str, size) > maxWidth) {
        str = str.slice(0, -2) + '...';
      }
    }
    const w = font.widthOfTextAtSize(str, size);
    let drawX = x;
    if (align === 'right') drawX = x - w;
    else if (align === 'center') drawX = x - w / 2;

    page.drawText(str, {
      x: drawX,
      y: topY - size,
      size,
      font,
      color
    });
  };

  const wrapText = (text, maxWidth, fontSize) => {
    const raw = sanitizePdfText(text ?? '-');
    const paragraphs = raw.split('\n');
    const lines = [];

    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push('');
        continue;
      }
      let current = words[0];
      for (let i = 1; i < words.length; i++) {
        const candidate = `${current} ${words[i]}`;
        if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
          current = candidate;
        } else {
          lines.push(current);
          if (font.widthOfTextAtSize(words[i], fontSize) > maxWidth) {
            let chunk = '';
            for (const ch of words[i]) {
              if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
                chunk += ch;
              } else {
                if (chunk) lines.push(chunk);
                chunk = ch;
              }
            }
            current = chunk || '-';
          } else {
            current = words[i];
          }
        }
      }
      lines.push(current);
    }

    return lines.length ? lines : ['-'];
  };

  const drawSectionTitle = title => {
    ensureSpace(34);
    y -= 8;
    drawText(title, marginX, y, { size: 10.5, color: C_TEXT });
    y -= 14;
    page.drawLine({
      start: { x: marginX, y: y + 2 },
      end: { x: pageWidth - marginX, y: y + 2 },
      thickness: 0.8,
      color: C_BORDER
    });
    y -= 6;
  };

  const drawTable = (rawColumnConfig, rows) => {
    if (!rows.length) {
      ensureSpace(20);
      drawText('Нет данных для отображения.', marginX, y, { size: 8.2, color: C_MUTED });
      y -= 16;
      return;
    }

    const columnConfig = normalizeColumnWidths(rawColumnConfig, contentWidth);

    const headerHeight = 22;
    const padX = 4;
    const padY = 4;
    const lineGap = 1.5;

    const drawHeader = () => {
      ensureSpace(headerHeight + 22);
      page.drawRectangle({
        x: marginX,
        y: y - headerHeight,
        width: contentWidth,
        height: headerHeight,
        color: C_HEADER_BG
      });

      let cx = marginX;
      columnConfig.forEach((col, cIdx) => {
        if (cIdx > 0) {
          page.drawLine({
            start: { x: cx, y },
            end: { x: cx, y: y - headerHeight },
            thickness: 0.4,
            color: rgb(0.25, 0.31, 0.42)
          });
        }
        const align = col.align || 'left';
        const textX =
          align === 'right'
            ? cx + col.width - padX
            : align === 'center'
              ? cx + col.width / 2
              : cx + padX;

        const hLines = wrapText(col.title, Math.max(12, col.width - padX * 2), 7.1);
        const startY = y - (headerHeight - hLines.length * 8.2) / 2;
        hLines.slice(0, 2).forEach((ln, li) => {
          drawText(ln, textX, startY - li * 8.2, {
            size: 7.1,
            color: C_WHITE,
            align
          });
        });

        cx += col.width;
      });
      y -= headerHeight;
    };

    drawHeader();

    rows.forEach((rawRow, rIdx) => {
      const cells = Array.isArray(rawRow) ? rawRow : rawRow.cells;
      const subLines = Array.isArray(rawRow?.subLines) ? rawRow.subLines : [];
      const rowColorOverride = rawRow?.rowColor || null;

      const preparedCols = columnConfig.map((col, cIdx) => {
        const fontSize = col.size || 7.2;
        const innerWidth = Math.max(10, col.width - padX * 2);
        const mainLines = wrapText(cells[cIdx], innerWidth, fontSize);
        const subText = subLines[cIdx] ? String(subLines[cIdx]) : '';
        const subFontSize = 6.3;
        const extraLines = subText ? wrapText(subText, innerWidth, subFontSize) : [];
        return {
          col,
          fontSize,
          subFontSize,
          mainLines,
          extraLines
        };
      });

      let maxLinesHeight = 0;
      for (const item of preparedCols) {
        const hMain = item.mainLines.length * (item.fontSize + lineGap);
        const hSub = item.extraLines.length ? item.extraLines.length * (item.subFontSize + 1.2) + 1.5 : 0;
        if (hMain + hSub > maxLinesHeight) {
          maxLinesHeight = hMain + hSub;
        }
      }

      const rowHeight = Math.max(17, maxLinesHeight + padY * 2);

      if (y - rowHeight < marginBottom) {
        addPage();
        drawHeader();
      }

      if (rIdx % 2 === 1) {
        page.drawRectangle({
          x: marginX,
          y: y - rowHeight,
          width: contentWidth,
          height: rowHeight,
          color: C_ZEBRA
        });
      }

      page.drawRectangle({
        x: marginX,
        y: y - rowHeight,
        width: contentWidth,
        height: rowHeight,
        borderColor: C_BORDER,
        borderWidth: 0.5
      });

      let cx = marginX;
      preparedCols.forEach((item, cIdx) => {
        if (cIdx > 0) {
          page.drawLine({
            start: { x: cx, y },
            end: { x: cx, y: y - rowHeight },
            thickness: 0.4,
            color: C_BORDER
          });
        }

        const align = item.col.align || 'left';
        const textX =
          align === 'right'
            ? cx + item.col.width - padX
            : align === 'center'
              ? cx + item.col.width / 2
              : cx + padX;

        const cellColor =
          typeof item.col.color === 'function'
            ? item.col.color(cells[cIdx], rawRow)
            : item.col.color || rowColorOverride || C_TEXT;

        let curY = y - padY;
        for (const line of item.mainLines) {
          drawText(line, textX, curY, {
            size: item.fontSize,
            color: cellColor,
            align
          });
          curY -= item.fontSize + lineGap;
        }

        if (item.extraLines.length) {
          curY -= 1;
          for (const sLine of item.extraLines) {
            drawText(sLine, textX, curY, {
              size: item.subFontSize,
              color: C_MUTED,
              align
            });
            curY -= item.subFontSize + 1.2;
          }
        }

        cx += item.col.width;
      });

      y -= rowHeight;
    });

    y -= 8;
  };

  drawText('Капитал - отчёт по вкладам и счетам', marginX, y, { size: 14, color: C_TEXT });
  drawText(`Составлен: ${formatDateTimeRu(generatedAt)}`, pageWidth - marginX, y, {
    size: 8,
    color: C_MUTED,
    align: 'right'
  });
  y -= 15;

  drawText(
    `Профиль: ${profileName}  ·  Валюта: ${currency}  ·  Владельцев: ${owners.length}  ·  Банков: ${banks.length}  ·  Счетов: ${accounts.length}  ·  Операций: ${transactions.length}`,
    marginX,
    y,
    { size: 8, color: C_MUTED, maxWidth: contentWidth }
  );
  y -= 11;

  page.drawLine({
    start: { x: marginX, y },
    end: { x: pageWidth - marginX, y },
    thickness: 1.6,
    color: C_ACCENT
  });
  y -= 10;

  const cardGap = 8;
  const cardHeight = 42;
  const cardWidth = (contentWidth - cardGap * 2) / 3;

  const monthlyByCurrency = {};
  for (const [curr, val] of Object.entries(dailyByCurrency)) {
    monthlyByCurrency[curr] = val * 30;
  }

  const drawKpiRow = rowCards => {
    ensureSpace(cardHeight + 8);
    rowCards.forEach((kpi, idx) => {
      const kx = marginX + idx * (cardWidth + cardGap);
      page.drawRectangle({
        x: kx,
        y: y - cardHeight,
        width: cardWidth,
        height: cardHeight,
        color: C_CARD_BG,
        borderColor: C_BORDER,
        borderWidth: 0.7
      });
      drawText(kpi.label, kx + 8, y - 6, { size: 6.7, color: C_MUTED, maxWidth: cardWidth - 16 });
      drawText(kpi.value, kx + 8, y - 19, { size: 9.2, color: kpi.color, maxWidth: cardWidth - 16 });
      if (kpi.subValue) {
        drawText(kpi.subValue, kx + 8, y - 31, { size: 6.7, color: C_MUTED, maxWidth: cardWidth - 16 });
      }
    });
    y -= cardHeight + 8;
  };

  drawKpiRow([
    { label: 'ТЕЛО ВКЛАДА', value: formatTotalsMap(principalByCurrency), color: C_TEXT },
    { label: 'НА СЕГОДНЯ', value: formatTotalsMap(todayByCurrency), color: C_TEXT },
    { label: 'ИТОГО В КОНЦЕ', value: formatTotalsMap(closingByCurrency), color: C_POSITIVE }
  ]);

  drawKpiRow([
    {
      label: 'В ДЕНЬ / МЕСЯЦ',
      value: `+${formatTotalsMap(dailyByCurrency)}`,
      subValue: `~${formatTotalsMap(monthlyByCurrency)} / мес.`,
      color: C_ACCENT
    },
    { label: '% НА СЕГОДНЯ', value: `+${formatTotalsMap(interestTodayByCurrency)}`, color: C_POSITIVE },
    { label: 'ПРИБЫЛЬ К СРОКУ', value: `+${formatTotalsMap(profitByCurrency)}`, color: C_POSITIVE }
  ]);
  y -= 2;

  drawSectionTitle(`1. Сводка по владельцам (${owners.length})`);
  drawTable(
    [
      { title: 'Владелец', width: 18 },
      { title: 'Актив. счетов', width: 9, align: 'right' },
      { title: 'Сумма положил', width: 16, align: 'right' },
      { title: 'В день', width: 12, align: 'right', color: C_ACCENT },
      { title: 'На сегодня', width: 14, align: 'right' },
      { title: 'Итог (после вкладов)', width: 17, align: 'right', color: C_POSITIVE },
      { title: 'Комментарий', width: 14 }
    ],
    owners.map(o => {
      const oAccs = activeAccounts.filter(a => (a.ownerId || owners[0]?.id) === o.id);
      const sumMap = {};
      const dailyMap = {};
      const todayMap = {};
      const closingMap = {};
      for (const a of oAccs) {
        const m = metricsByAccountId.get(a.id);
        const curr = a.currency || 'RUB';
        sumMap[curr] = (sumMap[curr] || 0) + m.principal;
        dailyMap[curr] = (dailyMap[curr] || 0) + m.dailyInterest;
        todayMap[curr] = (todayMap[curr] || 0) + (m.principal + m.accruedToday);
        closingMap[curr] = (closingMap[curr] || 0) + m.closingAmount;
      }
      return [
        o.name,
        String(oAccs.length),
        formatTotalsMap(sumMap),
        `+${formatTotalsMap(dailyMap)}`,
        formatTotalsMap(todayMap),
        formatTotalsMap(closingMap),
        o.comment || '-'
      ];
    })
  );

  drawSectionTitle(`2. Банки и лимит АСВ (${banks.length})`);
  const sortedBanks = banks
    .map(b => {
      const bAccs = activeAccounts.filter(a => a.bankId === b.id);
      const rubAccs = bAccs.filter(a => (a.currency || 'RUB') === 'RUB');
      const rubTotal = rubAccs.reduce((s, a) => s + metricsByAccountId.get(a.id).principal, 0);
      const rubDaily = rubAccs.reduce((s, a) => s + metricsByAccountId.get(a.id).dailyInterest, 0);
      const rubToday = rubAccs.reduce((s, a) => {
        const m = metricsByAccountId.get(a.id);
        return s + m.principal + m.accruedToday;
      }, 0);
      const rubClosing = rubAccs.reduce((s, a) => s + metricsByAccountId.get(a.id).closingAmount, 0);

      const ownerIds = [...new Set(rubAccs.map(a => a.ownerId || owners[0]?.id || 'default_owner'))];
      const exceededOwners = ownerIds.filter(
        oId => calculatePersonBankLimit(accounts, transactions, oId, b.id).exceeded > 0
      ).length;
      const capacity = (ownerIds.length || 1) * ASV_INSURANCE_LIMIT;
      const free = capacity - rubTotal;
      const statusText =
        rubTotal === 0
          ? '-'
          : exceededOwners > 0
            ? `Превышен у ${exceededOwners} чел.`
            : `В лимите (свободно ${sanitizePdfText(formatMoney(free, 'RUB'))})`;
      return { b, count: bAccs.length, rubTotal, rubDaily, rubToday, rubClosing, statusText };
    })
    .sort((a, b) => b.rubTotal - a.rubTotal || a.b.name.localeCompare(b.b.name, 'ru'));

  drawTable(
    [
      { title: 'Банк', width: 16 },
      { title: 'Счетов', width: 7, align: 'right' },
      { title: 'Сумма в руб.', width: 13, align: 'right' },
      { title: 'В день', width: 10, align: 'right', color: C_ACCENT },
      {
        title: 'Конец / на сегодня',
        width: 15,
        align: 'right',
        color: (_val, row) => row?.closingColor || C_POSITIVE
      },
      {
        title: 'Статус АСВ (1,4 млн / чел.)',
        width: 21,
        color: val => (String(val).startsWith('Превышен') ? C_NEGATIVE : C_MUTED)
      },
      { title: 'Комментарий / ссылка', width: 18 }
    ],
    sortedBanks.map(({ b, count, rubTotal, rubDaily, rubToday, rubClosing, statusText }) => ({
      closingColor: C_POSITIVE,
      cells: [
        b.name,
        String(count),
        sanitizePdfText(formatMoney(rubTotal, 'RUB')),
        `+${sanitizePdfText(formatMoney(rubDaily, 'RUB'))}`,
        `конец: ${sanitizePdfText(formatMoney(rubClosing, 'RUB'))}`,
        statusText,
        b.comment || b.url || '-'
      ],
      subLines: [
        '',
        '',
        '',
        '',
        `на сегодня: ${sanitizePdfText(formatMoney(rubToday, 'RUB'))}`,
        '',
        ''
      ]
    }))
  );

  drawSectionTitle(`3. Счета и вклады (${accounts.length}, активных: ${activeAccounts.length})`);
  const sortedAccounts = [...accounts].sort((a, b) => {
    if (a.status !== b.status) {
      const order = { active: 0, archived: 1, closed: 2 };
      return (order[a.status] ?? 9) - (order[b.status] ?? 9);
    }
    const byEnd = endDateSortValue(a).localeCompare(endDateSortValue(b));
    if (byEnd !== 0) return byEnd;
    return metricsByAccountId.get(b.id).principal - metricsByAccountId.get(a.id).principal;
  });

  drawTable(
    [
      { title: 'Название / детали', width: 18 },
      { title: 'Владелец', width: 9 },
      { title: 'Банк', width: 10 },
      { title: 'Сумма положил', width: 12, align: 'right' },
      { title: 'Ставка', width: 7, align: 'right' },
      { title: 'Сумма будет', width: 13, align: 'right', color: C_POSITIVE },
      { title: 'Сумма по %', width: 11, align: 'right', color: C_ACCENT },
      { title: 'Начало / конец', width: 9 },
      { title: 'Длит.', width: 5, align: 'right' },
      { title: 'Статус', width: 6, align: 'center' }
    ],
    sortedAccounts.map(a => {
      const m = metricsByAccountId.get(a.id);
      const curr = a.currency || 'RUB';
      const typeLabel = TYPE_NAMES[a.type] || a.type || '';
      const payLabel = INTEREST_PAYMENT_LABELS[a.interestPayment] || a.interestPayment || '';
      const detailsSub = [typeLabel, payLabel, a.capitalization ? 'капит.' : '', a.comment]
        .filter(Boolean)
        .join(' · ');

      return {
        cells: [
          a.name,
          ownerName(a.ownerId),
          bankName(a.bankId),
          sanitizePdfText(formatMoney(m.principal, curr)),
          `${Number(a.rate || 0).toFixed(2)}%`,
          sanitizePdfText(formatMoney(m.closingAmount, curr)),
          `+${sanitizePdfText(formatMoney(m.netProfit, curr))}`,
          a.startDate ? formatDate(a.startDate) : '-',
          calcDurationDays(a.startDate, a.endDate),
          STATUS_LABELS[a.status] || a.status
        ],
        subLines: [
          detailsSub,
          '',
          '',
          '',
          '',
          `пришло: +${sanitizePdfText(formatMoney(m.receivedInterest, curr))}`,
          `в день: +${sanitizePdfText(formatMoney(m.dailyInterest, curr))}`,
          a.endDate ? `до ${formatDate(a.endDate)}` : 'Бессрочно',
          '',
          ''
        ]
      };
    })
  );

  drawSectionTitle(`4. Операции (${transactions.length})`);
  const sortedTx = [...transactions].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  drawTable(
    [
      { title: 'Дата', width: 12 },
      { title: 'Счёт', width: 25 },
      { title: 'Тип', width: 16 },
      { title: 'Сумма', width: 19, align: 'right' },
      { title: 'Комментарий', width: 28 }
    ],
    sortedTx.map(t => {
      const acc = accounts.find(a => a.id === t.accountId);
      const curr = acc?.currency || 'RUB';
      const amountText =
        t.type === 'adjustment' && t.amountAfter !== undefined
          ? `${sanitizePdfText(formatMoney(t.amountBefore || 0, curr))} -> ${sanitizePdfText(formatMoney(t.amountAfter, curr))}`
          : sanitizePdfText(formatMoney(t.amount || 0, curr));
      return [
        formatDate(t.date),
        accountName(t.accountId),
        TX_TYPE_LABELS[t.type] || t.type,
        amountText,
        t.comment || '-'
      ];
    })
  );

  drawFooter(page);

  const bytes = await pdfDoc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * На телефоне: собирает PDF и открывает системное меню «Поделиться».
 * На ПК: даёт выбрать папку и имя файла через showSaveFilePicker (если передан saveFile или поддерживается браузером),
 * иначе — обычное скачивание.
 */
export async function exportPDFReport(data, { saveFile = null } = {}) {
  const generatedAt = new Date().toISOString();
  const fileName = `capital-report-${today()}.pdf`;

  try {
    const pdfBlob = await generatePDFBlob(data, generatedAt);
    const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

    if (isMobileDevice() && typeof navigator.share === 'function') {
      try {
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdfFile] })) {
          await navigator.share({
            title: `Отчёт Капитал - ${today()}`,
            files: [pdfFile]
          });
          return;
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }

    if (typeof saveFile === 'function') {
      await saveFile(pdfBlob, fileName, {
        description: 'PDF-отчёт',
        accept: { 'application/pdf': ['.pdf'] }
      });
      return;
    }

    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: fileName,
          types: [{ description: 'PDF-отчёт', accept: { 'application/pdf': ['.pdf'] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(pdfBlob);
        await writable.close();
        return;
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
```[cite: 6]

---

### 2. `modals.js`

```javascript
import {
  formatMoney, formatDate, ASV_INSURANCE_LIMIT,
  calculatePersonBankLimit
} from '../core/calculations.js';
import {
  $, $$, uid, today, esc, safeUrl, toast, TYPE_NAMES,
  formatNormalizedDisplay, parseNormalizedNumber, normalizeRateString,
  formatTermText
} from '../core/utils.js';
import { bindPasswordToggles, renderPasswordToggleBtn } from './components.js';
import { accountCardItem } from './views.js';

export function createModalController(ctx) {
  function persistNow() {
    console.log('[persistNow] called. ctx.persist =', typeof ctx.persist, 'ctx.save =', typeof ctx.save);
    try {
      if (typeof ctx.persist === 'function') {
        const p = Promise.resolve(ctx.persist());
        p.then(() => console.log('[persistNow] resolved OK'))
         .catch(e => console.error('[persistNow] rejected:', e));
        return p;
      }
      if (typeof ctx.save === 'function') {
        const p = Promise.resolve(ctx.save());
        p.then(() => console.log('[persistNow] save resolved OK'))
         .catch(e => console.error('[persistNow] save rejected:', e));
        return p;
      }
    } catch (err) {
      console.error('[persistNow] sync throw:', err);
      return Promise.reject(err);
    }
    console.warn('[persistNow] no persist/save in ctx!');
    return Promise.resolve();
  }

  function ensureOwners(data, { strict = false } = {}) {
    data.owners ??= [];
    if (!data.owners.length) {
      const fallbackName = String(data.settings?.profile?.name || '').trim() || 'Я';
      data.owners.push({
        id: 'default_owner',
        name: fallbackName,
        color: data.settings?.profile?.color || '#2563eb',
        comment: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }

    const validIds = new Set(data.owners.map(o => o.id));
    const defaultId = data.owners[0].id;

    for (const acc of (data.accounts || [])) {
      if (!acc.ownerId) {
        acc.ownerId = defaultId;
        continue;
      }
      if (validIds.has(acc.ownerId)) continue;

      console.warn(
        '[ensureOwners] ownerId not found in owners:',
        { accountId: acc.id, ownerId: acc.ownerId, owners: [...validIds] }
      );

      if (strict) {
        acc.ownerId = defaultId;
      } else {
        const restored = {
          id: acc.ownerId,
          name: `Владелец ${String(acc.ownerId).slice(0, 8)}`,
          color: '#94a3b8',
          comment: 'Восстановлен автоматически',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          _restored: true
        };
        data.owners.push(restored);
        validIds.add(restored.id);
        console.warn('[ensureOwners] restored owner:', restored);
      }
    }
    return data.owners;
  }

  function openPersonForm(id, onSaved = null) {
    const { data, closeModal, renderColorPickerHTML, bindColorPicker } = ctx;
    const owners = ensureOwners(data);
    const p = owners.find(x => x.id === id) || {};
    const currentColor = p.color || '#2563eb';

    ctx.openModal(
      id ? 'Редактировать человека' : 'Добавить человека',
      `
        <div class="form-grid">
          <label class="wide">Имя / владелец вклада
            <input name="name" id="person-name-input" required maxlength="60" placeholder="Например, Супруга или Мама" value="${esc(p.name || '')}">
          </label>
          <div class="wide">
            <label style="margin-bottom:6px;display:block">Цвет аватара</label>
            ${renderColorPickerHTML(currentColor, 'person-color-input', 'color')}
          </div>
          <label class="wide">Комментарий (необязательно)
            <textarea name="comment" placeholder="Например, семейный резерв">${esc(p.comment || '')}</textarea>
          </label>
        </div>
      `
    );

    bindColorPicker($('#modal-form'), 'person-color-input');

    $('#modal-form').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const name = String(f.get('name') || '').trim();
      if (!name) return toast('Введите имя человека');

      const now = new Date().toISOString();
      const payload = {
        name,
        color: String(f.get('color') || '#2563eb'),
        comment: String(f.get('comment') || '').trim(),
        updatedAt: now
      };

      let savedPerson;
      if (id) {
        Object.assign(p, payload);
        savedPerson = p;
      } else {
        savedPerson = { id: uid(), ...payload, createdAt: now };
        data.owners.push(savedPerson);
      }

      try {
        await persistNow();
      } catch (err) {
        console.error('[openPersonForm] persist failed:', err);
        toast('Не удалось сохранить человека. Проверьте соединение.');
        return;
      }

      closeModal();
      toast(id ? 'Данные человека обновлены' : 'Человек добавлен');

      if (typeof onSaved === 'function') onSaved(savedPerson);
      else ctx.render?.();
    };
  }

  function openAccountPasswordModal() {
    const { supabase, closeModal } = ctx;
    if (!supabase) return toast('Облачный клиент недоступен');

    ctx.openModal(
      'Сменить пароль аккаунта',
      `
        <p class="muted small" style="margin:0 0 12px">Пароль используется для входа в ваш облачный аккаунт и синхронизации данных.</p>
        <div class="form-grid">
          <label class="wide">Новый пароль (минимум 6 символов)
            <div class="password-field-wrap">
              <input id="acc-new-pass" name="newPass" type="password" autocomplete="new-password" minlength="6" required placeholder="••••••••">
              ${renderPasswordToggleBtn('acc-new-pass')}
            </div>
          </label>
          <label class="wide">Повторите новый пароль
            <div class="password-field-wrap">
              <input id="acc-confirm-pass" name="confirmPass" type="password" autocomplete="new-password" minlength="6" required placeholder="••••••••">
              ${renderPasswordToggleBtn('acc-confirm-pass')}
            </div>
          </label>
        </div>
      `,
      'Обновить пароль'
    );

    bindPasswordToggles($('#modal-form'));

    $('#modal-form').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const p1 = String(f.get('newPass') || '');
      const p2 = String(f.get('confirmPass') || '');
      if (p1.length < 6) return toast('Пароль должен содержать минимум 6 символов');
      if (p1 !== p2) return toast('Пароли не совпадают');

      const submitBtn = $('#modal-form button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const { error } = await supabase.auth.updateUser({ password: p1 });
        if (error) throw error;
        closeModal();
        toast('Пароль аккаунта успешно изменён');
      } catch (err) {
        toast(err.message || 'Не удалось сменить пароль');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    };
  }

  function openBankForm(id) {
    const { data, closeModal, renderColorPickerHTML, bindColorPicker } = ctx;
    const b = data.banks.find(x => x.id === id) || {};
    ctx.openModal(
      id ? 'Редактировать банк' : 'Новый банк',
      `<div class="form-grid">
        <label class="wide">Название банка<input name="name" required maxlength="80" value="${esc(b.name || '')}"></label>
        <div class="wide">
          <label style="margin-bottom:6px;display:block">Цвет</label>
          ${renderColorPickerHTML(b.color || '#2563eb', 'bank-color-input', 'color')}
        </div>
        <label class="wide">Ссылка на банк<input name="url" type="text" inputmode="url" placeholder="https://bank.ru" value="${esc(b.url || '')}"></label>
        <label class="wide">Комментарий<textarea name="comment">${esc(b.comment || '')}</textarea></label>
      </div>`
    );

    bindColorPicker($('#modal-form'), 'bank-color-input');

    $('#modal-form').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const now = new Date().toISOString();
      const rawUrl = String(f.get('url') || '').trim();
      const url = safeUrl(rawUrl);
      if (rawUrl && !url) return toast('Введите корректную ссылку');

      const payload = {
        name: String(f.get('name') || '').trim(),
        color: String(f.get('color') || '#2563eb'),
        url,
        comment: f.get('comment'),
        updatedAt: now
      };
      if (id) Object.assign(b, payload);
      else data.banks.push({ id: uid(), ...payload, createdAt: now });

      try {
        await persistNow();
      } catch (err) {
        console.error('[openBankForm] persist failed:', err);
        toast('Не удалось сохранить банк. Проверьте соединение.');
        return;
      }

      closeModal();
      toast('Банк сохранён');
      ctx.render?.();
    };
  }

  function openAccountForm(id, presetBankId = '', presetOwnerId = '') {
    const { data, log, closeModal, accountCalc, generateAccountMeta, markCalendarOutdated, ownerName } = ctx;
    const owners = ensureOwners(data);
    const a = data.accounts.find(x => x.id === id) || {};
    const edit = !!id;
    const defaultType = a.type || 'deposit';
    const defaultBankId = presetBankId || a.bankId || (data.banks[0]?.id || '');
    const defaultOwnerId = presetOwnerId || a.ownerId || owners[0]?.id || '';
    const defaultRate = Number(a.rate ?? 16);
    const initialMeta = generateAccountMeta(defaultType, defaultBankId, a.endDate || '', defaultRate, defaultOwnerId);
    const initialAmountFormatted = edit ? formatNormalizedDisplay(String(a.initialAmount / 100)) : '';

    const wheelRates = Array.from({ length: 301 }, (_, i) => (i / 10).toFixed(1));

    const body = `<div class="form-grid">
      <label>Владелец вклада
        <select name="ownerId" id="acc-owner-select">
          ${owners.map(o => `<option value="${o.id}" ${defaultOwnerId === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
        </select>
      </label>
      <div style="display:flex;align-items:flex-end">
        <button type="button" class="ghost" id="quick-add-owner-btn" style="width:100%;min-height:46px;border:1px dashed var(--border)">＋ Новый человек</button>
      </div>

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
    </div>`;

    ctx.openModal(edit ? 'Редактировать счёт' : 'Добавить счёт или вклад', body);

    const formEl = $('#modal-form');
    const amountInput = $('#amount-input');
    const rateInput = $('#rate-input');
    const rateWheel = $('#rate-wheel');
    const nameInput = $('#acc-name-input');
    const tagsInput = $('#acc-tags-input');
    const typeSelect = formEl.elements.type;
    const bankSelect = formEl.elements.bankId;
    const ownerSelect = formEl.elements.ownerId;
    const endDateInput = $('#end-date-input');

    $('#quick-add-owner-btn').onclick = () => {
      const selectedBank = bankSelect.value;
      openPersonForm(null, created => {
        closeModal();
        openAccountForm(id, selectedBank, created.id);
      });
    };

    let nameTouched = edit;
    let tagsTouched = edit;

    nameInput.addEventListener('input', () => { nameTouched = true; });
    tagsInput.addEventListener('input', () => { tagsTouched = true; });

    const syncAutoMeta = () => {
      const meta = generateAccountMeta(
        typeSelect.value,
        bankSelect.value,
        endDateInput.value,
        normalizeRateString(rateInput.value),
        ownerSelect.value
      );
      if (!nameTouched) nameInput.value = meta.name;
      if (!tagsTouched) tagsInput.value = meta.tags;
    };

    typeSelect.addEventListener('change', syncAutoMeta);
    bankSelect.addEventListener('change', syncAutoMeta);
    ownerSelect.addEventListener('change', syncAutoMeta);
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

    formEl.onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const start = f.get('startDate');
      const end = f.get('endDate');
      const rate = Number(normalizeRateString(f.get('rate')));
      const amount = parseNormalizedNumber(f.get('initialAmount'));
      const rawUrl = String(f.get('url') || '').trim();
      const url = safeUrl(rawUrl);
      const rawOwnerId = String(f.get('ownerId') || '').trim();
      const ownerId = rawOwnerId || ownerSelect.value || a.ownerId || owners[0]?.id || 'default_owner';

      if (!f.get('currency')) return toast('Выберите валюту');
      if (rawUrl && !url) return toast('Введите корректную ссылку');
      if (!(amount > 0)) return toast('Сумма должна быть больше нуля');
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) return toast('Ставка должна быть от 0 до 100%');
      if (end && end < start) return toast('Дата окончания не может быть раньше даты открытия');

      const validIds = new Set(data.owners.map(o => o.id));
      if (!validIds.has(ownerId)) {
        data.owners.push({
          id: ownerId,
          name: `Владелец ${String(ownerId).slice(0, 8)}`,
          color: '#94a3b8',
          comment: 'Восстановлен при сохранении',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          _restored: true
        });
      }

      const now = new Date().toISOString();
      const before = edit ? accountCalc(a).principalBalance : 0;
      const obj = {
        ...(edit ? a : {}),
        id: a.id || uid(),
        ownerId,
        type: f.get('type'),
        bankId: f.get('bankId'),
        name: String(f.get('name') || '').trim(),
        url,
        initialAmount: Math.round(amount * 100),
        currency: f.get('currency'),
        rate,
        startDate: start,
        endDate: end || null,
        nextInterestDate: f.get('nextInterestDate') || null,
        interestPayment: f.get('interestPayment'),
        capitalization: f.has('capitalization'),
        tags: String(f.get('tags') || '').split(',').map(x => x.trim()).filter(Boolean),
        comment: f.get('comment'),
        status: a.status || 'active',
        rateHistory: a.rateHistory || [{ date: start, rate }],
        createdAt: a.createdAt || now,
        updatedAt: now
      };

      if (edit) {
        const ix = data.accounts.findIndex(x => x.id === id);
        if (ix === -1) {
          toast('Счёт не найден — обновите страницу');
          return;
        }
        data.accounts[ix] = obj;
        log(id, 'edit', before, accountCalc(obj).principalBalance, `Изменены параметры счёта (${ownerName(ownerId)})`);
        markCalendarOutdated(id);
      } else {
        data.accounts.push(obj);
        log(obj.id, 'create', 0, obj.initialAmount, `Создан счёт (${ownerName(ownerId)})`);
      }

      try {
        await persistNow();
      } catch (err) {
        console.error('[openAccountForm] persist failed:', err);
        toast('Не удалось сохранить счёт. Проверьте соединение.');
        return;
      }

      closeModal();
      toast('Счёт сохранён');
      ctx.render?.();
    };
  }

  function openTransactionForm(id, type) {
    const { data, log, closeModal, accountCalc, markCalendarOutdated } = ctx;
    const a = data.accounts.find(x => x.id === id);
    if (!a) return;
    const labels = { deposit: 'Пополнение', withdraw: 'Снятие', adjustment: 'Корректировка остатка', rate: 'Изменить ставку' };
    const isRate = type === 'rate';
    const isAdj = type === 'adjustment';

    ctx.openModal(
      labels[type],
      `<div class="form-grid"><label>Дата<input name="date" type="date" value="${today()}" required></label><label>${isRate ? 'Новая ставка, %' : 'Сумма'}<input id="tx-amount-input" name="amount" type="text" inputmode="decimal" placeholder="${isRate ? '16.5' : '50 000'}" required></label><label class="wide">Комментарий${isAdj ? ' (обязательно)' : ''}<textarea name="comment" ${isAdj ? 'required' : ''}></textarea></label></div>`
    );

    const txAmountInput = $('#tx-amount-input');
    txAmountInput.addEventListener('input', () => {
      txAmountInput.value = isRate
        ? normalizeRateString(txAmountInput.value)
        : formatNormalizedDisplay(txAmountInput.value);
    });

    $('#modal-form').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const date = f.get('date');
      const v = isRate ? Number(normalizeRateString(f.get('amount'))) : parseNormalizedNumber(f.get('amount'));
      const comment = String(f.get('comment') || '').trim();

      if (date < a.startDate) return toast('Дата операции не может быть раньше даты открытия');
      if (!Number.isFinite(v) || v < 0 || (type !== 'rate' && v <= 0)) return toast('Введите корректную сумму или ставку');

      if (type === 'rate') {
        if (v > 100) return toast('Ставка должна быть от 0 до 100%');
        const prevRate = Number(a.rate ?? 0);
        a.rate = v;
        a.rateHistory ??= [];
        a.rateHistory.push({ date, rate: v });
        log(id, 'rate', prevRate, v, comment || 'Изменена ставка');
      } else {
        const before = accountCalc(a).principalBalance;
        const tx = { id: uid(), accountId: id, date, type, amount: Math.round(v * 100), comment, createdAt: new Date().toISOString() };
        if (isAdj) {
          tx.amount = Math.round(v * 100);
          tx.type = 'adjustment';
          tx.amountBefore = before;
          tx.amountAfter = tx.amount;
        }
        data.transactions.push(tx);
        const after = accountCalc(a).principalBalance;
        log(id, type, before, after, comment || labels[type]);
      }
      a.updatedAt = new Date().toISOString();
      markCalendarOutdated(id);

      try {
        await persistNow();
      } catch (err) {
        console.error('[openTransactionForm] persist failed:', err);
        toast('Не удалось сохранить операцию. Проверьте соединение.');
        return;
      }

      closeModal();
      toast('Операция сохранена');
      ctx.render?.();
    };
  }

  function openDetailView(id) {
    const { data, accountCalc, bankName, ownerName, closeModal } = ctx;
    const a = data.accounts.find(x => x.id === id);
    if (!a) return;
    const c = accountCalc(a);
    const tx = data.transactions.filter(t => t.accountId === id).sort((x, y) => y.date.localeCompare(x.date));
    const hist = data.history.filter(h => h.accountId === id);
    const bankObj = data.banks.find(b => b.id === a.bankId);
    const linkUrl = a.url || bankObj?.url || '';
    const linkLabel = a.url ? 'Открыть вклад ↗' : (bankObj?.url ? `Сайт банка (${esc(bankObj.name)}) ↗` : '');

    ctx.openModal(
      esc(a.name),
      `<div class="detail-grid">
        <div class="detail-box"><small>Сумма вклада (тело)</small><strong>${formatMoney(c.principalBalance, a.currency)}</strong></div>
        <div class="detail-box"><small>Начислено на сегодня</small><strong class="positive">+${formatMoney(c.interestAccrued, a.currency)}</strong></div>
        <div class="detail-box"><small>Прибыль к концу срока</small><strong class="positive">+${formatMoney(c.netProfit, a.currency)}</strong></div>
        <div class="detail-box"><small>Итого к окончанию</small><strong>${formatMoney(c.finalBalance, a.currency)}</strong></div>
      </div>
      <p><b>${esc(ownerName(a.ownerId))}</b> · <b>${esc(bankName(a.bankId))}</b> · ${esc(TYPE_NAMES[a.type] || a.type)} · ${Number(a.rate).toFixed(2)}% годовых (эфф. ${c.effectiveRate.toFixed(2)}%)</p>
      <p class="muted small">${esc(formatTermText(a))} · ${a.capitalization ? 'Капитализация' : 'Без капитализации'}</p>
      ${linkUrl ? `<p><a class="link-pill" href="${esc(linkUrl)}" target="_blank" rel="noopener noreferrer">${linkLabel}</a></p>` : ''}
      <div class="account-actions">
        <button type="button" data-tx="${id}" data-txtype="deposit">Пополнить</button>
        <button type="button" data-tx="${id}" data-txtype="withdraw">Снять</button>
        <button type="button" data-tx="${id}" data-txtype="adjustment">Корректировка</button>
        <button type="button" data-tx="${id}" data-txtype="rate">Изменить ставку</button>
        <button type="button" data-calendar-add="${id}" data-caltype="end_date">В календарь · окончание</button>
        ${a.nextInterestDate ? `<button type="button" data-calendar-add="${id}" data-caltype="interest_payment">В календарь · проценты</button>` : ''}
      </div>
      <hr style="border:0;border-top:1px solid var(--border);margin:18px 0">
      <h3>Транзакции</h3>
      ${tx.length ? tx.map(t => `<div class="event"><div class="event-main"><strong>${esc(t.type)} · ${formatDate(t.date)}</strong><small>${esc(t.comment || '')}</small></div><b>${formatMoney(t.amount, a.currency)}</b></div>`).join('') : '<p class="muted">Операций пока нет</p>'}
      <h3>История изменений</h3>
      ${hist.slice(0, 10).map(h => `<div class="event" data-history-item="${esc(h.id)}" style="cursor:pointer"><div class="event-main"><strong>${esc(h.type)} · ${formatDate(h.date)}</strong><small>${esc(h.comment || '')}</small></div></div>`).join('') || '<p class="muted">История пока пуста</p>'}
      <div class="account-actions" style="margin-top:18px">
        <button type="button" data-edit-account="${id}">Редактировать</button>
        <button type="button" data-action="${a.status === 'archived' ? 'restore' : 'archive'}" data-id="${id}">${a.status === 'archived' ? 'Восстановить' : 'Архивировать'}</button>
        <button type="button" data-action="close-account" data-id="${id}">Закрыть</button>
        <button type="button" class="danger" data-action="delete-account" data-id="${id}">Удалить</button>
      </div>`,
      'Закрыть окно',
      () => openDetailView(id)
    );
    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      closeModal();
    };
  }

  function openHistoryDetailView(id) {
    const { data, hideBalances, bankName, ownerName, closeModal } = ctx;
    const h = data.history.find(x => x.id === id);
    if (!h) return;

    const mask = str => (hideBalances ? '••••••' : str);
    const labels = {
      create: 'Создание счёта',
      deposit: 'Пополнение',
      withdraw: 'Снятие',
      rate: 'Изменение ставки',
      adjustment: 'Корректировка суммы',
      close: 'Закрытие счёта',
      interest: 'Начисление процентов',
      edit: 'Изменение данных'
    };
    const statusLabels = {
      active: 'Активен',
      archived: 'В архиве',
      closed: 'Закрыт'
    };

    const currentAcc = data.accounts.find(a => a.id === h.accountId);
    const snap = h.snapshot || {};
    const accName = currentAcc?.name || snap.name || 'Счёт удалён';
    const currency = currentAcc?.currency || snap.currency || data.settings.currency || 'RUB';
    const bId = currentAcc?.bankId ?? snap.bankId;
    const oId = currentAcc?.ownerId ?? snap.ownerId;
    const isRate = h.type === 'rate';

    const hasBefore = h.amountBefore !== undefined && h.amountBefore !== null;
    const hasAfter = h.amountAfter !== undefined && h.amountAfter !== null;
    const diff = (hasBefore && hasAfter) ? Number(h.amountAfter) - Number(h.amountBefore) : null;

    const formatVal = val => isRate
      ? `${Number(val).toFixed(2)}%`
      : mask(formatMoney(Number(val), currency));

    const formatDiff = d => {
      if (d === null || d === 0) return 'Без изменений';
      const sign = d > 0 ? '+' : '−';
      return isRate
        ? `${sign}${Math.abs(d).toFixed(2)}%`
        : `${sign}${mask(formatMoney(Math.abs(d), currency))}`;
    };

    const createdTime = h.createdAt
      ? new Date(h.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      : '';

    const hasSnapshotDetails = snap && Object.keys(snap).length > 0;

    ctx.openModal(
      esc(labels[h.type] || h.type),
      `
        <p style="margin:0 0 14px">
          <b>${esc(accName)}</b> · ${esc(ownerName(oId))} · ${esc(bankName(bId))}<br>
          <span class="muted small">Дата события: ${formatDate(h.date)}${createdTime ? ` в ${createdTime}` : ''}</span>
        </p>

        ${(hasBefore || hasAfter) ? `
          <div class="detail-grid">
            ${hasBefore ? `
              <div class="detail-box">
                <small>Было</small>
                <strong>${formatVal(h.amountBefore)}</strong>
              </div>
            ` : ''}
            ${hasAfter ? `
              <div class="detail-box">
                <small>Стало</small>
                <strong>${formatVal(h.amountAfter)}</strong>
              </div>
            ` : ''}
            ${diff !== null ? `
              <div class="detail-box">
                <small>Изменение</small>
                <strong class="${diff > 0 ? 'positive' : diff < 0 ? 'negative' : ''}">${formatDiff(diff)}</strong>
              </div>
            ` : ''}
          </div>
        ` : ''}

        ${h.comment ? `
          <div class="detail-box" style="margin-bottom:14px">
            <small>Комментарий</small>
            <p style="margin:4px 0 0;line-height:1.45">${esc(h.comment)}</p>
          </div>
        ` : ''}

        ${hasSnapshotDetails ? `
          <hr style="border:0;border-top:1px solid var(--border);margin:16px 0">
          <h3 style="margin:0 0 10px">Параметры счёта на момент записи</h3>
          <div class="detail-grid">
            ${snap.type ? `
              <div class="detail-box">
                <small>Тип продукта</small>
                <strong>${esc(TYPE_NAMES[snap.type] || snap.type)}</strong>
              </div>
            ` : ''}
            ${snap.rate !== undefined ? `
              <div class="detail-box">
                <small>Ставка</small>
                <strong>${Number(snap.rate).toFixed(2)}% годовых</strong>
              </div>
            ` : ''}
            ${snap.startDate ? `
              <div class="detail-box">
                <small>Срок действия</small>
                <strong>${formatDate(snap.startDate)}${snap.endDate ? ` — ${formatDate(snap.endDate)}` : ' · бессрочно'}</strong>
              </div>
            ` : ''}
            ${snap.status ? `
              <div class="detail-box">
                <small>Статус</small>
                <strong>${esc(statusLabels[snap.status] || snap.status)}</strong>
              </div>
            ` : ''}
          </div>
          <p class="muted small" style="margin:8px 0 0">
            ${snap.capitalization ? 'С капитализацией процентов' : 'Без капитализации'} · ID записи: <code>${esc(h.id)}</code>
          </p>
        ` : ''}
      `,
      currentAcc ? 'Открыть счёт' : 'Закрыть',
      () => openHistoryDetailView(id)
    );

    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      if (currentAcc) {
        openDetailView(currentAcc.id);
      } else {
        closeModal();
      }
    };
  }

  function openBankAccountsModal(bankId) {
    const { data, hideBalances, accountCalc, ownerName } = ctx;
    ensureOwners(data);
    const b = data.banks.find(x => x.id === bankId);
    if (!b) return;

    const mask = str => (hideBalances ? '••••••' : str);
    const bankAccs = data.accounts
      .filter(a => a.bankId === bankId)
      .sort((a, bAcc) => accountCalc(bAcc).principalBalance - accountCalc(a).principalBalance);

    const rubActive = bankAccs.filter(a => a.status === 'active' && a.currency === 'RUB');
    const rubTotal = rubActive.reduce((s, a) => s + accountCalc(a).principalBalance, 0);

    const ownerIdsInBank = [...new Set(rubActive.map(a => a.ownerId || 'default_owner'))];
    const perOwnerLimits = ownerIdsInBank.map(oId => ({
      ...calculatePersonBankLimit(data.accounts, data.transactions, oId, bankId),
      personName: ownerName(oId)
    }));

    const ownersCount = ownerIdsInBank.length || 1;
    const bankCapacity = ownersCount * ASV_INSURANCE_LIMIT;
    const bankFree = bankCapacity - rubTotal;
    const bankPct = bankCapacity > 0 ? Math.min(100, Math.round((rubTotal / bankCapacity) * 100)) : 0;
    const bankColor = bankFree < 0 ? 'var(--red)' : bankPct > 85 ? 'var(--yellow)' : 'var(--green)';

    ctx.openModal(
      esc(b.name),
      `
        <div class="detail-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="detail-box">
            <small>Всего продуктов</small>
            <strong>${bankAccs.length}</strong>
          </div>
          <div class="detail-box">
            <small>Активно в ₽</small>
            <strong>${mask(formatMoney(rubTotal, 'RUB'))}</strong>
          </div>
        </div>

        <div class="bank-card-asv" style="margin-bottom:14px">
          <div class="row-between">
            <span class="muted small">Суммарно по банку в ₽</span>
            <b style="font-size:15px">${mask(formatMoney(rubTotal, 'RUB'))}</b>
          </div>
          <div class="progress" style="height:7px;margin:8px 0">
            <span style="width:${bankPct}%;background:${bankColor}"></span>
          </div>
          <div class="row-between small" style="margin-bottom:0">
            <span class="muted">Лимит АСВ: ${formatMoney(ASV_INSURANCE_LIMIT, 'RUB')} × ${ownersCount} ${ownersCount === 1 ? 'человек' : ownersCount < 5 ? 'человека' : 'человек'} = ${formatMoney(bankCapacity, 'RUB')}</span>
            <span class="${bankFree < 0 ? 'negative' : 'positive'}">
              ${bankFree >= 0
                ? `Свободно: ${mask(formatMoney(bankFree, 'RUB'))}`
                : `Превышение: +${mask(formatMoney(Math.abs(bankFree), 'RUB'))}`}
            </span>
          </div>
        </div>

        ${perOwnerLimits.length ? `
          <div class="bank-card-asv" style="margin-bottom:14px">
            <div class="muted small" style="margin-bottom:8px"><b>Лимит АСВ (1,4 млн ₽) по людям в этом банке:</b></div>
            <div style="display:grid;gap:10px">
              ${perOwnerLimits.map(item => {
                const col = item.exceeded > 0 ? 'var(--red)' : item.pct > 85 ? 'var(--yellow)' : 'var(--green)';
                return `
                  <div>
                    <div class="row-between small" style="margin-bottom:4px">
                      <b>${esc(item.personName)}</b>
                      <span>${mask(formatMoney(item.totalRub, 'RUB'))} / ${formatMoney(ASV_INSURANCE_LIMIT, 'RUB')}</span>
                    </div>
                    <div class="progress" style="height:6px;margin-bottom:4px">
                      <span style="width:${item.pct}%;background:${col}"></span>
                    </div>
                    <div class="row-between small" style="margin-bottom:0">
                      <span class="muted">${item.accountsCount} ${item.accountsCount === 1 ? 'вклад' : item.accountsCount < 5 ? 'вклада' : 'вкладов'}</span>
                      <span class="${item.exceeded > 0 ? 'negative' : 'positive'}">
                        ${item.exceeded > 0
                          ? `Превышение: +${mask(formatMoney(item.exceeded, 'RUB'))}`
                          : `Свободно: ${mask(formatMoney(item.remaining, 'RUB'))}`}
                      </span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        ${bankAccs.length ? `
          <div class="acc-cards-grid">
            ${bankAccs.map(a => accountCardItem(a, ctx)).join('')}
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
      () => openBankAccountsModal(bankId)
    );
    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      openAccountForm(null, bankId);
    };
  }

  return {
    ensureOwners,
    openPersonForm,
    openAccountPasswordModal,
    openBankForm,
    openAccountForm,
    openTransactionForm,
    openDetailView,
    openHistoryDetailView,
    openBankAccountsModal
  };
}
