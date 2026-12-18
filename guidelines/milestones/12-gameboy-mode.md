# Milestone 12 — Gameboy mode (phone game pad for Moonlight)

## Objective

On a phone, control the Moonlight stream with a pad: a touchpad that moves the
cursor, with keyboard and mouse buttons, joysticks, and touch areas the user
places on it. Sideways, the pad
lies over the full-screen stream; upright, it is below the stream. Layouts are
saved as named profiles.

User request, 2026-12-17: Moonlight's own touch controls are fine for ordinary
tasks but too clunky for games. After trying 1.3.0 the same day: put the buttons
over the stream, as in Remote Play, to see more of it (1.4.0). Then: the settings
bar covered the top-corner buttons while editing, and the buttons needed an
opacity slider (1.5.0). 2026-12-18: other kinds of controls, starting with a
joystick whose rim is divided among a chosen number of keys, that can be turned,
and that holds both keys when pushed between two (1.6.0). Then: a "touch area",
a rectangle for moving the cursor, because a thumb that moved the cursor
sometimes landed on a button and pressed it; a touch that starts in the area
must not press any button (1.7.0).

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
- A button has an upright place (`x`, `y`) and an optional sideways place
  (`wide`), in percent of the pad. Without `wide`, `placeOf` in `gamepad.ts`
  keeps its distance to the nearest side. Editing changes only the current one.
- The pad covers Moonlight's side menu, so opening the dashboard's own menu
  pauses the pad.
- Sideways, the settings bar is dragged by its Move handle. Its place is in
  percent of the free space around it, so it stays on screen when it changes
  size or the phone turns. It is kept until Gameboy mode ends.
- `opacity` (10-100, default 40) belongs to the profile. The letters and edges
  fade later than the fill, so faint buttons stay readable.
- A joystick (`kind: "joystick"`) lives in the profile's `buttons` list, so
  older layouts load unchanged; buttons saved before it have no `kind`. It has
  2-8 `codes`, clockwise from the top, and a `rotation` in degrees.
  `stickDirections` in `gamepad.ts` cuts the circle into twice as many equal
  slices as keys: on a key's slice it holds that key, on the slice between two
  it holds both (so W/D/S/A also walks diagonally). The inner 30% holds
  nothing. With 2 keys, pushing across the line between them holds both.
- A joystick follows the first finger on it until that finger lifts, also past
  its rim; other fingers on it are ignored. It sends keys, not a game
  controller. New joysticks go low on the left (or right, if the left has one),
  which sideways is clear of the edit panel's middle.
- A touch area (`kind: "touch"`) is also in `buttons`. It has a middle (`x`,
  `y`) and a size (`w`, `h`, 5-100) in percent, and its own sideways rectangle
  in `wide`; without one, `areaOf` keeps the middle's distance to the nearest
  side and halves the width. While playing it has no handlers: touches on it
  bubble to the pad, which is the touchpad anyway, and it lies above the
  buttons (`z-index`), so a button under it cannot be pressed by a touch that
  starts there. A finger that slides off any part of the pad onto a button
  never pressed it (touch pointers stay with the element they started on);
  the area is for a thumb that lands slightly off when it touches down again.
  While editing the buttons lie on top, so they can still be picked; those
  under an area are dashed, and `freeSpot` keeps new buttons out of areas.
- The pad calls `preventDefault` on `touchstart`; otherwise Chrome takes a flick
  for a fling and swallows the next tap.
- Profiles are in `gamepad.json` in the backend data volume, not in the
  browser: LAN and Tailscale addresses have separate browser storage. Only the
  last used profile is remembered per browser. The last save wins.

## Completion criteria

- [x] `make test` covers profile storage and validation, key and modifier handling, and the touchpad rules
- [x] The pad drives the pinned Moonlight-Web input code: keys, held modifiers, mouse buttons, cursor, scroll
- [x] A stream opened in Gameboy mode stays in the frame
- [x] Buttons can be added, moved, resized, and removed; profiles can be created, renamed, switched, and deleted, and survive a reload
- [x] Portrait and landscape phone layouts fit without overflow
- [x] Sideways, the pad lies over a full-screen stream, and layouts saved upright carry over without overlaps
- [x] Sideways, the settings bar can be dragged off any button, and each profile has its own button opacity
- [x] A joystick holds the key it points at and both keys between two; it can be added, moved, resized, turned, given 2-8 keys, and saved
- [x] A touch area only moves the cursor: a touch that starts in it presses no button, also one under it; it can be added, moved, resized, and saved
- [ ] User plays a game with it on a real phone (1.3.0 and 1.4.0 tried and liked; 1.5.0, the 1.6.0 joystick, and the 1.7.0 touch area still to confirm)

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
- 2026-12-17 (1.4.0): backend tests 96 OK (2 skipped), frontend 23 OK. Same
  throwaway setup, upright and sideways, sideways with a copy of the user's saved
  layout: stream and pad fill 800x360, no overlaps at 800x360, 915x412, 740x340,
  and 667x375, landscape lock requested, key held while aiming on the picture,
  menu, Moonlight's own menu, editing, and saving right after a fast flick.
- 2026-12-17 (1.5.0): backend tests 97 OK (2 skipped), frontend 23 OK. Headless
  Chromium with touch events, the built page, and a fake API and stream page, at
  800x360, 915x412, 667x375, 667x320, 390x780, 360x640, and 320x568: the bar
  follows the finger and stays on screen, every button can be reached, a
  top-corner button can be dragged, Save works right after a flick of the bar,
  opacity is previewed, saved for one profile only, and dropped by Cancel.
- 2026-12-18 (1.6.0): backend tests 98 OK (2 skipped), frontend 30 OK, and the
  backend accepts the exact layout the page saved. Headless Chromium (throwaway
  Playwright container) with CDP multi-touch, the built page, and a fake API and
  stream page, 42 checks: add a joystick, 8 and back to 4 keys, pick a key, turn
  45° (first key moves to up-right), drag, resize, save, reload; while playing,
  the middle holds nothing, up holds W, up-right adds D, right lets go of W,
  past the rim holds on, a jump to the left swaps D for A, a second finger on
  the stick is ignored, a finger on the touchpad aims meanwhile, lifting and
  page hide let go, a tap on the stick never clicks, buttons still work. The
  editor with 8 keys fits at 390x780, 360x640, 320x568, 800x360, 915x412,
  667x375, and 667x320 without overflow or JS errors.
- 2026-12-18 (1.7.0): backend tests 99 OK (2 skipped), frontend build and 33
  tests OK, in throwaway images. Headless Chromium (Playwright 1.49.1 image)
  with CDP multi-touch, the built page, and a fake API and stream page, 35
  checks: add a touch area, drag it, resize it by its corner (top left stays,
  never below 10%, up to the pad's edges), a new button lands outside it, a
  button dragged under it is dashed and can still be picked, save, reload;
  while playing, a touch on a covered button only moves the cursor, a tap there
  is a left click, sliding from the area onto a button presses nothing, a
  button outside works while another finger aims in the area. The editor fits
  at 390x780, 360x640, 320x568, 915x412, 667x375, and 667x320 with no JS
  errors, and the backend accepts the layout the page saved.
- Not tested: a real Sunshine stream, a real phone, and iPhone Safari (which has
  no fullscreen for pages, so its bars stay visible).
