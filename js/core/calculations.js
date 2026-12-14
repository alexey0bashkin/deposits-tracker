export const ASV_INSURANCE_LIMIT = 140000000; // 1 400 000 ₽ в копейках

// Максимальная ключевая ставка ЦБ РФ на 1-е число каждого месяца в году
export const CBR_MAX_RATES = {
  2023: 15,
  2024: 21,
  2025: 21,
  2026: 21
};

export function getAnnualTaxLimit(year = new Date().getFullYear(), customLimitKopecks = 0) {
  if (Number(customLimitKopecks) > 0) return Number(customLimitKopecks);
  const peakRate = CBR_MAX_RATES[year] ?? CBR_MAX_RATES[2026];
  // 1 000 000 ₽ (100 000 000 коп.) * пик ключевой ставки %
  return Math.round(100000000 * (peakRate / 100));
}

export function formatMoney(kopecks, currency = 'RUB') {
  const num = Number(kopecks || 0) / 100;
  const symbols = { RUB: '₽', USD: '$', EUR: '€', GBP: '£', CHF: 'CHF', CNY: '¥' };
  const hasFraction = Math.abs(num % 1) > 0.004;
  const formatted = num.toLocaleString('ru-RU', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2
  });
  return `${formatted} ${symbols[currency] || currency}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

export function daysTo(targetIso, fromIso = new Date().toISOString().slice(0, 10)) {
  if (!targetIso) return null;
  const t = Date.parse(String(targetIso).slice(0, 10) + 'T00:00:00Z');
  const f = Date.parse(String(fromIso).slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(t) || !Number.isFinite(f)) return null;
  return Math.round((t - f) / 86400000);
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInYear(year) {
  return isLeapYear(year) ? 366 : 365;
}

function parseIsoUTC(iso) {
  return new Date(String(iso).slice(0, 10) + 'T00:00:00Z');
}

function toIsoUTC(date) {
  return date.toISOString().slice(0, 10);
}

function addDaysUTC(date, days) {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function endOfMonthUTC(iso) {
  const [y, m] = String(iso).slice(0, 10).split('-').map(Number);
  return toIsoUTC(new Date(Date.UTC(y, m, 0)));
}

function addMonthsAnchorUTC(anchorIso, monthsToAdd) {
  const [y, m, d] = anchorIso.split('-').map(Number);
  const targetYear = y + Math.floor((m - 1 + monthsToAdd) / 12);
  const targetMonth = (m - 1 + monthsToAdd) % 12;
  const maxDayInMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDayInMonth);
  return toIsoUTC(new Date(Date.UTC(targetYear, targetMonth, clampedDay)));
}

/**
 * Точный расчёт процентов по методике ЦБ РФ / российских банков:
 * - день открытия вклада не включается в расчёт процентов, день закрытия включается;
 * - при переходе через границу года база (365/366) применяется отдельно к дням каждого года;
 * - поддерживается ежедневная, ежемесячная (в дату открытия или в последний день месяца для НС),
 *   ежеквартальная капитализация и выплата в конце срока (простые проценты).
 */
export function calculateAccount(account, allTransactions = []) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const startIso = String(account.startDate || todayIso).slice(0, 10);
  const endIso = account.endDate ? String(account.endDate).slice(0, 10) : null;
  const isSavings = account.type === 'savings';

  // Текущая дата отсечения для фактического тела вклада
  const activeCapIso = account.status === 'closed' && account.closedAt
    ? String(account.closedAt).slice(0, 10)
    : (endIso && endIso < todayIso ? endIso : todayIso);

  // Дата окончания прогноза:
  // - если задана endDate -> используем её;
  // - если это накопительный счёт без endDate -> считаем до конца текущего месяца (или месяца открытия, если он в будущем);
  // - для остальных бессрочных счетов -> 1 год.
  const baseHorizonIso = activeCapIso > startIso ? activeCapIso : startIso;
  const targetEndIso = endIso || (isSavings
    ? endOfMonthUTC(baseHorizonIso)
    : addMonthsAnchorUTC(baseHorizonIso, 12));

  const txs = allTransactions
    .filter(t => t.accountId === account.id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  // Проверяем корректировку остатка
  const adjustments = txs.filter(t => t.type === 'adjustment' && t.date <= activeCapIso);
  let basePrincipal = Number(account.initialAmount || 0);
  let calcStartIso = startIso;

  if (adjustments.length) {
    const lastAdj = adjustments[adjustments.length - 1];
    basePrincipal = Number(lastAdj.amountAfter ?? lastAdj.amount ?? basePrincipal);
    calcStartIso = String(lastAdj.date).slice(0, 10);
  }

  // Тело вклада на сегодня (без начисленных процентов)
  let currentPrincipal = basePrincipal;
  for (const t of txs) {
    if (t.date < calcStartIso || t.date > activeCapIso) continue;
    if (t.type === 'deposit') currentPrincipal += Number(t.amount || 0);
    else if (t.type === 'withdraw') currentPrincipal = Math.max(0, currentPrincipal - Number(t.amount || 0));
  }

  // Карта операций по датам
  const txByDate = new Map();
  for (const t of txs) {
    if (t.type === 'adjustment' || t.date < calcStartIso) continue;
    const list = txByDate.get(t.date) || [];
    list.push(t);
    txByDate.set(t.date, list);
  }

  // История ставок по датам
  const rateChanges = [...(account.rateHistory || [])]
    .filter(r => r.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const getRateOn = iso => {
    let r = Number(account.rate || 0);
    for (const item of rateChanges) {
      if (item.date <= iso) r = Number(item.rate);
      else break;
    }
    return r;
  };

  // Предрасчёт дат капитализации
  const capDates = new Set();
  const freq = account.interestPayment || 'end';
  const hasCap = Boolean(account.capitalization) || freq === 'daily';

  if (hasCap && (freq === 'monthly' || freq === 'quarterly')) {
    const stepMonths = freq === 'quarterly' ? 3 : 1;
    let mIdx = stepMonths;
    while (true) {
      const rawDate = addMonthsAnchorUTC(startIso, mIdx);
      const dIso = isSavings ? endOfMonthUTC(rawDate) : rawDate;
      if (dIso > targetEndIso) break;
      capDates.add(dIso);
      mIdx += stepMonths;
    }
  }

  const simulateUntil = finishIso => {
    if (finishIso <= calcStartIso) {
      return { principal: basePrincipal, accruedInterest: 0, totalBalance: basePrincipal };
    }

    let principal = basePrincipal;
    let uncapitalized = 0;
    let totalInterest = 0;

    let cursor = parseIsoUTC(calcStartIso);
    const finishDate = parseIsoUTC(finishIso);

    // В день открытия проценты не начисляются; идём со следующего дня по день закрытия включительно
    while (cursor < finishDate) {
      cursor = addDaysUTC(cursor, 1);
      const iso = toIsoUTC(cursor);
      const year = cursor.getUTCFullYear();
      const rate = getRateOn(iso);

      // Проценты начисляются на остаток на начало дня
      const dailyInterest = (principal * (rate / 100)) / daysInYear(year);
      totalInterest += dailyInterest;

      if (hasCap && freq === 'daily') {
        principal += dailyInterest;
      } else {
        uncapitalized += dailyInterest;
        if (hasCap && capDates.has(iso)) {
          principal += uncapitalized;
          uncapitalized = 0;
        }
      }

      // Применяем пополнения/снятия, совершённые в этот день (влияют со следующего дня)
      const dayTxs = txByDate.get(iso);
      if (dayTxs) {
        for (const t of dayTxs) {
          if (t.type === 'deposit') principal += Number(t.amount || 0);
          else if (t.type === 'withdraw') principal = Math.max(0, principal - Number(t.amount || 0));
        }
      }
    }

    // В конце срока / периода остаток некапитализированных процентов присоединяется
    const totalBalance = Math.round(principal + uncapitalized);
    const accruedInterest = Math.round(totalInterest);

    return { principal: Math.round(principal), accruedInterest, totalBalance };
  };

  const todaySim = simulateUntil(activeCapIso);
  const endSim = simulateUntil(targetEndIso);

  const totalDays = Math.max(1, daysTo(targetEndIso, calcStartIso) || 1);
  const effectiveRate = currentPrincipal > 0
    ? ((endSim.accruedInterest / currentPrincipal) * (365 / totalDays) * 100)
    : Number(account.rate || 0);

  return {
    // Тело вклада без процентов (для «Общего капитала» на главной)
    principalBalance: Math.round(currentPrincipal),
    // Текущий баланс с учётом начисленных на сегодня процентов
    currentBalance: todaySim.totalBalance,
    // Проценты, начисленные на текущую дату
    interestAccrued: todaySim.accruedInterest,
    // Проценты к концу срока / конца месяца (для накопительного счёта)
    interest: endSim.accruedInterest,
    netProfit: endSim.accruedInterest,
    // Итоговая сумма к окончанию срока / конца месяца
    finalBalance: endSim.totalBalance,
    effectiveRate
  };
}