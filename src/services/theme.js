// Applies the Light / Dark / System preference (appSettings `theme`) by
// toggling `dark` on <html>. index.html runs the same check inline before
// React mounts so the first paint already has the right theme.

import { useSyncExternalStore } from 'react';
import { getSetting, SETTINGS_EVENT } from './appSettings';

export function resolveTheme(pref, systemDark) {
  return pref === 'dark' || (pref === 'system' && systemDark) ? 'dark' : 'light';
}

export function initTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let lastPref = null;

  const apply = () => {
    const pref = getSetting('theme');
    document.documentElement.classList.toggle('dark', resolveTheme(pref, media.matches) === 'dark');
    // Native menus, scrollbars and the window background follow the same choice
    if (pref !== lastPref) {
      lastPref = pref;
      window.electronAPI?.setTheme?.(pref);
    }
  };

  apply();
  window.addEventListener(SETTINGS_EVENT, apply);
  media.addEventListener('change', apply);
}

export const isDark = () => document.documentElement.classList.contains('dark');

function subscribe(onChange) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

/** True while the dark theme is on; re-renders the caller when it changes. */
export function useIsDark() {
  return useSyncExternalStore(subscribe, isDark, () => false);
}

/** Runs `fn` with the page in the light theme (figure exports are always light). */
export async function withLightTheme(fn) {
  if (!isDark()) return fn();
  const root = document.documentElement;
  root.classList.remove('dark');
  // Let charts re-render with light colours before they are captured
  await new Promise(r => setTimeout(r, 200));
  try {
    return await fn();
  } finally {
    // The setting may have changed meanwhile; re-resolve instead of blindly restoring
    root.classList.toggle('dark', resolveTheme(getSetting('theme'), window.matchMedia('(prefers-color-scheme: dark)').matches) === 'dark');
  }
}
