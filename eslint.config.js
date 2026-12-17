import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import tailwindColors from 'tailwindcss/colors.js'

// Tailwind slate / gray written as hex in JSX styles or SVG fill/stroke don't
// follow the dark theme — use classes or rgb(var(--c-…)). White is left out:
// white text on a coloured fill is meant to stay white.
const NEUTRAL_HEX = ['slate', 'gray'].flatMap(s => Object.values(tailwindColors[s]))
  .map(h => h.slice(1)).join('|')
const NEUTRAL_MSG = 'Light neutral colour does not follow the dark theme; use a Tailwind class or rgb(var(--c-…)) (see CLAUDE.md, Theming).'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    },
  },
  {
    files: ['src/components/**/*.jsx'],
    // Paper figures and illustrations are drawn light on purpose
    ignores: ['src/components/results/spores/**', 'src/components/**/*Illustration*.jsx', 'src/components/illustrations/**'],
    rules: {
      'no-restricted-syntax': ['warn',
        { selector: `JSXAttribute[name.name='style'] Literal[value=/#(${NEUTRAL_HEX})(?![0-9a-f])/i]`, message: NEUTRAL_MSG },
        { selector: `JSXAttribute[name.name=/^(fill|stroke)$/] > Literal[value=/^#(${NEUTRAL_HEX})$/i]`, message: NEUTRAL_MSG },
      ],
    },
  },
])
