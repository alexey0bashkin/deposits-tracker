<<<<<<< HEAD
import { $, $$, esc } from '../core/utils.js';

export const appLogoSVG = `
  <svg viewBox="0 0 64 64" width="100%" height="100%" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="capGrad" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#3b82f6"/>
        <stop offset="55%" stop-color="#1d4ed8"/>
        <stop offset="100%" stop-color="#1e3a8a"/>
      </linearGradient>
      <linearGradient id="capGlow" x1="48" y1="8" x2="20" y2="44" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="16" fill="url(#capGrad)"/>
    <circle cx="48" cy="14" r="22" fill="url(#capGlow)"/>
    <rect x="15" y="36" width="7" height="13" rx="3.5" fill="#ffffff" fill-opacity="0.45"/>
    <rect x="26" y="29" width="7" height="20" rx="3.5" fill="#ffffff" fill-opacity="0.72"/>
    <rect x="37" y="21" width="7" height="28" rx="3.5" fill="#ffffff"/>
    <path d="M16 28L28.5 21L38 23L48 14" stroke="#4ade80" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="48" cy="14" r="4.5" fill="#22c55e" stroke="#ffffff" stroke-width="2"/>
  </svg>
`;

export const navIcons = {
  dashboard: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5.5v-5.5h3V20H19V9.5"/></svg>`,
  accounts: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18"/><path d="M7 15h4"/></svg>`,
  banks: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18L12 4 3 10Z"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 18h18"/></svg>`,
  history: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 9h18"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.42 1.15H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`
};

export const navItems = [
  ['dashboard', navIcons.dashboard, 'Обзор'],
  ['accounts', navIcons.accounts, 'Счета'],
  ['banks', navIcons.banks, 'Банки'],
  ['history', navIcons.history, 'История'],
  ['calendar', navIcons.calendar, 'Календарь'],
  ['settings', navIcons.settings, 'Настройки']
];

const KEYPAD_KEYS = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']
];

export function renderKeypadHTML({ showBio = false } = {}) {
  const bioBtn = showBio
    ? `<button type="button" class="pin-key fn bio" data-pin-bio aria-label="Face ID" title="Войти по Face ID">
         <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
           <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
           <path d="M9 9v1.5M15 9v1.5M12 9v3.5h-1M9 15.5c.8.8 1.9 1.2 3 1.2s2.2-.4 3-1.2"/>
         </svg>
       </button>`
    : `<div class="pin-key empty"></div>`;

  return `
    <div class="pin-keypad">
      ${KEYPAD_KEYS.map(([d, sub]) => `
        <button type="button" class="pin-key" data-pin-digit="${d}">
          <span>${d}</span>
          ${sub ? `<sub>${sub}</sub>` : ''}
        </button>
      `).join('')}
      ${bioBtn}
      <button type="button" class="pin-key" data-pin-digit="0"><span>0</span></button>
      <button type="button" class="pin-key fn" data-pin-del aria-label="Стереть">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"/>
          <path d="m18 9-6 6M12 9l6 6"/>
        </svg>
      </button>
    </div>
  `;
}

export function closeAllDropdowns() {
  $$('.tg-select.open').forEach(el => el.classList.remove('open', 'drop-up'));
}

export function enhanceSelects() {
  $$('select').forEach(sel => {
    if (sel.dataset.tgEnhanced) return;
    sel.dataset.tgEnhanced = '1';

    const options = [...sel.options].map(opt => ({
      value: opt.value,
      label: opt.textContent,
      selected: opt.selected
    }));
    let selectedIndex = Math.max(0, options.findIndex(o => o.selected));

    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    if (sel.id) hidden.id = sel.id;
    if (sel.name) hidden.name = sel.name;
    hidden.value = options[selectedIndex]?.value ?? '';

    const wrap = document.createElement('div');
    wrap.className = 'tg-select';
    if (sel.closest('.toolbar')) wrap.classList.add('in-toolbar');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'tg-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');

    const menu = document.createElement('div');
    menu.className = 'tg-select-menu';
    menu.setAttribute('role', 'listbox');

    const sync = () => {
      const current = options[selectedIndex] || options[0];
      hidden.value = current ? current.value : '';
      trigger.innerHTML = `
        <span class="tg-select-val">${esc(current ? current.label : '')}</span>
        <svg class="tg-select-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7.5 5 5 5-5"/></svg>
      `;
      menu.innerHTML = options.map((opt, idx) => `
        <button type="button" role="option" class="tg-select-opt ${idx === selectedIndex ? 'selected' : ''}" data-idx="${idx}">
          <span>${esc(opt.label)}</span>
          <svg class="tg-select-check" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>
        </button>
      `).join('');

      $$('.tg-select-opt', menu).forEach(btn => {
        btn.onclick = e => {
          e.preventDefault();
          e.stopPropagation();
          selectedIndex = Number(btn.dataset.idx);
          sync();
          closeAllDropdowns();
          hidden.dispatchEvent(new Event('change', { bubbles: true }));
        };
      });
    };

    trigger.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      const wasOpen = wrap.classList.contains('open');
      closeAllDropdowns();
      if (!wasOpen) {
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const openUp = spaceBelow < 240 && rect.top > spaceBelow;

        menu.style.position = 'fixed';
        menu.style.left = `${rect.left}px`;
        menu.style.width = `${rect.width}px`;
        menu.style.right = 'auto';
        menu.style.zIndex = '70';

        if (openUp) {
          wrap.classList.add('drop-up');
          menu.style.top = 'auto';
          menu.style.bottom = `${window.innerHeight - rect.top + 6}px`;
        } else {
          wrap.classList.remove('drop-up');
          menu.style.bottom = 'auto';
          menu.style.top = `${rect.bottom + 6}px`;
        }

        wrap.classList.add('open');
      }
    };

    sync();
    wrap.append(hidden, trigger, menu);
    sel.replaceWith(wrap);
  });
}

export function bindModalGestures(onClose) {
  const sheet = $('#modal-sheet');
  const backdrop = $('#modal-backdrop');
  const handle = $('#modal-handle');
  if (!sheet || !backdrop) return;

  let startY = 0;
  let startTime = 0;
  let currentY = 0;
  let dragging = false;

  const canStartDrag = e => {
    if (window.innerWidth > 720) return false;
    if (e.target.closest('input, textarea, select, button, .rate-wheel')) return false;
    if (handle && handle.contains(e.target)) return true;
    if (e.target.closest('.modal-header')) return true;
    return sheet.scrollTop <= 0;
  };

  sheet.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !canStartDrag(e)) return;
    startY = e.touches[0].clientY;
    startTime = Date.now();
    currentY = 0;
    dragging = true;
    sheet.style.transition = 'none';
  }, { passive: true });

  sheet.addEventListener('touchmove', e => {
    if (!dragging) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0) {
      currentY = 0;
      sheet.style.transform = '';
      return;
    }
    currentY = dy;
    if (e.cancelable) e.preventDefault();
    sheet.style.transform = `translateY(${dy}px)`;
    const opacity = Math.max(0.1, 0.48 * (1 - dy / 420));
    backdrop.style.backgroundColor = `rgba(0, 0, 0, ${opacity.toFixed(3)})`;
  }, { passive: false });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = currentY / elapsed;

    if (currentY > 100 || (currentY > 45 && velocity > 0.45)) {
      sheet.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
      backdrop.style.transition = 'background-color 0.22s ease';
      sheet.style.transform = 'translateY(100%)';
      backdrop.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      setTimeout(() => onClose(), 200);
    } else {
      sheet.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
      backdrop.style.transition = 'background-color 0.26s ease';
      sheet.style.transform = '';
      backdrop.style.backgroundColor = '';
    }
    currentY = 0;
  };

  sheet.addEventListener('touchend', endDrag);
  sheet.addEventListener('touchcancel', endDrag);
=======
import { $, $$, esc } from '../core/utils.js';

export const appLogoSVG = `
  <svg viewBox="0 0 64 64" width="100%" height="100%" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="capGrad" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#3b82f6"/>
        <stop offset="55%" stop-color="#1d4ed8"/>
        <stop offset="100%" stop-color="#1e3a8a"/>
      </linearGradient>
      <linearGradient id="capGlow" x1="48" y1="8" x2="20" y2="44" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="16" fill="url(#capGrad)"/>
    <circle cx="48" cy="14" r="22" fill="url(#capGlow)"/>
    <rect x="15" y="36" width="7" height="13" rx="3.5" fill="#ffffff" fill-opacity="0.45"/>
    <rect x="26" y="29" width="7" height="20" rx="3.5" fill="#ffffff" fill-opacity="0.72"/>
    <rect x="37" y="21" width="7" height="28" rx="3.5" fill="#ffffff"/>
    <path d="M16 28L28.5 21L38 23L48 14" stroke="#4ade80" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="48" cy="14" r="4.5" fill="#22c55e" stroke="#ffffff" stroke-width="2"/>
  </svg>
`;

export const navIcons = {
  dashboard: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5.5v-5.5h3V20H19V9.5"/></svg>`,
  accounts: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18"/><path d="M7 15h4"/></svg>`,
  banks: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18L12 4 3 10Z"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 18h18"/></svg>`,
  history: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 9h18"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.42 1.15H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`
};

export const navItems = [
  ['dashboard', navIcons.dashboard, 'Обзор'],
  ['accounts', navIcons.accounts, 'Счета'],
  ['banks', navIcons.banks, 'Банки'],
  ['history', navIcons.history, 'История'],
  ['calendar', navIcons.calendar, 'Календарь'],
  ['settings', navIcons.settings, 'Настройки']
];

const KEYPAD_KEYS = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']
];

export function renderKeypadHTML({ showBio = false } = {}) {
  const bioBtn = showBio
    ? `<button type="button" class="pin-key fn bio" data-pin-bio aria-label="Face ID" title="Войти по Face ID">
         <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
           <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
           <path d="M9 9v1.5M15 9v1.5M12 9v3.5h-1M9 15.5c.8.8 1.9 1.2 3 1.2s2.2-.4 3-1.2"/>
         </svg>
       </button>`
    : `<div class="pin-key empty"></div>`;

  return `
    <div class="pin-keypad">
      ${KEYPAD_KEYS.map(([d, sub]) => `
        <button type="button" class="pin-key" data-pin-digit="${d}">
          <span>${d}</span>
          ${sub ? `<sub>${sub}</sub>` : ''}
        </button>
      `).join('')}
      ${bioBtn}
      <button type="button" class="pin-key" data-pin-digit="0"><span>0</span></button>
      <button type="button" class="pin-key fn" data-pin-del aria-label="Стереть">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"/>
          <path d="m18 9-6 6M12 9l6 6"/>
        </svg>
      </button>
    </div>
  `;
}

export function closeAllDropdowns() {
  $$('.tg-select.open').forEach(el => el.classList.remove('open', 'drop-up'));
}

export function enhanceSelects() {
  $$('select').forEach(sel => {
    if (sel.dataset.tgEnhanced) return;
    sel.dataset.tgEnhanced = '1';

    const options = [...sel.options].map(opt => ({
      value: opt.value,
      label: opt.textContent,
      selected: opt.selected
    }));
    let selectedIndex = Math.max(0, options.findIndex(o => o.selected));

    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    if (sel.id) hidden.id = sel.id;
    if (sel.name) hidden.name = sel.name;
    hidden.value = options[selectedIndex]?.value ?? '';

    const wrap = document.createElement('div');
    wrap.className = 'tg-select';
    if (sel.closest('.toolbar')) wrap.classList.add('in-toolbar');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'tg-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');

    const menu = document.createElement('div');
    menu.className = 'tg-select-menu';
    menu.setAttribute('role', 'listbox');

    const sync = () => {
      const current = options[selectedIndex] || options[0];
      hidden.value = current ? current.value : '';
      trigger.innerHTML = `
        <span class="tg-select-val">${esc(current ? current.label : '')}</span>
        <svg class="tg-select-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7.5 5 5 5-5"/></svg>
      `;
      menu.innerHTML = options.map((opt, idx) => `
        <button type="button" role="option" class="tg-select-opt ${idx === selectedIndex ? 'selected' : ''}" data-idx="${idx}">
          <span>${esc(opt.label)}</span>
          <svg class="tg-select-check" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>
        </button>
      `).join('');

      $$('.tg-select-opt', menu).forEach(btn => {
        btn.onclick = e => {
          e.preventDefault();
          e.stopPropagation();
          selectedIndex = Number(btn.dataset.idx);
          sync();
          closeAllDropdowns();
          hidden.dispatchEvent(new Event('change', { bubbles: true }));
        };
      });
    };

    trigger.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      const wasOpen = wrap.classList.contains('open');
      closeAllDropdowns();
      if (!wasOpen) {
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const openUp = spaceBelow < 240 && rect.top > spaceBelow;

        menu.style.position = 'fixed';
        menu.style.left = `${rect.left}px`;
        menu.style.width = `${rect.width}px`;
        menu.style.right = 'auto';
        menu.style.zIndex = '70';

        if (openUp) {
          wrap.classList.add('drop-up');
          menu.style.top = 'auto';
          menu.style.bottom = `${window.innerHeight - rect.top + 6}px`;
        } else {
          wrap.classList.remove('drop-up');
          menu.style.bottom = 'auto';
          menu.style.top = `${rect.bottom + 6}px`;
        }

        wrap.classList.add('open');
      }
    };

    sync();
    wrap.append(hidden, trigger, menu);
    sel.replaceWith(wrap);
  });
}

export function bindModalGestures(onClose) {
  const sheet = $('#modal-sheet');
  const backdrop = $('#modal-backdrop');
  const handle = $('#modal-handle');
  if (!sheet || !backdrop) return;

  let startY = 0;
  let startTime = 0;
  let currentY = 0;
  let dragging = false;

  const canStartDrag = e => {
    if (window.innerWidth > 720) return false;
    if (e.target.closest('input, textarea, select, button, .rate-wheel')) return false;
    if (handle && handle.contains(e.target)) return true;
    if (e.target.closest('.modal-header')) return true;
    return sheet.scrollTop <= 0;
  };

  sheet.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !canStartDrag(e)) return;
    startY = e.touches[0].clientY;
    startTime = Date.now();
    currentY = 0;
    dragging = true;
    sheet.style.transition = 'none';
  }, { passive: true });

  sheet.addEventListener('touchmove', e => {
    if (!dragging) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0) {
      currentY = 0;
      sheet.style.transform = '';
      return;
    }
    currentY = dy;
    if (e.cancelable) e.preventDefault();
    sheet.style.transform = `translateY(${dy}px)`;
    const opacity = Math.max(0.1, 0.48 * (1 - dy / 420));
    backdrop.style.backgroundColor = `rgba(0, 0, 0, ${opacity.toFixed(3)})`;
  }, { passive: false });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = currentY / elapsed;

    if (currentY > 100 || (currentY > 45 && velocity > 0.45)) {
      sheet.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
      backdrop.style.transition = 'background-color 0.22s ease';
      sheet.style.transform = 'translateY(100%)';
      backdrop.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      setTimeout(() => onClose(), 200);
    } else {
      sheet.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
      backdrop.style.transition = 'background-color 0.26s ease';
      sheet.style.transform = '';
      backdrop.style.backgroundColor = '';
    }
    currentY = 0;
  };

  sheet.addEventListener('touchend', endDrag);
  sheet.addEventListener('touchcancel', endDrag);
>>>>>>> ed7b04975f5548e3adba6dc3ddb9de0b1d08e663
}