export const THEME_STORAGE_KEY = 'atmosphere-theme';
export const THEME_PREFERENCES = ['dark', 'light', 'system'];

export function resolveTheme(preference, systemPrefersDark) {
  if (!THEME_PREFERENCES.includes(preference)) return 'dark';
  return preference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : preference;
}

export function readThemePreference(windowRef) {
  try {
    const preference = windowRef.localStorage.getItem(THEME_STORAGE_KEY);
    return THEME_PREFERENCES.includes(preference) ? preference : 'dark';
  } catch {
    return 'dark';
  }
}

export function initializeTheme(documentRef = document, windowRef = window) {
  const initialPreference = documentRef.documentElement.dataset.themePreference;
  let preference = THEME_PREFERENCES.includes(initialPreference)
    ? initialPreference
    : readThemePreference(windowRef);
  const media = typeof windowRef.matchMedia === 'function'
    ? windowRef.matchMedia('(prefers-color-scheme: dark)')
    : { matches: true };
  const controls = [...documentRef.querySelectorAll('input[name="theme"]')];

  function applyTheme() {
    const resolved = resolveTheme(preference, media.matches);
    documentRef.documentElement.dataset.theme = resolved;
    documentRef.documentElement.style.colorScheme = resolved;
    const themeColor = documentRef.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = resolved === 'dark' ? '#0A111E' : '#F5F7FB';
  }

  controls.forEach((control) => {
    control.checked = control.value === preference;
    control.addEventListener('change', () => {
      if (!control.checked) return;
      try { windowRef.localStorage.setItem(THEME_STORAGE_KEY, control.value); } catch { /* storage may be unavailable */ }
      preference = control.value;
      documentRef.documentElement.dataset.themePreference = preference;
      applyTheme();
    });
  });

  if (typeof media.addEventListener === 'function') media.addEventListener('change', applyTheme);
  else if (typeof media.addListener === 'function') media.addListener(applyTheme);
  applyTheme();
  return { get preference() { return preference; }, applyTheme };
}
