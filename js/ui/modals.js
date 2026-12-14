<<<<<<< HEAD
import { formatMoney, formatDate, ASV_INSURANCE_LIMIT } from '../core/calculations.js';
import {
  $, $$, uid, today, esc, safeUrl, toast, TYPE_NAMES,
  formatNormalizedDisplay, parseNormalizedNumber, normalizeRateString,
  formatTermText
} from '../core/utils.js';
import { accountCardItem } from './views.js';

export function createModalController(ctx) {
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

  function openAccountForm(id, presetBankId = '') {
    const { data, save, log, closeModal, accountCalc, generateAccountMeta, markCalendarOutdated } = ctx;
    const a = data.accounts.find(x => x.id === id) || {};
    const edit = !!id;
    const defaultType = a.type || 'deposit';
    const defaultBankId = a.bankId || presetBankId || (data.banks[0]?.id || '');
    const defaultRate = Number(a.rate ?? 16);
    const initialMeta = generateAccountMeta(defaultType, defaultBankId, a.endDate || '', defaultRate);
    const initialAmountFormatted = edit ? formatNormalizedDisplay(String(a.initialAmount / 100)) : '';

    const wheelRates = Array.from({ length: 301 }, (_, i) => (i / 10).toFixed(1));

    const body = `<div class="form-grid">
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
    const endDateInput = $('#end-date-input');

    let nameTouched = edit;
    let tagsTouched = edit;

    nameInput.addEventListener('input', () => { nameTouched = true; });
    tagsInput.addEventListener('input', () => { tagsTouched = true; });

    const syncAutoMeta = () => {
      const meta = generateAccountMeta(typeSelect.value, bankSelect.value, endDateInput.value, normalizeRateString(rateInput.value));
      if (!nameTouched) nameInput.value = meta.name;
      if (!tagsTouched) tagsInput.value = meta.tags;
    };

    typeSelect.addEventListener('change', syncAutoMeta);
    bankSelect.addEventListener('change', syncAutoMeta);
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
        url = safeUrl(rawUrl);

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
        log(id, 'edit', before, accountCalc(obj).principalBalance, 'Изменены параметры счёта');
        markCalendarOutdated(id);
      } else {
        data.accounts.push(obj);
        log(obj.id, 'create', 0, obj.initialAmount, 'Создан счёт');
      }
      save();
      closeModal();
      toast('Счёт сохранён');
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
        a.rate = v;
        a.rateHistory ??= [];
        a.rateHistory.push({ date, rate: v });
        log(id, 'rate', a.rateHistory.at(-2)?.rate || 0, v, comment || 'Изменена ставка');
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
    };
  }

  function openDetailView(id) {
    const { data, accountCalc, bankName, closeModal } = ctx;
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
      <p><b>${esc(bankName(a.bankId))}</b> · ${esc(TYPE_NAMES[a.type] || a.type)} · ${Number(a.rate).toFixed(2)}% годовых (эфф. ${c.effectiveRate.toFixed(2)}%)</p>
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
    const { data, hideBalances, bankName, closeModal } = ctx;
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
          <b>${esc(accName)}</b> · ${esc(bankName(bId))}<br>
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
    const { data, hideBalances, accountCalc } = ctx;
    const b = data.banks.find(x => x.id === bankId);
    if (!b) return;

    const mask = str => (hideBalances ? '••••••' : str);
    const bankAccs = data.accounts
      .filter(a => a.bankId === bankId)
      .sort((a, b) => accountCalc(b).principalBalance - accountCalc(a).principalBalance);

    const rubActive = bankAccs.filter(a => a.status === 'active' && a.currency === 'RUB');
    const rubTotal = rubActive.reduce((s, a) => s + accountCalc(a).principalBalance, 0);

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
            <span class="muted small">Лимит АСВ 1,4 млн ₽</span>
            <b style="font-size:15px">${mask(formatMoney(ASV_INSURANCE_LIMIT, 'RUB'))}</b>
          </div>
          <div class="progress" style="height:7px;margin:8px 0">
            <span style="width:${asvPct}%;background:${asvColor}"></span>
          </div>
          <div class="row-between small" style="margin-bottom:0">
            <span class="muted">${asvLeft >= 0 ? 'Свободно по АСВ' : 'Превышение лимита АСВ'}</span>
            <span class="${asvLeft < 0 ? 'negative' : 'positive'}">
              ${asvLeft >= 0
                ? mask(formatMoney(asvLeft, 'RUB'))
                : `+${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
            </span>
          </div>
        </div>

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
    openBankForm,
    openAccountForm,
    openTransactionForm,
    openDetailView,
    openHistoryDetailView,
    openBankAccountsModal
  };
=======
import { formatMoney, formatDate, ASV_INSURANCE_LIMIT } from '../core/calculations.js';
import {
  $, $$, uid, today, esc, safeUrl, toast, TYPE_NAMES,
  formatNormalizedDisplay, parseNormalizedNumber, normalizeRateString,
  formatTermText
} from '../core/utils.js';
import { accountCardItem } from './views.js';

export function createModalController(ctx) {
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

  function openAccountForm(id, presetBankId = '') {
    const { data, save, log, closeModal, accountCalc, generateAccountMeta, markCalendarOutdated } = ctx;
    const a = data.accounts.find(x => x.id === id) || {};
    const edit = !!id;
    const defaultType = a.type || 'deposit';
    const defaultBankId = a.bankId || presetBankId || (data.banks[0]?.id || '');
    const defaultRate = Number(a.rate ?? 16);
    const initialMeta = generateAccountMeta(defaultType, defaultBankId, a.endDate || '', defaultRate);
    const initialAmountFormatted = edit ? formatNormalizedDisplay(String(a.initialAmount / 100)) : '';

    const wheelRates = Array.from({ length: 301 }, (_, i) => (i / 10).toFixed(1));

    const body = `<div class="form-grid">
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
    const endDateInput = $('#end-date-input');

    let nameTouched = edit;
    let tagsTouched = edit;

    nameInput.addEventListener('input', () => { nameTouched = true; });
    tagsInput.addEventListener('input', () => { tagsTouched = true; });

    const syncAutoMeta = () => {
      const meta = generateAccountMeta(typeSelect.value, bankSelect.value, endDateInput.value, normalizeRateString(rateInput.value));
      if (!nameTouched) nameInput.value = meta.name;
      if (!tagsTouched) tagsInput.value = meta.tags;
    };

    typeSelect.addEventListener('change', syncAutoMeta);
    bankSelect.addEventListener('change', syncAutoMeta);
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
        url = safeUrl(rawUrl);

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
        log(id, 'edit', before, accountCalc(obj).principalBalance, 'Изменены параметры счёта');
        markCalendarOutdated(id);
      } else {
        data.accounts.push(obj);
        log(obj.id, 'create', 0, obj.initialAmount, 'Создан счёт');
      }
      save();
      closeModal();
      toast('Счёт сохранён');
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
        a.rate = v;
        a.rateHistory ??= [];
        a.rateHistory.push({ date, rate: v });
        log(id, 'rate', a.rateHistory.at(-2)?.rate || 0, v, comment || 'Изменена ставка');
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
    };
  }

  function openDetailView(id) {
    const { data, accountCalc, bankName, closeModal } = ctx;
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
      <p><b>${esc(bankName(a.bankId))}</b> · ${esc(TYPE_NAMES[a.type] || a.type)} · ${Number(a.rate).toFixed(2)}% годовых (эфф. ${c.effectiveRate.toFixed(2)}%)</p>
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
    const { data, hideBalances, bankName, closeModal } = ctx;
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
          <b>${esc(accName)}</b> · ${esc(bankName(bId))}<br>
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
    const { data, hideBalances, accountCalc } = ctx;
    const b = data.banks.find(x => x.id === bankId);
    if (!b) return;

    const mask = str => (hideBalances ? '••••••' : str);
    const bankAccs = data.accounts
      .filter(a => a.bankId === bankId)
      .sort((a, b) => accountCalc(b).principalBalance - accountCalc(a).principalBalance);

    const rubActive = bankAccs.filter(a => a.status === 'active' && a.currency === 'RUB');
    const rubTotal = rubActive.reduce((s, a) => s + accountCalc(a).principalBalance, 0);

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
            <span class="muted small">Лимит АСВ 1,4 млн ₽</span>
            <b style="font-size:15px">${mask(formatMoney(ASV_INSURANCE_LIMIT, 'RUB'))}</b>
          </div>
          <div class="progress" style="height:7px;margin:8px 0">
            <span style="width:${asvPct}%;background:${asvColor}"></span>
          </div>
          <div class="row-between small" style="margin-bottom:0">
            <span class="muted">${asvLeft >= 0 ? 'Свободно по АСВ' : 'Превышение лимита АСВ'}</span>
            <span class="${asvLeft < 0 ? 'negative' : 'positive'}">
              ${asvLeft >= 0
                ? mask(formatMoney(asvLeft, 'RUB'))
                : `+${mask(formatMoney(Math.abs(asvLeft), 'RUB'))}`}
            </span>
          </div>
        </div>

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
    openBankForm,
    openAccountForm,
    openTransactionForm,
    openDetailView,
    openHistoryDetailView,
    openBankAccountsModal
  };
>>>>>>> ed7b04975f5548e3adba6dc3ddb9de0b1d08e663
}