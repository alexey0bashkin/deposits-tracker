// js/ui/preloader.js
import { appLogoSVG } from './components.js';
import { esc } from '../core/utils.js';

const PRELOADER_ID = 'app-preloader';
const STYLE_ID = 'app-preloader-style';
const HIDE_DURATION_MS = 260;

let hideTimeoutId = null;

const styles = `
  #${PRELOADER_ID} {
    position: fixed;
    inset: 0;
    z-index: 9999;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    background: var(--bg, #efeff4);
    color: var(--text, #000000);
    opacity: 1;
    visibility: visible;
    transition: opacity ${HIDE_DURATION_MS}ms ease, visibility ${HIDE_DURATION_MS}ms ease;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
  }

  #${PRELOADER_ID}.is-hidden {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }

  .pl-box {
    position: relative;
    width: 84px;
    height: 84px;
    display: grid;
    place-items: center;
  }

  .pl-svg-ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
    animation: plSpin 1.05s linear infinite;
  }

  .pl-svg-ring circle {
    fill: none;
    stroke: var(--accent, #2563eb);
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-dasharray: 56 180;
    animation: plDash 1.5s ease-in-out infinite;
  }

  .pl-logo {
    position: relative;
    z-index: 1;
    width: 60px;
    height: 60px;
    border-radius: 18px;
    overflow: hidden;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
    animation: plBreathe 2.2s ease-in-out infinite;
  }

  .pl-logo svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .pl-text {
    font-size: 14px;
    font-weight: 500;
    color: var(--muted, #8e8e93);
    letter-spacing: -0.01em;
  }

  @keyframes plSpin {
    to {
      transform: rotate(270deg);
    }
  }

  @keyframes plDash {
    0% {
      stroke-dasharray: 28 208;
      stroke-dashoffset: 0;
    }
    50% {
      stroke-dasharray: 96 140;
      stroke-dashoffset: -36;
    }
    100% {
      stroke-dasharray: 28 208;
      stroke-dashoffset: -168;
    }
  }

  @keyframes plBreathe {
    0%, 100% {
      transform: scale(1);
    }
    50% {
      transform: scale(1.03);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    #${PRELOADER_ID} {
      transition-duration: 0.01ms !important;
    }
    .pl-svg-ring,
    .pl-svg-ring circle,
    .pl-logo {
      animation: none !important;
    }
    .pl-svg-ring circle {
      stroke-dasharray: 72 164;
    }
  }
`;

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = styles;
  document.head.appendChild(style);
}

function buildMarkup(text) {
  return `
    <div class="pl-box" aria-hidden="true">
      <svg class="pl-svg-ring" viewBox="0 0 84 84">
        <circle cx="42" cy="42" r="38" />
      </svg>
      <div class="pl-logo">${appLogoSVG}</div>
    </div>
    <div class="pl-text">${esc(String(text || 'Загрузка'))}</div>
  `;
}

export function showPreloader(text = 'Загрузка') {
  injectStyles();

  if (hideTimeoutId !== null) {
    clearTimeout(hideTimeoutId);
    hideTimeoutId = null;
  }

  let el = document.getElementById(PRELOADER_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = PRELOADER_ID;
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = buildMarkup(text);
    (document.body || document.documentElement).appendChild(el);
  } else {
    const textEl = el.querySelector('.pl-text');
    if (textEl) textEl.textContent = String(text || 'Загрузка');
    el.classList.remove('is-hidden');
  }
}

export function hidePreloader() {
  const el = document.getElementById(PRELOADER_ID);
  if (!el) return;

  el.classList.add('is-hidden');

  if (hideTimeoutId !== null) {
    clearTimeout(hideTimeoutId);
  }

  hideTimeoutId = setTimeout(() => {
    hideTimeoutId = null;
    const current = document.getElementById(PRELOADER_ID);
    if (current && current.classList.contains('is-hidden')) {
      current.remove();
    }
  }, HIDE_DURATION_MS + 20);
}
