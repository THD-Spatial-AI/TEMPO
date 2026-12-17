import defaultColors from 'tailwindcss/colors';

// Colours the UI uses are CSS variables (src/index.css) so html.dark can swap
// them; opacity modifiers (border-black/10) still work through <alpha-value>.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const scale = (name) => Object.fromEntries(
  [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((s) => [s, v(`${name}-${s}`)])
);
// Status hues keep their mid shades; the pale and deep ends swap in dark
const STATUS_HUES = ['red', 'green', 'blue', 'amber', 'emerald', 'indigo', 'orange', 'sky', 'rose', 'violet', 'purple', 'teal', 'cyan', 'yellow', 'pink'];
const statusScales = Object.fromEntries(STATUS_HUES.map((hue) => [hue, {
  ...defaultColors[hue],
  ...Object.fromEntries([50, 100, 200, 300, 700, 800, 900, 950].map((s) => [s, v(`${hue}-${s}`)])),
}]));
const statusTextScales = Object.fromEntries(STATUS_HUES.map((hue) => [hue, {
  ...statusScales[hue],
  500: v(`${hue}-text-500`),
  600: v(`${hue}-text-600`),
}]));

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Full-height layouts sit below the custom title bar (0px in the browser)
      height: { screen: 'calc(100vh - var(--titlebar-h, 0px))' },
      minHeight: { screen: 'calc(100vh - var(--titlebar-h, 0px))' },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono Variable', 'JetBrains Mono', 'ui-monospace', 'monospace'],
        // Aliases mirrored from landing/tailwind.config.js
        headline: ['Inter Variable', 'Inter', 'sans-serif'],
        body: ['Inter Variable', 'Inter', 'sans-serif'],
        label: ['Inter Variable', 'Inter', 'sans-serif'],
        inter: ['Inter Variable', 'Inter', 'sans-serif'],
      },
      // Focus-ring gap matches the surface instead of a fixed white
      textColor: statusTextScales,
      ringOffsetColor: { DEFAULT: 'rgb(var(--c-white))' },
      colors: {
        white: v('white'),
        black: v('black'),
        // Literal black / white that never flip with the theme
        ink: '#000000',
        paper: '#ffffff',
        // Dimming backdrops behind dialogs stay dark in both themes
        scrim: { DEFAULT: '#000000', slate: '#0f172a', deep: '#020617' },
        slate: scale('slate'),
        gray: scale('gray'),
        ...statusScales,
        // Accent scale remapped to the landing page's black primary:
        // light steps = landing surfaces, accent steps (500+) = black.
        electric: {
          DEFAULT: v('black'),
          50: v('electric-50'),
          100: v('electric-100'),
          200: v('electric-200'),
          300: v('electric-300'),
          400: v('electric-400'),
          500: v('electric-500'),
          600: v('black'),
          700: v('black'),
          800: v('black'),
          900: v('black'),
        },
        // Material-3 tokens copied from landing/tailwind.config.js (design source of truth)
        'surface-tint': '#5e5e5e',
        'surface-bright': '#faf8ff',
        'primary-fixed': '#5e5e5e',
        'on-error-container': '#410002',
        'on-tertiary-fixed': '#ffffff',
        'on-surface': v('on-surface'),
        'inverse-on-surface': '#eef0ff',
        background: v('surface'),
        'secondary-fixed': '#b7c8e1',
        'on-tertiary': '#e2e2e2',
        'surface-dim': '#d2d9f4',
        'on-tertiary-container': '#ffffff',
        'secondary-fixed-dim': '#9cacc5',
        outline: v('outline'),
        'on-tertiary-fixed-variant': '#e2e2e2',
        'on-error': '#ffffff',
        'surface-container': v('surface-container'),
        primary: v('black'),
        'on-secondary-container': '#0b1c30',
        error: '#ba1a1a',
        'primary-container': '#3b3b3b',
        'surface-container-lowest': v('white'),
        'on-secondary-fixed-variant': '#2d3c51',
        'on-background': '#131b2e',
        'surface-container-highest': '#dae2fd',
        'tertiary-container': '#747474',
        'on-secondary-fixed': '#0b1c30',
        surface: v('surface'),
        'tertiary-fixed': '#5e5e5e',
        'secondary-container': '#c5d6f0',
        'on-primary-container': '#ffffff',
        'tertiary-fixed-dim': '#474747',
        tertiary: '#3b3b3b',
        'on-primary': '#e2e2e2',
        'inverse-primary': '#c6c6c6',
        'error-container': '#ffdad6',
        'surface-variant': '#dae2fd',
        'primary-fixed-dim': '#474747',
        'inverse-surface': '#283044',
        secondary: '#505f76',
        'surface-container-low': v('surface-container-low'),
        'on-primary-fixed': '#ffffff',
        'on-secondary': '#ffffff',
        'on-primary-fixed-variant': '#e2e2e2',
        'surface-container-high': '#e2e7ff',
        'outline-variant': v('outline-variant'),
        'on-surface-variant': v('on-surface-variant'),
        foreground: '#131b2e',
        'muted-foreground': '#6b7280',
        solar: {
          DEFAULT: v('gray-500'),
          ...scale('gray'),
        },
        wind: {
          DEFAULT: v('gray-500'),
          ...scale('gray'),
        },
      },
      animation: {
        'fadeIn': 'fadeIn 0.25s ease-in-out',
        'slideUp': 'slideUp 0.25s ease-out',
        'scaleIn': 'scaleIn 0.25s cubic-bezier(0.68, -0.55, 0.265, 1.55)',
        'shimmer': 'shimmer 2s linear infinite',
      },
      // Landing aesthetic is flat: small shadows off; lg/xl/2xl kept for
      // floating menus, modals and map popups so they still separate.
      boxShadow: {
        sm: 'none',
        DEFAULT: 'none',
        md: 'none',
      },
      // Square corners, copied from landing/tailwind.config.js
      borderRadius: {
        DEFAULT: '0px',
        sm: '0px',
        md: '0px',
        lg: '0px',
        xl: '0px',
        '2xl': '0px',
        '3xl': '0px',
        full: '9999px',
      },
    },
  },
  plugins: [],
}
