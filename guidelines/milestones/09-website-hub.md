# Milestone 09 — RonnyHub theme and website hub

## Objective

Rebrand the dashboard as RonnyHub, a harmless joke on Pornhub's name and
orange-and-black look with no NSFW content, and make it a hub for websites. As
more websites run on more ports, the user should not have to remember which is
which. The hub finds the server's websites by itself, names them, and shows how
to reach them, next to sites the user adds from the internet.

## Dependencies

None. Uses the backend's read-only host view (`/host-root`), Docker socket, and
data volume.

## Existing-state check

1. Inspect `backend/app/hub.py`, the `/api/hub*` routes,
   `frontend/src/pages/HubPage.tsx`, the Website addresses panel in
   `SettingsPage.tsx`, the TUI `WebsitesTab`, and the tokens in `app.css`.
2. Evaluate the criteria below; implement only what is missing.

## Design

- Brand: logo, title, favicon, and TUI title only. Compose project, container
  names, and volumes stay `server-control-panel` / `scp-*`, because renaming
  them orphans the volumes. The logo is plain type, not Pornhub's artwork.
- Theme: a top bar replaces the sidebar so a wide remote desktop keeps its width.
  Colors are tokens on `:root`; dark only, by user request. The chart series are
  re-stepped for the dark surface (`#3987e5,#d95926,#199e70,#c98500` on
  `#161616`; validator: adjacent CVD ΔE 8.4, normal vision 19.8).
- Discovery (`backend/app/hub.py`), one thread started by FastAPI's lifespan:
  - Listening sockets come from `/host-root/proc/1/net/tcp{,6}`, plus Docker's
    published ports, which have no socket when the userland proxy is off.
  - Loopback, link-local, and virtual-bridge binds are skipped: other devices
    cannot open them. `NON_WEB_PORTS` (SSH, RDP, databases) gets no request,
    because some log garbage input as an attack and fail2ban could ban the bridge.
  - Each other port gets `GET /` over http, then https (certificate unchecked, it
    only reads a title), with `Host: localhost` so dev servers such as Vite answer.
    Same-port redirects are followed. A website is HTML with status < 400 or
    401/403, or a 401 with `WWW-Authenticate`. JSON APIs and 404s are not.
  - Runs at first start and when `last_scan` is 24 h old; Scan now resets the clock.
- Names: custom name, else the page title without a "Sign in ·" prefix, else (for
  generic titles such as "Vite + React") the Compose project, else `Port N`.
- Addresses: `hub` in settings holds `address_mode` (`name` or `ip`), `host_name`,
  and `host_ip`. Blank means detected: `/host-root/etc/hostname`, and addresses
  from `proc/1/net/fib_trie` minus virtual bridges, default-route network first.
  The backend builds each site's `url`, so browser and TUI agree.
- Saved list: `hub.json` in the data volume, replaced atomically under a lock. A
  file that cannot be read is moved to `hub.json.bad`, never overwritten. A plain
  file suits a few dozen sites; use SQLite if that stops being true.
- Sites keep custom names, tags, and hidden flags across scans. A closed port
  becomes offline, never removed. Deleting a found site hides it, since the next
  scan would bring it back. Sites added by hand are really deleted.
- Internet sites: the backend never fetches them (no SSRF path). `normalize_url`
  is the trust boundary: only `http(s)` URLs can become hrefs.
- Page: search, All / This server / Internet, sort (name, most visited, newest,
  port; remembered per browser), tag chips (several narrow with AND), and a grid of
  cards where the port sits where a video site shows the duration. Phones get a
  compact list. Favicons load in the browser with a monogram underneath. "Most
  visited" counts clicks server-side, so all devices share it.
- TUI: Websites tab, number key 9, last so older number keys stay the same. Enter
  copies the address because a terminal cannot open a browser for the user.

## Accepted limitations

- The list is up to a day old, by user request: a new site waits for the daily
  scan or Scan now, and "Offline" means "at the last scan".
- A firewall that blocks containers from reaching the host (`ufw` default deny)
  makes the scan find nothing. Sites can still be added by hand.
- A port with several sites behind different hostnames or paths is one site.
- Title-based names show what the page says; a site that sets its title only with
  JavaScript shows its static title. Rename fixes it.
- Tags cannot be renamed in one place; a tag exists while a site uses it.
- `ronny-server` must resolve on each device. Phones may need `ronny-server.local`
  or a Tailscale name, typed in Settings.
- Opening the page loads each internet site's `/favicon.ico` directly from that
  site, so those sites can see that this browser asked for the icon.

## Completion criteria

- [x] `make test` covers discovery, naming, scans, tags, address settings, and the TUI Websites tab
- [x] A throwaway stack on this server finds the real websites and names them
- [x] Browser walkthrough passes at desktop and phone width without horizontal overflow
- [x] Every page uses the orange-and-black theme; the chart palette passes the validator on dark
- [ ] After `make up` on the live stack, the user confirms the hub, including links from a phone
- [ ] A site started later appears by itself within a day

## Verification

- `make test`: 62 backend and 21 TUI tests OK, including real HTTP probes against a
  local test server and the daily-scan timing. It left the live containers untouched.
- Throwaway stack on this server (backend with the real `/host-root` and Docker
  socket, on `127.0.0.1:18080`): found Teacher Assistant (5173), Chef Assistant
  (5174), Stock Bank Live (8787), and Overleaf clone (3210, a 401 login page). Port
  8000 (401 JSON) went to Other open ports. SSH and RDP got no request.
- Headless Chromium walkthrough of that stack at 1280x900 and 390x800: add a site
  with new tags, refuse a bad URL, tag filters with AND, search by port and tag,
  scope, each sort, a remembered sort, visits, hide and restore across a scan, add
  from Other open ports, confirmed delete, offline after a scan, Name / IP / custom
  address in links, a refused bad host name, and no overflow or JS errors on any page.
  Screenshots were reviewed by eye, with 26 h of synthetic data on the Network charts.
- The walkthrough found and fixed: a startup crash on the 204 visit route (now
  covered by a test that imports `app.main`), Escape dead after a failed save, no way
  back from an empty hidden list, and favicons never loading inside `display: none`.
- Palette: `validate_palette.js` on `#161616` passes all checks.
- Live stack: the user ran `make up` on 2026-11-01 from this working tree. Asset
  hashes match the final source, the page opens at desktop and phone width (read-only
  check), and its first scan on the real data volume found the same four sites.
- `make up` in that run hit its 180 s wait on guacd; see "Known Unfinished Work" in
  `handoff.md`. Unrelated to this milestone.
