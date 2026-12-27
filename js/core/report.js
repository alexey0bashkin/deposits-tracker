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



