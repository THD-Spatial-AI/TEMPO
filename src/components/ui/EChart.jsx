// echarts-for-react with the app theme: in dark mode the option's light
// neutrals are swapped for dark ones and the dark ECharts theme fills in
// defaults. Drop-in replacement — same props, same ref (getEchartsInstance).
import { forwardRef, useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import { useIsDark } from '../../services/theme';
import { darkOption, ensureDarkTheme, DARK_THEME } from '../../utils/chartTheme';

const EChart = forwardRef(function EChart({ option, theme, ...props }, ref) {
  const dark = useIsDark();
  if (dark) ensureDarkTheme();
  const themed = useMemo(() => (dark && option ? darkOption(option) : option), [dark, option]);
  return <ReactECharts ref={ref} option={themed} theme={theme ?? (dark ? DARK_THEME : undefined)} {...props} />;
});

export default EChart;
