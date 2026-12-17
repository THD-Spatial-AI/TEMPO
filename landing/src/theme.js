import { useSyncExternalStore } from 'react'

// Light / dark: the visitor's choice (localStorage) or else the system setting.
// index.html applies it before the first paint; this keeps it in sync.
const KEY = 'tempo-theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')

function stored() {
  try { return localStorage.getItem(KEY) } catch { return null }
}

function apply(dark) {
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.classList.toggle('light', !dark)
}

media.addEventListener('change', (e) => { if (!stored()) apply(e.matches) })

export const isDark = () => document.documentElement.classList.contains('dark')

export function toggleTheme() {
  const dark = !isDark()
  apply(dark)
  try { localStorage.setItem(KEY, dark ? 'dark' : 'light') } catch { /* private mode */ }
}

function subscribe(cb) {
  const obs = new MutationObserver(cb)
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => obs.disconnect()
}

export function useIsDark() {
  return useSyncExternalStore(subscribe, isDark, () => false)
}
