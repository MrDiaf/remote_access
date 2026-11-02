# Milestone 10 — Versioned website themes

## Objective

Let each browser pick how the dashboard looks, including a safe-for-work look with
no sign of the RonnyHub joke. An update must not force the user to maintain themes
they do not use.

## Dependencies

None. Frontend only: no backend or API change.

## Existing-state check

1. Inspect `frontend/src/themes/`, the tokens in `frontend/src/styles/app.css`, the
   Theme panel in `SettingsPage.tsx`, and `frontend/tests/themes.test.mjs`.
2. Evaluate the criteria below; implement only what is missing.

## Design

- Token contract: the `:root` block in `app.css` holds every color token, and the
  rest of that file uses only tokens (a test enforces it). The block is also the
  Neutral theme, so it carries no brand color.
- Versioning, in `themes/registry.ts`:
  - `THEME_VERSION` is the app's version of the contract. Each theme has `builtFor`.
  - A new token needs no bump. It gets a default in `app.css`, ideally `var()` of an
    older token, and every theme that does not set it inherits that default.
  - A renamed or removed token, or one that changes meaning, needs a bump. Themes
    with an older `builtFor` show "Needs update" in the picker, cannot be chosen, and
    are not fetched. The build and `make test` still pass without touching them.
  - To bring one back, fix its CSS file and raise its `builtFor`. A browser that had
    it saved returns to it, because a saved choice is kept while the theme is off.
  - Neutral has no file and follows `THEME_VERSION`, so one theme always works.
  - The token test checks only current themes. It fails if a current theme sets a
    token the base lacks, which is what catches a rename made without a bump.
- Separate files: each theme is one CSS file with a content hash in its name
  (`assetsInlineLimit` keeps Vite from inlining them). A browser fetches only the
  theme in use, and a theme's URL changes only when that theme's file changes.
- Safe for work: a theme sets the logo words, tab title, favicon, and browser bar
  color. `index.html` is neutral, and React renders only after the theme has loaded.
  An unknown, outdated, or unloadable saved theme lands on Neutral, never on the
  RonnyHub default, so a work browser cannot turn orange after an update.
- The choice is per browser, in `localStorage` as `ronnyhub.theme`, by decision: a
  work laptop can stay neutral while home stays RonnyHub. A fresh browser gets
  RonnyHub, the default the user chose for the product.
- Chart series: `#3987e5,#d95926,#199e70,#c98500` on `#181c21` (adjacent CVD ΔE 8.4,
  normal vision 19.8) and `#2a78d6,#eb6834,#1baf7a,#eda100` on `#fff` (CVD 9.1, normal
  22.9). On `#fff` the aqua and yellow lines are below 3:1; the legend, tooltip, and
  report table carry identity.

## Adding a theme

1. Add `frontend/src/themes/<id>.css`, with every rule under `:root[data-theme='<id>']`.
   Set only the tokens that differ from the base.
2. Add its entry to `themes` in `registry.ts`, with `builtFor: THEME_VERSION`.
3. Run `make test`. Check text contrast and validate any changed chart series.

## Accepted limitations

- Guacamole, the terminal, Portainer, and Cockpit keep their own colors, and the
  remote desktop and terminal frames stay black in every theme.
- A fresh browser shows RonnyHub until someone picks another theme there.
- Other themes are named and previewed in the Settings picker, so the RonnyHub name
  and an orange swatch are visible on that page even in a neutral theme.
- `make` output, `README.md`, the TUI, and the Compose names still say RonnyHub or
  `server-control-panel`. Only the website is themed.
- A new token is not checked against old themes. Its default can look wrong in a
  theme until that theme sets it; a `var()` default makes this unlikely.
- The Hub layout (thumbnail grid with a badge in the corner) stays the same in all
  themes, because themes change tokens, not layout.
- RonnyHub keeps two low-contrast pairs it already had: white on the danger button
  (3.91:1) and the input border (2.67:1). Unchanged because that look is the user's.

## Completion criteria

- [x] `make test` covers fallback rules, version bumps, unknown tokens, and raw colors in `app.css`
- [x] RonnyHub renders the same colors as the live site on all nine pages
- [x] No RonnyHub orange or brand text on any page in Neutral and Neutral Light, apart from the Settings picker
- [x] Only the active theme's file is fetched, on first load and after a reload
- [x] A `THEME_VERSION = 2` build with no theme file edited builds, passes its tests, and parks old themes on Neutral
- [x] Desktop and phone width without horizontal overflow or JS errors
- [ ] After deploying to the live stack, the user switches themes on a real desktop and phone

## Verification

Run on 2026-11-02:

- `make test`: 62 backend and 10 theme tests OK. `make test-tui`: 21 OK.
- A copy with `THEME_VERSION = 2` and no theme file edited builds, and its tests pass
  (8; the two per-theme token tests skip themselves because both themes are outdated).
  An earlier version of the tests failed this run, because two of them used the real
  theme list. They now use their own lists.
- Headless Chromium against a throwaway build, with a proxy to the live backend that
  refuses everything except GET: all nine pages in Neutral and Neutral Light at
  1280x900 and 390x800 with no RonnyHub orange, no brand text outside the picker, no
  overflow, and no JS errors. Also: only the active theme file fetched on first load
  and reload, switching without Save, a saved choice surviving a reload, a failed
  theme file booting on Neutral, a failed switch keeping the theme and showing an
  error, and the v2 build parking on Neutral with a fresh browser also on Neutral.
  Screenshots were reviewed by eye.
- RonnyHub against a build of the commit before this milestone: the computed colors
  match on all nine pages.
- Palettes: `validate_palette.js` passes on `#181c21` and on `#fff`, with the contrast
  warning on `#fff` noted under Design.
- Text contrast of 26 token pairs: Neutral and Neutral Light pass; RonnyHub has the
  two pairs listed under Accepted limitations.
- Live stack: a `make up` started on 2026-11-02 at 12:04 from this uncommitted working
  tree, during verification and not by the agent. Its asset hashes match the final
  source. A read-only browser check of it passed: RonnyHub on a fresh browser, three
  theme cards, a switch to Neutral Light, and the choice surviving a reload. Theme
  choice is per browser, so this changed nothing for other devices.
