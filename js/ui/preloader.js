// js/ui/preloader.js
import { appLogoSVG } from './components.js';
import { esc } from '../core/utils.js';

const PRELOADER_ID = 'app-preloader';
const STYLE_ID = 'app-preloader-style';
const HIDE_DURATION_MS = 320;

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
    gap: 18px;
    background:
      radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--accent, #3390ec) 12%, transparent), transparent 60%),
      var(--bg, #efeff4);
    color: var(--text, #000000);
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition: opacity ${HIDE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
                visibility ${HIDE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  #${PRELOADER_ID}.is-hidden {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }

  .preloader-stage {
    position: relative;
    width: 92px;
    height: 92px;
    display: grid;
    place-items: center;
  }

  .preloader-ring {
    position: absolute;
    inset: 0;
    border-radius: 28px;
    padding: 2.5px;
    background: conic-gradient(
      from 0deg,
      transparent 0deg 220deg,
      color-mix(in srgb, var(--accent, #3390ec) 35%, transparent) 275deg,
      var(--accent, #3390ec) 360deg
    );
    -webkit-mask:
      linear-gradient(#fff 0 0) content-box,
      linear-gradient(#fff 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    animation: preloaderRingSpin 1.15s linear infinite;
  }

  .preloader-halo {
    position: absolute;
    inset: 8px;
    border-radius: 22px;
    background: color-mix(in srgb, var(--accent, #3390ec) 18%, transparent);
    filter: blur(12px);
    animation: preloaderHaloPulse 2s ease-in-out infinite;
    pointer-events: none;
  }

  .preloader-logo {
    position: relative;
    z-index: 1;
    width: 64px;
    height: 64px;
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 10px 26px rgba(29, 78, 216, 0.28);
    animation: preloaderLogoFloat 2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
  }

  #${PRELOADER_ID}.is-hidden .preloader-logo {
    transform: scale(0.94);
    transition: transform ${HIDE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .preloader-logo svg {
    width: 100%;
    height: 100%;
    display: block;
    border-radius: inherit;
  }

  .preloader-caption {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-size: 14px;
    font-weight: 600;
    color: var(--muted, #8e8e93);
    letter-spacing: -0.01em;
  }

  .preloader-dots {
    display: inline-flex;
    gap: 3px;
    margin-left: 3px;
  }

  .preloader-dots span {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.3;
    animation: preloaderDotWave 1.2s ease-in-out infinite;
  }

  .preloader-dots span:nth-child(2) {
    animation-delay: 0.18s;
  }

  .preloader-dots span:nth-child(3) {
    animation-delay: 0.36s;
  }

  @keyframes preloaderRingSpin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes preloaderLogoFloat {
    0%, 100% {
      transform: translateY(0) scale(1);
    }
    50% {
      transform: translateY(-2px) scale(1.035);
    }
  }

  @keyframes preloaderHaloPulse {
    0%, 100% {
      opacity: 0.55;
      transform: scale(0.96);
    }
    50% {
      opacity: 1;
      transform: scale(1.06);
    }
  }

  @keyframes preloaderDotWave {
    0%, 80%, 100% {
      opacity: 0.28;
      transform: translateY(0);
    }
    40% {
      opacity: 1;
      transform: translateY(-2.5px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    #${PRELOADER_ID},
    .preloader-logo,
    #${PRELOADER_ID}.is-hidden .preloader-logo {
      transition-duration: 0.01ms !important;
    }

    .preloader-ring,
    .preloader-halo,
    .preloader-logo,
    .preloader-dots span {
      animation: none !important;
    }

    .preloader-dots span {
      opacity: 0.7;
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

function renderMarkup(text) {
  const cleanText = String(text ?? '').replace(/[….]+\s*$/, '');
  return `
    <div class="preloader-stage" aria-hidden="true">
      <div class="preloader-halo"></div>
      <div class="preloader-ring"></div>
      <div class="preloader-logo">${appLogoSVG}</div>
    </div>
    <div class="preloader-caption">
      <span>${esc(cleanText)}</span>
      <span class="preloader-dots" aria-hidden="true">
        <span></span><span></span><span></span>
      </span>
    </div>
  `;
}

export function showPreloader(text = 'Загрузка приложения') {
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
    el.innerHTML = renderMarkup(text);
    (document.body || document.documentElement).appendChild(el);
  } else {
    el.innerHTML = renderMarkup(text);
    void el.offsetWidth;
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
    const target = document.getElementById(PRELOADER_ID);
    if (target && target.classList.contains('is-hidden')) {
      target.remove();
    }
  }, HIDE_DURATION_MS + 30);
}