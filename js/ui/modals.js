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
  // ─────────────────────────────────────────────────────────────
  // Персистенция: всегда Promise, всегда await, всегда с логом
  // ─────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────
  // Владельцы: не сбрасываем молча, логируем и восстанавливаем
  // ─────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────
  // Форма человека
  // ─────────────────────────────────────────────────────────────
  function openPersonForm(id, onSaved = null) {
    const { data, closeModal } = ctx;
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

  // ─────────────────────────────────────────────────────────────
  // Смена пароля
  // ─────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────
  // Форма банка
  // ─────────────────────────────────────────────────────────────
  function openBankForm(id) {
    const { data, closeModal } = ctx;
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

    $('#modal-form').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const now = new Date().toISOString();
      const rawUrl = String(f.get('url') || '').trim();
      const url = safeUrl(rawUrl);
      if (rawUrl && !url) return toast('Введите корректную ссылку');

      const payload = {
        name: String(f.get('name') || '').trim(),
        color: f.get('color'),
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

  // ─────────────────────────────────────────────────────────────
  // Форма счёта/вклада
  // ─────────────────────────────────────────────────────────────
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
    console.log('[openAccountForm] form wired. formEl =', formEl, 'id =', id, 'edit =', edit, 'owners =', owners.map(o => o.id));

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

      console.log('[openAccountForm] submit. rawOwnerId =', rawOwnerId, 'ownerId =', ownerId, 'validIds =', [...new Set(data.owners.map(o => o.id))]);

      if (!f.get('currency')) return toast('Выберите валюту');
      if (rawUrl && !url) return toast('Введите корректную ссылку');
      if (!(amount > 0)) return toast('Сумма должна быть больше нуля');
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) return toast('Ставка должна быть от 0 до 100%');
      if (end && end < start) return toast('Дата окончания не может быть раньше даты открытия');

      const validIds = new Set(data.owners.map(o => o.id));
      if (!validIds.has(ownerId)) {
        console.warn('[openAccountForm] unknown ownerId on submit:', ownerId);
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
        console.log('[openAccountForm] BEFORE save. ix =', ix, 'data.accounts ids =', data.accounts.map(x => x.id));
        if (ix === -1) {
          console.error('[openAccountForm] account not found, abort. id =', id);
          toast('Счёт не найден — обновите страницу');
          return;
        }
        data.accounts[ix] = obj;
        log(id, 'edit', before, accountCalc(obj).principalBalance, `Изменены параметры счёта (${ownerName(ownerId)})`);
        markCalendarOutdated(id);
        console.log('[openAccountForm] AFTER assign. data.accounts[ix] =', data.accounts[ix]);
      } else {
        data.accounts.push(obj);
        log(obj.id, 'create', 0, obj.initialAmount, `Создан счёт (${ownerName(ownerId)})`);
        console.log('[openAccountForm] AFTER push. data.accounts last =', data.accounts[data.accounts.length - 1]);
      }

      try {
        await persistNow();
      } catch (err) {
        console.error('[openAccountForm] persist failed:', err);
        toast('Не удалось сохранить счёт. Проверьте соединение.');
        return;
      }

      if (edit) {
        const after = data.accounts.find(x => x.id === id);
        console.log('[openAccountForm] AFTER persist. acc =', after);
        if (after && after.ownerId !== ownerId) {
          console.warn('[openAccountForm] ownerId changed after persist!', { wanted: ownerId, got: after.ownerId });
        }
      }

      closeModal();
      toast('Счёт сохранён');
      ctx.render?.();
    };
  }

  // ─────────────────────────────────────────────────────────────
  // Форма транзакции
  // ─────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────
  // Детальный просмотр
  // ─────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────
  // История
  // ─────────────────────────────────────────────────────────────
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

  // ─────────────────────────────────────────────────────────────
  // Модалка банка со счетами
  // ─────────────────────────────────────────────────────────────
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

    // Верхний блок: лимит АСВ на банк = 1,4 млн × количество людей в банке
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
