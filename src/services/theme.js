// Applies the Light / Dark / System preference (appSettings `theme`) by
// toggling `dark` on <html>. index.html runs the same check inline before
// React mounts so the first paint already has the right theme.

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
