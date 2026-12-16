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

export function calculateAccount(account, allTransactions = []) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const startIso = String(account.startDate || todayIso).slice(0, 10);
  const endIso = account.endDate ? String(account.endDate).slice(0, 10) : null;
  const isSavings = account.type === 'savings';

  const activeCapIso = account.status === 'closed' && account.closedAt
    ? String(account.closedAt).slice(0, 10)
    : (endIso && endIso < todayIso ? endIso : todayIso);

  const baseHorizonIso = activeCapIso > startIso ? activeCapIso : startIso;
  const targetEndIso = endIso || (isSavings
    ? endOfMonthUTC(baseHorizonIso)
    : addMonthsAnchorUTC(baseHorizonIso, 12));

  const txs = allTransactions
    .filter(t => t.accountId === account.id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const adjustments = txs.filter(t => t.type === 'adjustment' && t.date <= activeCapIso);
  let basePrincipal = Number(account.initialAmount || 0);
  let calcStartIso = startIso;

  if (adjustments.length) {
    const lastAdj = adjustments[adjustments.length - 1];
    basePrincipal = Number(lastAdj.amountAfter ?? lastAdj.amount ?? basePrincipal);
    calcStartIso = String(lastAdj.date).slice(0, 10);
  }

  let currentPrincipal = basePrincipal;
  for (const t of txs) {
    if (t.date < calcStartIso || t.date > activeCapIso) continue;
    if (t.type === 'deposit') currentPrincipal += Number(t.amount || 0);
    else if (t.type === 'withdraw') currentPrincipal = Math.max(0, currentPrincipal - Number(t.amount || 0));
  }

  const txByDate = new Map();
  for (const t of txs) {
    if (t.type === 'adjustment' || t.date < calcStartIso) continue;
    const list = txByDate.get(t.date) || [];
    list.push(t);
    txByDate.set(t.date, list);
  }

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

    while (cursor < finishDate) {
      cursor = addDaysUTC(cursor, 1);
      const iso = toIsoUTC(cursor);
      const year = cursor.getUTCFullYear();
      const rate = getRateOn(iso);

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

      const dayTxs = txByDate.get(iso);
      if (dayTxs) {
        for (const t of dayTxs) {
          if (t.type === 'deposit') principal += Number(t.amount || 0);
          else if (t.type === 'withdraw') principal = Math.max(0, principal - Number(t.amount || 0));
        }
      }
    }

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
    principalBalance: Math.round(currentPrincipal),
    currentBalance: todaySim.totalBalance,
    interestAccrued: todaySim.accruedInterest,
    interest: endSim.accruedInterest,
    netProfit: endSim.accruedInterest,
    finalBalance: endSim.totalBalance,
    effectiveRate
  };
}

/**
 * Считает лимит АСВ (1,4 млн ₽) для конкретного человека в конкретном банке
 * по активным рублёвым счетам/вкладам.
 */
export function calculatePersonBankLimit(accounts, transactions, ownerId, bankId) {
  const matching = (accounts || []).filter(a =>
    a.status === 'active' &&
    a.currency === 'RUB' &&
    (a.ownerId || 'default_owner') === ownerId &&
    (a.bankId || '') === (bankId || '')
  );

  const totalRub = matching.reduce((sum, a) => sum + calculateAccount(a, transactions).principalBalance, 0);
  const limit = ASV_INSURANCE_LIMIT;
  const remaining = limit - totalRub;
  const pct = limit > 0 ? Math.min(100, Math.round((totalRub / limit) * 100)) : 0;

  return {
    ownerId,
    bankId: bankId || '',
    accountsCount: matching.length,
    totalRub,
    limit,
    remaining,
    exceeded: remaining < 0 ? Math.abs(remaining) : 0,
    pct
  };
}

/**
 * Сводка по человеку: суммы по валютам, общая прибыль к сроку, начисленные проценты,
 * ориентировочный доход в месяц и разбивка лимитов АСВ по банкам.
 */
export function calculatePersonSummary(data, ownerId, preferredCurrency = 'RUB') {
  const accounts = (data?.accounts || []).filter(
    a => a.status === 'active' && (a.ownerId || 'default_owner') === ownerId
  );
  const transactions = data?.transactions || [];
  const banks = data?.banks || [];

  const totalsByCurrency = {};
  const profitByCurrency = {};
  const accruedByCurrency = {};
  const monthlyByCurrency = {};

  for (const a of accounts) {
    const c = calculateAccount(a, transactions);
    const curr = a.currency || 'RUB';
    totalsByCurrency[curr] = (totalsByCurrency[curr] || 0) + c.principalBalance;
    profitByCurrency[curr] = (profitByCurrency[curr] || 0) + c.netProfit;
    accruedByCurrency[curr] = (accruedByCurrency[curr] || 0) + c.interestAccrued;
    const monthlyEst = Math.round((c.principalBalance * (Number(a.rate || 0) / 100)) / 12);
    monthlyByCurrency[curr] = (monthlyByCurrency[curr] || 0) + monthlyEst;
  }

  const currencies = Object.keys(totalsByCurrency);
  const primaryCurrency = totalsByCurrency[preferredCurrency] !== undefined
    ? preferredCurrency
    : (currencies[0] || preferredCurrency || 'RUB');

  const bankIds = [...new Set(
    accounts
      .filter(a => a.currency === 'RUB')
      .map(a => a.bankId || '')
  )];

  const bankLimits = bankIds
    .map(bId => {
      const lim = calculatePersonBankLimit(accounts, transactions, ownerId, bId);
      const bObj = banks.find(b => b.id === bId);
      return {
        ...lim,
        bankName: bObj?.name || 'Без банка',
        bankColor: bObj?.color || '#3390ec'
      };
    })
    .sort((a, b) => b.totalRub - a.totalRub);

  const exceededBanksCount = bankLimits.filter(x => x.exceeded > 0).length;

  return {
    ownerId,
    accounts,
    accountsCount: accounts.length,
    primaryCurrency,
    primaryTotal: totalsByCurrency[primaryCurrency] || 0,
    primaryProfit: profitByCurrency[primaryCurrency] || 0,
    primaryAccrued: accruedByCurrency[primaryCurrency] || 0,
    primaryMonthly: monthlyByCurrency[primaryCurrency] || 0,
    totalsByCurrency,
    profitByCurrency,
    accruedByCurrency,
    monthlyByCurrency,
    bankLimits,
    exceededBanksCount
  };
}
