# Milestone 12 — Gameboy mode (phone game pad for Moonlight)

## Objective

On a phone, show the Moonlight stream on the top part of the screen and a pad
below it. The pad is a touchpad that moves the cursor, with keyboard and mouse
buttons the user places on it. Layouts are saved as named profiles.

User request, 2026-12-17: Moonlight's own touch controls are fine for ordinary
tasks but too clunky for games.

## Existing-state check

Before making changes, inspect the repository, evaluate the criteria below, and
implement only what is missing.

## Scope

- `backend/app/gamepad.py`, its models and `GET`/`PUT /api/gamepad`
- `frontend/src/gamepad.ts`, `frontend/src/components/GameboyPad.tsx`, the
  Remote Desktop page, and the Gameboy section of `app.css`
- README, handoff, PLAN, version files

Out of scope: changing Moonlight-Web itself, the Guacamole viewer, a real
game-controller device, macros, and the deprecated TUI.

## How it works

- `/stream/` is same-origin, so the dashboard reaches Moonlight-Web's own input
  object at `iframe.contentWindow.app.getStream().getInput()` (v2.10.0) and
  calls its key, mouse, and scroll functions. No custom protocol. This is not a
  public API: **recheck `frontend/src/gamepad.ts` when the pinned
  Moonlight-Web version changes.**
- Moonlight-Web opens streams with `window.open(..., '_blank')`. In Gameboy
  mode the dashboard replaces that function in the frame, so the stream stays
  in the frame. It is restored on exit.
- Moonlight's touch handling turns "rest, then move" into a left-button drag,
  which shoots in games. The pad has its own rules: one finger moves, a tap is
  a left click, a two-finger tap is a right click, two fingers scroll. Dragging
  is done by holding a "Left click" button.
- Keys are sent as key-down on press and key-up on release. Everything held is
  released when the page is hidden, the profile changes, or the mode ends.
- Profiles are in `gamepad.json` in the backend data volume, not in the
  browser: LAN and Tailscale addresses have separate browser storage. Only the
  last used profile is remembered per browser. The last save wins.

## Completion criteria

- [x] `make test` covers profile storage and validation, key and modifier handling, and the touchpad rules
- [x] The pad drives the pinned Moonlight-Web input code: keys, held modifiers, mouse buttons, cursor, scroll
- [x] A stream opened in Gameboy mode stays in the frame
- [x] Buttons can be added, moved, resized, and removed; profiles can be created, renamed, switched, and deleted, and survive a reload
- [x] Portrait and landscape phone layouts fit without overflow
- [ ] User plays a game with it on a real phone

## Verification

- 2026-12-17: backend tests 95 OK (2 skipped, as before) in the backend image;
  frontend build and 21 tests OK (the same commands as `make test`, under other
  image names so the live images were untouched).
- 2026-12-17, throwaway stack on port 18080, headless Chromium with real
  multi-touch events: the page files of the pinned Moonlight-Web v2.10.0 image
  with a fake API and a recording network channel. Checked the exact bytes for
  Shift+W held while the cursor moved, tap, two-finger tap, scroll, and release
  on page hide; the stream staying in the frame; the whole editor; reload; and
  that nothing overflows or overlaps at 390x780, 360x640, 320x568, and 780x360.
- Not tested: a real Sunshine stream, a real phone, and iPhone Safari (which has
  no fullscreen for pages, so its bars stay visible).
