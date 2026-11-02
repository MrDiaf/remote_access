// Plain data and rules only, so `make test` can import this file in Node.

/*
 * Bump this only when a change breaks existing themes: a token is renamed,
 * removed, or changes meaning. Themes with an older `builtFor` then show as
 * "Needs update" and are not loaded, so nothing else has to change. Update only
 * the themes you use, by fixing the CSS file and raising `builtFor`.
 *
 * A new token needs no bump: give it a default in app.css and every theme that
 * does not set it inherits that default.
 */
export const THEME_VERSION = 1;

export type Theme = {
  id: string;
  name: string;
  description: string;
  sfw: boolean;
  builtFor: number;
  // Browser tab and the logo's label for screen readers.
  title: string;
  // Logo words; the second one sits on the logo mark.
  brand: [string, string];
  // Picker swatches, browser bar, and favicon. The stylesheet is not loaded yet when these are needed.
  preview: { page: string; surface: string; primary: string; onPrimary: string };
};

export const NEUTRAL_ID = 'neutral';
const DEFAULT_ID = 'ronnyhub';

export const themes: Theme[] = [
  {
    id: 'ronnyhub',
    name: 'RonnyHub',
    description: 'The orange-and-black joke look.',
    sfw: false,
    builtFor: 1,
    title: 'RonnyHub',
    brand: ['Ronny', 'Hub'],
    preview: { page: '#000000', surface: '#161616', primary: '#ff9000', onPrimary: '#000000' }
  },
  {
    // The base tokens in app.css, so it has no stylesheet and is always current.
    id: NEUTRAL_ID,
    name: 'Neutral',
    description: 'Plain dark look with a neutral name, safe for any screen.',
    sfw: true,
    builtFor: THEME_VERSION,
    title: 'Server Panel',
    brand: ['Server', 'Panel'],
    preview: { page: '#101317', surface: '#181c21', primary: '#6aa5f8', onPrimary: '#08111d' }
  },
  {
    id: 'neutral-light',
    name: 'Neutral Light',
    description: 'Plain light look with a neutral name, safe for any screen.',
    sfw: true,
    builtFor: 1,
    title: 'Server Panel',
    brand: ['Server', 'Panel'],
    preview: { page: '#f4f5f7', surface: '#ffffff', primary: '#1f5fbf', onPrimary: '#ffffff' }
  }
];

export function isCurrent(theme: Theme, version: number = THEME_VERSION): boolean {
  return theme.builtFor === version;
}

/*
 * The theme to show for a browser's saved choice. Anything unusable lands on
 * Neutral, never on the default: a work browser must not turn orange because
 * its saved theme needs an update.
 */
export function resolveTheme(saved: string | null, list: Theme[] = themes, version: number = THEME_VERSION): Theme {
  const neutral = list.find((theme) => theme.id === NEUTRAL_ID) as Theme;
  const wanted = list.find((theme) => theme.id === (saved ?? DEFAULT_ID));
  return wanted && isCurrent(wanted, version) ? wanted : neutral;
}
