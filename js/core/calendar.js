const esc = s => String(s ?? '')
  .replace(/\\/g, '\\\\')
  .replace(/\n/g, '\\n')
  .replace(/,/g, '\\,')
  .replace(/;/g, '\\;');

const utcStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// Переводит дату события (YYYY-MM-DD), время по МСК (HH:MM) и сдвиг в днях
// в точный штамп UTC (YYYYMMDDTHHMMSSZ) для VALARM.
function mskAlarmToUtcStamp(dateIso, alarmTime = '09:00', daysBefore = 0) {
  const [y, m, d] = String(dateIso).slice(0, 10).split('-').map(Number);
  const match = /^(\d{2}):(\d{2})$/.exec(String(alarmTime || '09:00').trim());
  const hh = match ? Number(match[1]) : 9;
  const mm = match ? Number(match[2]) : 0;

  // Московское время = UTC+3 => в UTC вычитаем 3 часа
  const utcMs = Date.UTC(y, m - 1, d - Number(daysBefore || 0), hh - 3, mm, 0);
  return new Date(utcMs).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function makeICS({
  uid,
  title,
  date,
  description = '',
  alarmDays = [14, 7, 1],
  alarmTime = '09:00',
  sequence = 0,
  cancelled = false
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Некорректная дата события');
  }

  const d = date.replace(/-/g, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Capital Tracker//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${utcStamp()}`,
    `DTSTART;VALUE=DATE:${d}`,
    `SUMMARY:${esc(title)}`,
    `SEQUENCE:${sequence}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`
  ];

  if (description) {
    lines.push(`DESCRIPTION:${esc(description)}`);
  }

  if (!cancelled) {
    const uniqueDays = [...new Set((alarmDays || []).map(Number))].filter(n => Number.isInteger(n) && n >= 0);
    for (const days of uniqueDays) {
      const triggerUtc = mskAlarmToUtcStamp(date, alarmTime, days);
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `TRIGGER;VALUE=DATE-TIME:${triggerUtc}`,
        `DESCRIPTION:${esc(title)}`,
        'END:VALARM'
      );
    }
  }

  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function downloadICS(content, name = 'reminder.ics') {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}