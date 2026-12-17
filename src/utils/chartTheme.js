// Dark theme for ECharts. Chart options are written with the light palette's
// neutral colours (Tailwind slate / gray, white, black); in dark mode those are
// swapped for the matching CSS variables from index.css. Data colours (techs,
// carriers, status hues) are left alone.
import * as echarts from 'echarts';
import tailwindColors from 'tailwindcss/colors';

const hexToRgb = (hex) => {
  const h = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex;
  return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
};

// "r,g,b" of each light neutral → CSS variable holding its dark counterpart
const NEUTRALS = new Map([
  ['255,255,255', '--c-white'],
  ['0,0,0', '--c-black'],
  ...['slate', 'gray'].flatMap(scale => Object.entries(tailwindColors[scale])
    .map(([step, hex]) => [hexToRgb(hex).join(','), `--c-${scale}-${step}`])),
]);

// Read while the dark theme is on, so the variables hold their dark values
const darkRgb = (cssVar) =>
  getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim().split(/\s+/).join(', ');

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGBA = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i;

/** Dark counterpart of a light neutral colour string, or the string unchanged. */
export function darkColor(value) {
  let rgb, alpha;
  if (HEX.test(value)) rgb = hexToRgb(value.toLowerCase());
  else {
    const m = value.match(RGBA);
    if (!m) return value;
    rgb = [m[1], m[2], m[3]].map(Number);
    alpha = m[4];
  }
  const cssVar = NEUTRALS.get(rgb.join(','));
  if (!cssVar) return value;
  const c = darkRgb(cssVar);
  return alpha === undefined ? `rgb(${c})` : `rgba(${c}, ${alpha})`;
}

const isNumberRow = (a) => typeof a[0] === 'number' || (Array.isArray(a[0]) && typeof a[0][0] === 'number');

/** Copy of an ECharts option with light neutrals swapped for dark ones. */
export function darkOption(value) {
  if (typeof value === 'string') return darkColor(value);
  if (Array.isArray(value)) return value.length && isNumberRow(value) ? value : value.map(darkOption);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out = {};
    for (const k in value) out[k] = darkOption(value[k]);
    return out;
  }
  return value;
}

export const DARK_THEME = 'tempo-dark';
let registered = false;

/** Registers the dark ECharts theme (defaults for anything an option leaves unset). */
export function ensureDarkTheme() {
  if (registered) return;
  registered = true;
  const text = `rgb(${darkRgb('--c-slate-700')})`;
  const muted = `rgb(${darkRgb('--c-slate-500')})`;
  const line = `rgb(${darkRgb('--c-slate-300')})`;
  const grid = `rgb(${darkRgb('--c-slate-200')})`;
  const axis = {
    axisLine: { lineStyle: { color: line } },
    axisTick: { lineStyle: { color: line } },
    axisLabel: { color: muted },
    splitLine: { lineStyle: { color: grid } },
    nameTextStyle: { color: muted },
  };
  echarts.registerTheme(DARK_THEME, {
    backgroundColor: 'transparent',
    textStyle: { color: text },
    title: { textStyle: { color: text }, subtextStyle: { color: muted } },
    legend: { textStyle: { color: text }, inactiveColor: line, pageTextStyle: { color: muted } },
    tooltip: {
      backgroundColor: `rgb(${darkRgb('--c-white')})`,
      borderColor: line,
      textStyle: { color: text },
    },
    categoryAxis: axis,
    valueAxis: axis,
    timeAxis: axis,
    logAxis: axis,
    dataZoom: { textStyle: { color: muted }, borderColor: line },
  });
}
