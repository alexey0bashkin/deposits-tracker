import { formatDate, daysTo } from './calculations.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = () => crypto.randomUUID();
export const today = () => new Date().toISOString().slice(0, 10);

export const TYPE_NAMES = {
  deposit: 'Вклад',
  savings: 'Накопительный счёт',
  current: 'Текущий счёт',
  card: 'Карта'
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

export function safeUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
  } catch {
    return '';
  }
}

export function toast(msg) {
  $$('.toast').forEach(t => t.remove());

  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.title = 'Нажмите, чтобы скрыть';
  el.textContent = msg;

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    el.classList.add('hiding');
    setTimeout(() => el.remove(), 180);
  };

  el.onclick = dismiss;
  const timer = setTimeout(dismiss, 3200);
  document.body.append(el);
}

export function normalizeAmountString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
  if (parts[1] && parts[1].length > 2) s = parts[0] + '.' + parts[1].slice(0, 2);
  return s;
}

export function formatNormalizedDisplay(raw) {
  const clean = normalizeAmountString(raw);
  if (!clean) return '';
  const hasDot = clean.includes('.');
  const [intPart, decPart] = clean.split('.');
  const intFormatted = intPart.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return hasDot ? `${intFormatted || '0'}.${decPart ?? ''}` : intFormatted;
}

export function parseNormalizedNumber(raw) {
  const clean = normalizeAmountString(raw);
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export function normalizeRateString(raw) {
  let s = String(raw ?? '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const parts = s.split('.');
  if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
  if (parts[1] && parts[1].length > 2) s = parts[0] + '.' + parts[1].slice(0, 2);
  return s;
}

export function normalizePin(raw) {
  return String(raw ?? '').replace(/\D/g, '');
}

export function pluralDays(n) {
  return `${Math.abs(Math.round(n))} дн.`;
}

export function accountDurationDays(a) {
  if (!a.startDate || !a.endDate) return null;
  const start = new Date(a.startDate + 'T00:00:00Z');
  const end = new Date(a.endDate + 'T00:00:00Z');
  const diff = Math.round((end - start) / 86400000);
  return diff >= 0 ? diff : null;
}

export function formatTermText(a) {
  const totalDays = accountDurationDays(a);
  if (totalDays === null) {
    return a.startDate ? `Открыт ${formatDate(a.startDate)} · бессрочно` : 'Бессрочный счёт';
  }
  const months = Math.round(totalDays / 30.4375);
  const approxMonths = months >= 1 ? ` (~${months} мес.)` : '';
  return `Срок: ${pluralDays(totalDays)}${approxMonths} · ${formatDate(a.startDate)} — ${formatDate(a.endDate)}`;
}

export function accountRemainingBadge(a, overrideDate = null) {
  if (a.status === 'closed') return { text: 'Закрыт', cls: '' };
  if (a.status === 'archived') return { text: 'В архиве', cls: '' };

  const targetDate = overrideDate || a.endDate;
  if (!targetDate) return { text: 'Бессрочно', cls: 'blue' };

  const d = daysTo(targetDate);
  if (d === null) return { text: 'Бессрочно', cls: 'blue' };
  if (d < 0) return { text: overrideDate ? 'Прошло' : 'Завершён', cls: 'red' };
  if (d === 0) return { text: 'Сегодня', cls: 'red' };
  if (d === 1) return { text: 'Завтра', cls: 'yellow' };
  if (d <= 14) return { text: `Осталось ${pluralDays(d)}`, cls: 'yellow' };
  return { text: `Осталось ${pluralDays(d)}`, cls: 'green' };
}

export const blankData = () => ({
  banks: [],
  owners: [],
  accounts: [],
  transactions: [],
  history: [],
  calendarEvents: [],
  settings: {
    currency: 'RUB',
    theme: 'auto',
    taxLimit: 0,
    calendar: { alarmDays: [14, 7, 1], includeDetails: true },
    security: { autoLock: 5 },
    reminders: { enabled: true, backup: true }
  },
  backupLog: [],
  onboarded: false
});
```[cite: 45]

---

### 2. `ui/modals.js`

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
  function ensureOwners(data) {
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
      if (!acc.ownerId || !validIds.has(acc.ownerId)) {
        acc.ownerId = defaultId;
      }
    }
    return data.owners;
  }

  function openPersonForm(id, onSaved = null) {
    const { data, save, closeModal } = ctx;
    const owners = ensureOwners(data);
    const p = owners.find(x => x.id === id) || {};
    const palette = ['#2563eb', '#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899', '#334155'];
    const currentColor = p.color || palette[(owners.length) % palette.length];

    ctx.openModal(
      id ? 'Редактировать человека' : 'Добавить человека',
      `
        <div class="form-grid">
          <label class="wide">Имя / владелец вклада
            <input name="name" id="person-name-input" required maxlength="60" placeholder="Например, Супруга или Мама" value="${esc(p.name || '')}">
          </label>
          <div class="wide">
            <label style="margin-bottom:6px;display:block">Цвет аватара</label>
            <div class="profile-colors" id="person-colors">
              ${palette.map(c => `
                <button type="button" class="profile-color-dot ${currentColor.toLowerCase() === c.toLowerCase() ? 'active' : ''}" data-person-color="${c}" style="background:${c}" aria-label="Цвет ${c}"></button>
              `).join('')}
            </div>
            <input type="hidden" name="color" id="person-color-input" value="${esc(currentColor)}">
          </div>
          <label class="wide">Комментарий (необязательно)
            <textarea name="comment" placeholder="Например, семейный резерв">${esc(p.comment || '')}</textarea>
          </label>
        </div>
      `
    );

    $$('[data-person-color]').forEach(btn => {
      btn.onclick = () => {
        $$('[data-person-color]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        $('#person-color-input').value = btn.dataset.personColor;
      };
    });

    $('#modal-form').onsubmit = e => {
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
      save();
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
    const { data, save, closeModal } = ctx;
    const b = data.banks.find(x => x.id === id) || {};
    ctx.openModal(
      id ? 'Редактировать банк' : 'Новый банк',
      `<div class="form-grid">
        <label class="wide">Название банка<input name="name" required maxlength="80" value="${esc(b.name || '')}"></label>
        <label>Цвет<input name="color" type="color" value="${esc(b.color || '#2563eb')}"></label>
        <label>Ссылка на банк<input name="url" type="text" inputmode="url" placeholder="https://bank.ru" value="${esc(b.url || '')}"></label>
        <label class="wide">Комментарий<textarea name="comment">${esc(b.comment || '')}</textarea></label>
      </div>`
    );
    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target),
        now = new Date().toISOString(),
        rawUrl = f.get('url').trim(),
        url = safeUrl(rawUrl);
      if (rawUrl && !url) return toast('Введите корректную ссылку');
      const payload = {
        name: f.get('name').trim(),
        color: f.get('color'),
        url,
        comment: f.get('comment'),
        updatedAt: now
      };
      if (id) Object.assign(b, payload);
      else data.banks.push({ id: uid(), ...payload, createdAt: now });
      save();
      closeModal();
      toast('Банк сохранён');
    };
  }

  function openAccountForm(id, presetBankId = '', presetOwnerId = '') {
    const { data, save, log, closeModal, accountCalc, generateAccountMeta, markCalendarOutdated, ownerName } = ctx;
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
        <select name="bankId" id="acc-bank-select">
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
    const bankSelect = $('#acc-bank-select') || formEl.elements.bankId;
    const ownerSelect = $('#acc-owner-select') || formEl.elements.ownerId;
    const endDateInput = $('#end-date-input');

    $('#quick-add-owner-btn').onclick = () => {
      const selectedBank = bankSelect.value;
      openPersonForm(null, created => {
        ctx.replaceTopModal?.();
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

    formEl.onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target),
        start = f.get('startDate'),
        end = f.get('endDate'),
        rate = Number(normalizeRateString(f.get('rate'))),
        amount = parseNormalizedNumber(f.get('initialAmount')),
        rawUrl = f.get('url').trim(),
        url = safeUrl(rawUrl),
        ownerId = String(ownerSelect?.value || f.get('ownerId') || owners[0]?.id || 'default_owner');

      if (!f.get('currency')) return toast('Выберите валюту');
      if (rawUrl && !url) return toast('Введите корректную ссылку');
      if (!(amount > 0)) return toast('Сумма должна быть больше нуля');
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) return toast('Ставка должна быть от 0 до 100%');
      if (end && end < start) return toast('Дата окончания не может быть раньше даты открытия');

      const now = new Date().toISOString(),
        before = edit ? accountCalc(a).principalBalance : 0,
        obj = {
          ...(edit ? a : {}),
          id: a.id || uid(),
          ownerId,
          type: f.get('type'),
          bankId: f.get('bankId'),
          name: f.get('name').trim(),
          url,
          initialAmount: Math.round(amount * 100),
          currency: f.get('currency'),
          rate,
          startDate: start,
          endDate: end || null,
          nextInterestDate: f.get('nextInterestDate') || null,
          interestPayment: f.get('interestPayment'),
          capitalization: f.has('capitalization'),
          tags: f.get('tags').split(',').map(x => x.trim()).filter(Boolean),
          comment: f.get('comment'),
          status: a.status || 'active',
          rateHistory: a.rateHistory || [{ date: start, rate }],
          createdAt: a.createdAt || now,
          updatedAt: now
        };
      if (edit) {
        const ix = data.accounts.findIndex(x => x.id === id);
        data.accounts[ix] = obj;
        log(id, 'edit', before, accountCalc(obj).principalBalance, `Изменены параметры счёта (${ownerName(ownerId)})`);
        markCalendarOutdated(id);
      } else {
        data.accounts.push(obj);
        log(obj.id, 'create', 0, obj.initialAmount, `Создан счёт (${ownerName(ownerId)})`);
      }
      save();
      closeModal();
      toast('Счёт сохранён');
      ctx.render?.();
    };
  }

  function openTransactionForm(id, type) {
    const { data, save, log, closeModal, accountCalc, markCalendarOutdated } = ctx;
    const a = data.accounts.find(x => x.id === id);
    if (!a) return;
    const labels = { deposit: 'Пополнение', withdraw: 'Снятие', adjustment: 'Корректировка остатка', rate: 'Изменить ставку' };
    const isRate = type === 'rate',
      isAdj = type === 'adjustment';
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

    $('#modal-form').onsubmit = e => {
      e.preventDefault();
      const f = new FormData(e.target),
        date = f.get('date'),
        v = isRate ? Number(normalizeRateString(f.get('amount'))) : parseNormalizedNumber(f.get('amount')),
        comment = f.get('comment').trim();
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
        const before = accountCalc(a).principalBalance,
          tx = { id: uid(), accountId: id, date, type, amount: Math.round(v * 100), comment, createdAt: new Date().toISOString() };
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
      save();
      closeModal();
      toast('Операция сохранена');
      ctx.render?.();
    };
  }

  function openDetailView(id) {
    const { data, accountCalc, bankName, ownerName, closeModal } = ctx;
    const a = data.accounts.find(x => x.id === id);
    if (!a) return;
    const c = accountCalc(a),
      tx = data.transactions.filter(t => t.accountId === id).sort((x, y) => y.date.localeCompare(x.date)),
      hist = data.history.filter(h => h.accountId === id),
      bankObj = data.banks.find(b => b.id === a.bankId),
      linkUrl = a.url || bankObj?.url || '',
      linkLabel = a.url ? 'Открыть вклад ↗' : (bankObj?.url ? `Сайт банка (${esc(bankObj.name)}) ↗` : '');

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

    const asvLeft = ASV_INSURANCE_LIMIT - rubTotal;
    const asvPct = Math.min(100, Math.round((rubTotal / ASV_INSURANCE_LIMIT) * 100));
    const asvColor = asvLeft < 0 ? 'var(--red)' : asvPct > 85 ? 'var(--yellow)' : 'var(--green)';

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
            <span style="width:${asvPct}%;background:${asvColor}"></span>
          </div>
          <div class="row-between small" style="margin-bottom:0">
            <span class="muted">Лимит АСВ 1,4 млн ₽ — на каждого человека</span>
            <span class="${asvLeft < 0 ? 'negative' : 'positive'}">
              ${asvLeft >= 0
                ? mask(formatMoney(asvLeft, 'RUB'))
                : `+${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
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
```[cite: 38]

---

### 3. `app.js` (с `replaceTopModal` в контексте модалок и защитой от перезатирания)

```javascript
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabase = createClient(
  'https://jkvxssfzntosafcrtbbm.supabase.co',
  'sb_publishable_qUKtp8nNbDJ9sj7owJsU_Q_5Q5MoeU6',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);

import {
  encryptData, decryptData, hasVault, readVault, writeVault,
  hasBiometrics, enableBiometrics, disableBiometrics, unlockWithBiometrics
} from './core/security.js';
import {
  calculateAccount, formatMoney, formatDate, getAnnualTaxLimit
} from './core/calculations.js';
import { makeBackup, validateBackup, mergeData, downloadJSON } from './core/backup.js';
import { makeICS, downloadICS } from './core/calendar.js';
import {
  getSessionUser, signInEmail, signUpEmail, sendPasswordRecovery,
  updateAccountPassword, signOutCloud, pullCloudData, pushCloudData
} from './core/cloud.js';
import {
  $, $$, uid, today, esc, toast, TYPE_NAMES, normalizePin, blankData
} from './core/utils.js';
import {
  appLogoSVG, navItems, renderKeypadHTML, closeAllDropdowns,
  enhanceSelects, bindModalGestures, bindPasswordToggles, renderPasswordToggleBtn
} from './ui/components.js';
import {
  dashboardView, accountsView, peopleView, personDetailView,
  banksView, historyView, calendarView, settingsView
} from './ui/views.js';
import { createModalController } from './ui/modals.js';

const SESSION_PIN_KEY = 'dt_session_pin';

function setSessionPin(pin) {
  try {
    if (pin) sessionStorage.setItem(SESSION_PIN_KEY, pin);
    else sessionStorage.removeItem(SESSION_PIN_KEY);
  } catch {}
}

function getSessionPin() {
  try {
    return sessionStorage.getItem(SESSION_PIN_KEY) || '';
  } catch {
    return '';
  }
}

function formatBackupDateTime(iso) {
  if (!iso) return 'не указано';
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

function extractBackupMeta(parsed, fileName = '') {
  const d = parsed?.data || {};
  const rawProfileName = String(d?.settings?.profile?.name || '').trim();
  const profileName = rawProfileName || 'Без имени (Профиль)';
  const profileColor = d?.settings?.profile?.color || '#2563eb';
  const exportedIso = parsed?.exportedAt || d?.settings?.lastBackupAt || d?.settings?.updatedAt || '';
  const exportedText = formatBackupDateTime(exportedIso);
  const banksCount = (d.banks || []).length;
  const ownersCount = (d.owners || []).length;
  const accountsCount = (d.accounts || []).length;
  const txCount = (d.transactions || []).length;

  return {
    fileName,
    profileName,
    profileInitial: (Array.from(rawProfileName || 'П')[0] || 'П').toUpperCase(),
    profileColor,
    exportedIso,
    exportedText,
    banksCount,
    ownersCount,
    accountsCount,
    txCount,
    statsText: `людей: ${ownersCount}, банков: ${banksCount}, счетов: ${accountsCount}, операций: ${txCount}`
  };
}

function renderBackupMetaCardHTML(meta) {
  return `
    <div style="padding:12px 14px;border-radius:14px;background:var(--surface2);border:1px solid var(--border);margin-bottom:12px;text-align:left">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <span class="profile-avatar" style="width:32px;height:32px;font-size:14px;flex:none;background:${esc(meta.profileColor)}">${esc(meta.profileInitial)}</span>
        <div style="min-width:0">
          <div style="font-weight:600;font-size:14px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(meta.profileName)}</div>
          ${meta.fileName ? `<div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(meta.fileName)}</div>` : ''}
        </div>
      </div>
      <div class="small" style="display:flex;flex-direction:column;gap:4px;color:var(--text)">
        <div><span class="muted">Создан:</span> <b>${esc(meta.exportedText)}</b></div>
        <div><span class="muted">Данные:</span> ${esc(meta.statsText)}</div>
      </div>
    </div>
  `;
}

let data = null,
  password = '',
  cloudUser = null,
  isRecoveryMode = false,
  page = 'dashboard',
  selectedPersonId = null,
  modalStack = [],
  searchTerm = '',
  filterType = 'all',
  filterOwner = 'all',
  sortBy = 'balanceDesc',
  bankSearchTerm = '',
  bankSortBy = 'balanceDesc',
  calMonth = today().slice(0, 7),
  calSelectedDate = null,
  calSearchTerm = '',
  calFilterType = 'all',
  calFilterBank = 'all',
  calSortBy = 'dateAsc',
  viewMode = localStorage.getItem('dt_view_mode') === 'list' ? 'list' : 'cards',
  lockTimer = null,
  lastActivity = Date.now(),
  hideBalances = localStorage.getItem('dt_hide_balances') === '1',
  isAuthenticating = false,
  isSigningOut = false,
  isPullingCloud = false,
  isSyncingCloud = false,
  lastLocalSaveAt = 0,
  lockKeyHandler = null;

let vaultWritePromise = Promise.resolve();
let cloudSyncPromise = Promise.resolve();

function normalizeStateData(raw) {
  const base = { ...blankData(), ...(raw || {}) };
  base.owners ??= [];
  if (!base.owners.length) {
    const pName = String(base.settings?.profile?.name || '').trim() || 'Я';
    base.owners.push({
      id: 'default_owner',
      name: pName,
      color: base.settings?.profile?.color || '#2563eb',
      comment: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }
  const validOwnerIds = new Set(base.owners.map(o => o.id));
  const fallbackOwnerId = base.owners[0].id;
  base.accounts = (base.accounts || []).map(acc => ({
    ...acc,
    ownerId: acc.ownerId && validOwnerIds.has(acc.ownerId) ? acc.ownerId : fallbackOwnerId
  }));
  return base;
}

function writeVaultQueued(snapshot, pin) {
  if (!snapshot || !pin) return Promise.resolve();
  vaultWritePromise = vaultWritePromise
    .catch(() => {})
    .then(async () => {
      const encrypted = await encryptData(snapshot, pin);
      await writeVault(encrypted);
    })
    .catch(e => toast(e.message || 'Ошибка сохранения локального хранилища'));
  return vaultWritePromise;
}

function syncCloudNow() {
  if (!data || !cloudUser) return Promise.resolve();
  const snapshot = structuredClone(data);
  cloudSyncPromise = cloudSyncPromise
    .catch(() => {})
    .then(async () => {
      isSyncingCloud = true;
      try {
        await pushCloudData(supabase, snapshot);
      } finally {
        isSyncingCloud = false;
      }
    })
    .catch(err => toast(err.message || 'Ошибка синхронизации с облаком'));
  return cloudSyncPromise;
}

async function flushPendingPersistence(timeoutMs = 1500) {
  await Promise.race([
    Promise.all([vaultWritePromise, cloudSyncPromise]),
    new Promise(resolve => setTimeout(resolve, timeoutMs))
  ]);
}

async function pullCloudChanges(silent = true) {
  if (!data || !cloudUser || isPullingCloud || isSyncingCloud || isAuthenticating || isSigningOut) return false;
  if (modalStack.length > 0) return false;
  if (Date.now() - lastLocalSaveAt < 10000) return false;

  isPullingCloud = true;
  try {
    const beforeIso = data?.settings?.updatedAt || '';
    const merged = await pullCloudData(supabase, data);
    if (!merged) return false;

    const nextData = normalizeStateData(merged);
    const afterIso = nextData?.settings?.updatedAt || '';
    const changed = JSON.stringify(nextData) !== JSON.stringify(data);

    if (changed) {
      data = nextData;
      if (!data.settings.updatedAt) {
        data.settings.updatedAt = afterIso || beforeIso || new Date().toISOString();
      }
      if (password) {
        await writeVaultQueued(structuredClone(data), password);
      }
      render();
      if (!silent) toast('Данные обновлены из облака');
      return true;
    }
    return false;
  } catch (err) {
    if (!silent) toast(err.message || 'Не удалось обновить данные из облака');
    return false;
  } finally {
    isPullingCloud = false;
  }
}

function save() {
  if (!data) return;
  data = normalizeStateData(data);
  data.settings.updatedAt = new Date().toISOString();
  lastLocalSaveAt = Date.now();
  if (password) {
    writeVaultQueued(structuredClone(data), password);
  }
  syncCloudNow();
}

function log(accountId, type, before, after, comment = '') {
  data.history.unshift({
    id: uid(),
    accountId,
    date: today(),
    type,
    amountBefore: before,
    amountAfter: after,
    comment,
    snapshot: structuredClone(data.accounts.find(a => a.id === accountId) || {}),
    createdAt: new Date().toISOString()
  });
}

function persist() {
  save();
  render();
}

function getProfileInfo() {
  const rawName = String(data?.settings?.profile?.name || '').trim();
  const displayName = rawName || (cloudUser?.email ? cloudUser.email.split('@')[0] : 'Профиль');
  const initialSource = rawName || cloudUser?.email || 'П';
  const firstChar = Array.from(initialSource)[0]?.toUpperCase() || 'П';
  const color = data?.settings?.profile?.color || '#2563eb';
  return {
    rawName,
    displayName,
    initial: firstChar,
    color
  };
}

async function handleCloudSignOut() {
  if (isSigningOut) return;
  isSigningOut = true;
  try {
    if (data && cloudUser) {
      await flushPendingPersistence(1500);
    }
    await signOutCloud(supabase);
    cloudUser = null;
    data = null;
    modalStack = [];
    setSessionPin('');
    toast('Вы вышли из аккаунта');
    await setup();
  } catch (err) {
    toast(err.message || 'Не удалось выйти из аккаунта');
  } finally {
    isSigningOut = false;
  }
}

function bankName(id) {
  return data.banks.find(b => b.id === id)?.name || 'Без банка';
}

function ownerName(id) {
  const owners = data?.owners || [];
  return owners.find(o => o.id === id)?.name || owners[0]?.name || 'Без владельца';
}

function activeTaxLimit(year = new Date().getFullYear()) {
  const raw = Number(data?.settings?.taxLimit);
  const custom = raw === 150000000 ? 0 : raw;
  return getAnnualTaxLimit(year, custom);
}

function accountCalc(a) {
  return calculateAccount(a, data.transactions);
}

function activeAccounts() {
  return data.accounts.filter(a => a.status === 'active');
}

function generateAccountMeta(type, bankId, endDate, rate, ownerId = '') {
  const typeLabel = TYPE_NAMES[type] || 'Вклад';
  const bank = data.banks.find(b => b.id === bankId);
  const owner = (data.owners || []).find(o => o.id === ownerId);
  const name = bank ? `${typeLabel} · ${bank.name}` : typeLabel;

  const tags = [typeLabel.toLowerCase()];
  if (owner?.name) tags.push(owner.name.toLowerCase());
  if (bank?.name) tags.push(bank.name.toLowerCase());
  if (endDate) tags.push(endDate.slice(0, 4));
  if (Number(rate) >= 18) tags.push('высокая ставка');

  return {
    name,
    tags: [...new Set(tags)].join(', ')
  };
}

function markCalendarOutdated(accountId) {
  for (const e of data.calendarEvents.filter(x => x.accountId === accountId && x.status === 'active')) {
    const a = data.accounts.find(x => x.id === accountId),
      date = e.type === 'end_date' ? a?.endDate : a?.nextInterestDate;
    if (date !== e.date) e.status = 'outdated';
  }
}

function openModal(title, body, submitLabel = 'Сохранить', onRestore = null) {
  const html = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal" id="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-handle" id="modal-handle" aria-hidden="true"><span></span></div>
        <div class="modal-header">
          <h2>${title}</h2>
          <button type="button" class="modal-close-x" data-action="close-modal" aria-label="Закрыть">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <form id="modal-form">
          ${body}
          <div class="modal-actions">
            <button type="button" data-action="close-modal">${modalStack.length > 0 ? 'Назад' : 'Отмена'}</button>
            <button type="submit" class="primary">${submitLabel}</button>
          </div>
        </form>
      </div>
    </div>
  `;
  modalStack.push({ html, onRestore });
  render();
}

function replaceTopModal() {
  modalStack.pop();
}

function closeModal(all = false) {
  if (all) {
    modalStack = [];
    render();
    return;
  }
  modalStack.pop();
  const prev = modalStack[modalStack.length - 1];
  if (prev?.onRestore) {
    modalStack.pop();
    prev.onRestore();
    return;
  }
  render();
}

const modals = createModalController({
  get data() { return data; },
  get supabase() { return supabase; },
  get hideBalances() { return hideBalances; },
  save,
  log,
  render,
  bankName,
  ownerName,
  accountCalc,
  generateAccountMeta,
  markCalendarOutdated,
  openModal,
  closeModal,
  replaceTopModal
});
```[cite: 36, 38]

Если при редактировании человека на вкладе всё ещё остаётся проблема, напишите, происходит ли это сразу после нажатия «Сохранить» в окне счёта или после синхронизации с облаком.
