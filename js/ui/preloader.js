// js/ui/preloader.js
import { appLogoSVG } from './components.js';
import { esc } from '../core/utils.js';

const PRELOADER_ID = 'app-preloader';
const STYLE_ID = 'app-preloader-style';
const HIDE_DURATION_MS = 280;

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
    gap: 16px;
    padding: 24px env(safe-area-inset-right) calc(24px + env(safe-area-inset-bottom)) env(safe-area-inset-left);
    background-color: var(--bg, #f2f3f7);
    background-image:
      radial-gradient(760px 460px at 22% 18%, var(--bg-glow-1, rgba(37, 132, 244, 0.11)), transparent 65%),
      radial-gradient(680px 420px at 80% 82%, var(--bg-glow-2, rgba(22, 163, 74, 0.07)), transparent 65%);
    color: var(--text, #0b0d12);
    opacity: 1;
    visibility: visible;
    transform: scale(1);
    transition:
      opacity ${HIDE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
      transform ${HIDE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
      visibility ${HIDE_DURATION_MS}ms ease;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
    -webkit-user-select: none;
  }

  #${PRELOADER_ID}.is-hidden {
    opacity: 0;
    visibility: hidden;
    transform: scale(1.02);
    pointer-events: none;
  }

  .pl-box {
    position: relative;
    width: 92px;
    height: 92px;
    display: grid;
    place-items: center;
    flex: none;
  }

  .pl-glow {
    position: absolute;
    inset: 10px;
    border-radius: 24px;
    background: var(--accent, #2584f4);
    opacity: 0.16;
    filter: blur(18px);
    animation: plPulse 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    pointer-events: none;
  }

  .pl-svg-ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
    animation: plSpin 1.15s linear infinite;
  }

  .pl-svg-ring .pl-ring-track {
    fill: none;
    stroke: var(--border, rgba(15, 23, 42, 0.08));
    stroke-width: 2.5;
  }

  .pl-svg-ring .pl-ring-arc {
    fill: none;
    stroke: var(--accent, #2584f4);
    stroke-width: 2.75;
    stroke-linecap: round;
    stroke-dasharray: 58 210;
    animation: plDash 1.55s cubic-bezier(0.22, 1, 0.36, 1) infinite;
  }

  .pl-logo {
    position: relative;
    z-index: 1;
    width: 64px;
    height: 64px;
    border-radius: 20px;
    overflow: hidden;
    background: var(--glass, rgba(255, 255, 255, 0.78));
    border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.65));
    backdrop-filter: blur(18px) saturate(160%);
    -webkit-backdrop-filter: blur(18px) saturate(160%);
    box-shadow:
      0 10px 28px rgba(15, 23, 42, 0.16),
      inset 0 1px 0 rgba(255, 255, 255, 0.35);
    animation: plBreathe 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
  }

  .pl-logo svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .pl-text {
    font-size: 14px;
    font-weight: 600;
    color: var(--muted, #6e7382);
    letter-spacing: -0.015em;
    text-align: center;
    max-width: min(320px, 85vw);
    overflow-wrap: anywhere;
  }

  @keyframes plSpin {
    to {
      transform: rotate(270deg);
    }
  }

  @keyframes plDash {
    0% {
      stroke-dasharray: 28 240;
      stroke-dashoffset: 0;
    }
    50% {
      stroke-dasharray: 104 164;
      stroke-dashoffset: -42;
    }
    100% {
      stroke-dasharray: 28 240;
      stroke-dashoffset: -192;
    }
  }

  @keyframes plBreathe {
    0%, 100% {
      transform: scale(1);
    }
    50% {
      transform: scale(1.035);
    }
  }

  @keyframes plPulse {
    0%, 100% {
      opacity: 0.14;
      transform: scale(0.95);
    }
    50% {
      opacity: 0.24;
      transform: scale(1.06);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    #${PRELOADER_ID} {
      transition-duration: 0.01ms !important;
      transform: none !important;
    }
    .pl-svg-ring,
    .pl-svg-ring .pl-ring-arc,
    .pl-logo,
    .pl-glow {
      animation: none !important;
    }
    .pl-svg-ring .pl-ring-arc {
      stroke-dasharray: 76 192;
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
  const cleanText = String(text ?? '').trim();
  return `
    <div class="pl-box" aria-hidden="true">
      <div class="pl-glow"></div>
      <svg class="pl-svg-ring" viewBox="0 0 92 92">
        <circle class="pl-ring-track" cx="46" cy="46" r="42" />
        <circle class="pl-ring-arc" cx="46" cy="46" r="42" />
      </svg>
      <div class="pl-logo">${appLogoSVG}</div>
    </div>
    ${cleanText ? `<div class="pl-text">${esc(cleanText)}</div>` : ''}
  `;
}

export function showPreloader(text = '') {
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
    // Базовое центрирование сразу до применения правил из <style>
    el.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;';
    el.innerHTML = buildMarkup(text);
    (document.body || document.documentElement).appendChild(el);
  } else {
    el.innerHTML = buildMarkup(text);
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
