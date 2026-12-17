import { useState } from 'react';
import { useIsDark } from '../services/theme';

/** Basemap key for a map with a style picker: follows the theme (grey / dark) until the user picks one. */
export function useBasemap() {
  const dark = useIsDark();
  const [picked, setPicked] = useState(null);
  return [picked ?? (dark ? 'dark' : 'grey'), setPicked];
}
