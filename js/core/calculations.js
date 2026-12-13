export const DAY = 86400000;

// Максимальная ключевая ставка ЦБ РФ на 1-е число месяца за календарный год (%)
export const CBR_MAX_RATES = {
  2023: 15,
  2024: 21,
  2025: 21,
  2026: 16
};

// Базовый страховой лимит АСВ (1 400 000 ₽ в копейках)
export const ASV_INSURANCE_LIMIT = 140000000;

// Необлагаемый налоговый лимит процентов за год в копейках: 1 000 000 ₽ * max(ставка ЦБ)
export function getAnnualTaxLimit(year = new Date().getFullYear(), customLimitKopecks = 0) {
  const custom = Number(customLimitKopecks) || 0;
  if (custom > 0) return custom;
  const rate = CBR_MAX_RATES[year] ?? CBR_MAX_RATES[2026];
  return Math.round(100000000 * (rate / 100));
}

export const daysBetween = (a, b) =>
  Math.max(0, Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / DAY));

const dateAdd = (date, days) =>
  new Date(new Date(date + 'T00:00:00').getTime() + days * DAY).toISOString().slice(0, 10);

function rateAt(account, date) {
  const hist = [...(account.rateHistory || []), { date: account.startDate, rate: Number(account.rate) || 0 }]
    .filter(x => x.date <= date)
    .sort((a, b) => a.date.localeCompare(b.date));
  return hist.at(-1)?.rate ?? (Number(account.rate) || 0);
}

function periodsPerYear(payment) {
  return payment === 'daily' ? 365 : payment === 'monthly' ? 12 : payment === 'quarterly' ? 4 : 1;
}

export function calculateAccount(account, transactions = [], taxLimit = 0) {
  const start = account.startDate || new Date().toISOString().slice(0, 10);
  const end = account.endDate || dateAdd(start, 365);
  const finish = end < start ? start : end;
  const endYear = Number(finish.slice(0, 4)) || new Date().getFullYear();

  let balance = Number(account.initialAmount) || 0;
  let interest = 0;

  const txs = transactions
    .filter(t => t.accountId === account.id && t.date >= start && t.date <= finish)
    .sort((a, b) => a.date.localeCompare(b.date));

  const changes = [
    ...txs.map(t => ({ date: t.date, kind: 'tx', item: t })),
    ...(account.rateHistory || [])
      .filter(r => r.date > start && r.date <= finish)
      .map(r => ({ date: r.date, kind: 'rate' }))
  ].sort((a, b) => a.date.localeCompare(b.date));

  let cursor = start;
  let rate = rateAt(account, start);

  const accrue = (days, atRate, base) => {
    if (days <= 0 || atRate <= 0) return 0;
    return account.capitalization
      ? base * (Math.pow(1 + atRate / 100 / periodsPerYear(account.interestPayment), periodsPerYear(account.interestPayment) * days / 365) - 1)
      : (base * atRate / 100) * days / 365;
  };

  for (const c of changes) {
    const d = c.date;
    if (d > cursor) {
      const inc = accrue(daysBetween(cursor, d), rate, balance);
      interest += inc;
      if (account.capitalization) balance += inc;
      cursor = d;
    }
    if (c.kind === 'tx') {
      const t = c.item;
      const amount = Math.abs(Number(t.amount) || 0);
      if (t.type === 'deposit') balance += amount;
      else if (t.type === 'withdraw') balance -= amount;
      else if (t.type === 'interest') {
        balance += amount;
        interest += amount;
      } else if (t.type === 'adjustment') balance = amount;
    } else {
      rate = rateAt(account, d);
    }
  }

  const inc = accrue(daysBetween(cursor, finish), rate, balance);
  interest += inc;
  if (account.capitalization) balance += inc;

  const gross = interest;
  // Рублёвые счета со ставкой <= 1% освобождены от налога по ст. 214.2 НК РФ
  const isExemptLowRate = (account.currency || 'RUB') === 'RUB' && Number(account.rate || 0) <= 1;
  const effectiveTaxLimit = getAnnualTaxLimit(endYear, Number(account.taxLimit ?? taxLimit) || 0);
  const taxable = account.taxEnabled && !isExemptLowRate ? Math.max(0, gross - effectiveTaxLimit) : 0;
  const tax = Math.round(taxable * 0.13);

  const finalBalance = Math.round(account.capitalization ? balance : balance + gross);
  const cleanProfit = Math.round(gross) - tax;
  const days = daysBetween(start, finish);
  const effective = days
    ? (Math.pow(Math.max(0.000001, 1 + gross / Math.max(1, Number(account.initialAmount) || 1)), 365 / days) - 1) * 100
    : 0;

  const currentBalance = Math.round(
    txs.reduce((bal, t) => {
      const n = Math.abs(Number(t.amount) || 0);
      if (t.type === 'deposit' || t.type === 'interest') return bal + n;
      if (t.type === 'withdraw') return bal - n;
      if (t.type === 'adjustment') return Number(t.amount) || 0;
      return bal;
    }, Number(account.initialAmount) || 0)
  );

  return {
    interest: Math.round(gross),
    tax,
    netProfit: cleanProfit,
    finalBalance,
    days,
    effectiveRate: Number.isFinite(effective) ? effective : 0,
    currentBalance
  };
}

export function formatMoney(kopecks, currency = 'RUB') {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2
  }).format((Number(kopecks) || 0) / 100);
}

export function formatDate(date) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('ru-RU').format(new Date(date + 'T00:00:00'));
}

export function daysTo(date) {
  return date
    ? Math.round((new Date(date + 'T00:00:00') - new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00')) / DAY)
    : null;
}