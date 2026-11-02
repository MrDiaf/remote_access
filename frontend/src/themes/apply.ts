import { type Theme, resolveTheme, themes, NEUTRAL_ID } from './registry';

const THEME_STORAGE = 'ronnyhub.theme';

// Only the URLs are bundled. Each file stays separate, so a browser fetches just the theme in use.
const stylesheets = import.meta.glob('./*.css', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

let activeLink: HTMLLinkElement | null = null;

function savedThemeId(): string | null {
  try {
    return window.localStorage.getItem(THEME_STORAGE);
  } catch {
    return null;
  }
}

export function saveThemeId(id: string) {
  try {
    window.localStorage.setItem(THEME_STORAGE, id);
  } catch {
    // Without storage the choice lasts until the page reloads.
  }
}

function loadStylesheet(href: string): Promise<HTMLLinkElement> {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve(link);
    link.onerror = () => {
      link.remove();
      reject(new Error(`Could not load ${href}`));
    };
    document.head.append(link);
  });
}

function faviconHref({ brand, preview }: Theme): string {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='${preview.primary}'/>` +
    `<text x='16' y='24' font-family='Arial,sans-serif' font-size='22' font-weight='700' text-anchor='middle' fill='${preview.onPrimary}'>${brand[0][0]}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// The old stylesheet stays until the new one has loaded, so switching does not flash the base colors.
export async function applyTheme(theme: Theme): Promise<void> {
  const href = stylesheets[`./${theme.id}.css`];
  const link = href ? await loadStylesheet(href) : null;
  document.documentElement.dataset.theme = theme.id;
  activeLink?.remove();
  activeLink = link;
  document.title = theme.title;
  document.querySelector('link[rel="icon"]')?.setAttribute('href', faviconHref(theme));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.preview.page);
}

export async function applySavedTheme(): Promise<Theme> {
  const theme = resolveTheme(savedThemeId());
  try {
    await applyTheme(theme);
    return theme;
  } catch (err) {
    console.error(err);
    const neutral = themes.find((item) => item.id === NEUTRAL_ID) as Theme;
    await applyTheme(neutral);
    return neutral;
  }
}
