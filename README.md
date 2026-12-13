# RonnyHub

A private, browser-based hub and control panel for an Ubuntu home server. The
look is a joke on a certain orange-and-black website; the content is entirely
safe for work, and a [neutral theme](#themes) removes the joke too. Inside the
code and Docker it is still `server-control-panel`.

Open one URL from any computer, tablet, or phone on your LAN or VPN and you get:

- **Websites**: every website on the server, found automatically once a day,
  next to your bookmarks from the internet, with tags, search, and sorting.
- **Remote Desktop**: control the server's real, logged-in GNOME screen in the
  browser (Apache Guacamole + GNOME Remote Desktop over RDP).
- **Terminal**: an SSH terminal to the server in the browser.
- **Status**: CPU, RAM, uptime, network, every drive's fill level, and a disk
  usage explorer that shows which folders take up the space.
- **Docker, Services, Actions**: container status, service checks, and a few
  allowlisted buttons.

Everything runs in Docker Compose on the server itself. Your daily computer only
needs a browser.

```text
Browser -> http://server-ip:8080 (dashboard, Caddy)
             |-- /guacamole/  -> Guacamole -> guacd -> host RDP :3389 -> GNOME desktop
             |-- /terminal/   -> ttyd -> ssh -> host sshd :22
             `-- /api/        -> FastAPI backend (status, disk usage, Docker)
```

## Security

This is a private LAN/Tailscale/WireGuard tool. Never forward its ports to the
public internet.

- The dashboard itself has **no login**. Anyone who can reach it on your
  private network can open it.
- The **Terminal** always asks for an SSH login (your Ubuntu username and
  password, or key) before you get a shell. It is exactly as safe as SSH on
  your LAN.
- Guacamole, Portainer, and Cockpit keep their own logins.
- The disk usage page can list the names and sizes of every folder on the
  server (not file contents). The backend sees the host filesystem read-only.
- Once a day the Websites page sends one ordinary `GET /` to each open port on
  the server to read its page title. It never contacts internet sites you add;
  your browser only loads each one's small icon.

Keep these ports private: dashboard `8080`, Guacamole `8081`, SSH `22`,
RDP `3389`, VNC `5900`, Portainer `9443`, Cockpit `9090`.

## Running On A Windows PC

The `windows` branch also runs RonnyHub on a Windows 10/11 PC with Docker
Desktop. There you use `just` instead of `make`. Everything below this
section describes the Ubuntu server.

Install the prerequisites once, in an **admin** PowerShell:

```powershell
wsl --update
winget install -e --id Docker.DockerDesktop
winget install -e --id Casey.Just
winget install -e --id LizardByte.Sunshine          # remote desktop
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0   # Terminal page
Start-Service sshd; Set-Service sshd -StartupType Automatic
```

Restart, open Docker Desktop once, and turn on **Settings > General > Start
Docker Desktop when you sign in**. Then, in a normal PowerShell in the project
folder:

```powershell
just up       # create .env, build, start, print the URLs, check this PC
just down     # stop everything; data is kept
just doctor   # check Docker, SSH server, Sunshine, GPU, start-at-login
just          # all commands
```

Open `http://<pc-ip>:8080` from another device. If Windows asks whether Docker
may use the network, allow **private** networks. On the Terminal page, log in
with your Windows username and password (for a Microsoft account, that
account's password).

Remote desktop on Windows uses Sunshine through Moonlight-Web only. Guacamole
is not started, because Windows Home has no RDP server. Set Sunshine's admin
login once at `https://localhost:47990`, then pair it on the Remote Desktop
page. The video travels over UDP ports 40000-40010 to the PC's LAN address,
which `just up` detects. To use another address, set `STREAM_HOST_IP` in
`.env`.

Differences from Ubuntu:

- The Status page's CPU, RAM, uptime, and app popups describe Docker
  Desktop's Linux VM, not all of Windows. The GPU card is the real GPU.
- The drive cards are your Windows drives (`c`, `d`, ...), plus Docker's `wsl`
  and `wslg`. Open a folder below `c` in the disk usage view, because scanning
  all of `C:` takes longer than the 5-minute limit.
- The Websites page does not find sites by itself; add them by hand.
- Steam control and the guided host setup are Ubuntu only.
- After a reboot, RonnyHub comes back once you sign in to Windows and Docker
  Desktop starts.

`.env` can set `TZ` (for example `Europe/Stockholm`), `STREAM_HOST_IP`, and
`NETMON_GATEWAY`. If you leave them empty, `just up` reads them from Windows.

## Prerequisites

On the Ubuntu server:

- Docker Engine with the Compose plugin, and your user in the `docker` group.
- `make` and `git`.
- An SSH server for the web terminal: `sudo apt install openssh-server`.
- For the physical-screen remote desktop: a GNOME desktop session and
  `gnome-remote-desktop` (installed by default on Ubuntu Desktop).

You do not need Node, npm, or Python on the host. Everything builds in Docker.

## First-Time Setup

On the server, in the project folder, from a terminal in the logged-in desktop
(or over SSH while someone is logged in to the desktop):

```sh
make up
```

That is the whole setup. `make up`:

1. creates `.env` with a random Guacamole database password if it is missing
   (it never overwrites it);
2. builds and starts every container and waits until they are healthy;
3. goes through the host setup and asks about each step that is not done yet:

   | Step | What you type |
   | --- | --- |
   | Start Docker on boot | your sudo password |
   | Install the SSH server (Terminal page) | your sudo password |
   | Share this desktop's screen over RDP | a new remote desktop username and password |
   | Create the Guacamole connection to it | nothing new; it reuses that login |
   | Change Guacamole's default `guacadmin` password | a new password, twice |
   | Let the dashboard start and quit Steam (only if Steam is installed) | nothing |

4. prints the URLs.

Steps that are already done print `ok` and ask nothing, so `make up` stays
safe to repeat. Answer `n` to skip a step; `make up` remembers that, and
`make setup-host` asks about every step again. Without a terminal (for example
`ssh server make up`), nothing is asked and the missing steps are listed as
`todo`.

Then open `http://server-ip:8080` from another device, and run `make doctor`
for a full check. Look through `.env` for the other settings (ports, drive
folders, terminal SSH user).

## Everyday Use

```sh
make up       # start or update everything (safe to run again)
make up-lite  # everything except remote desktop (Guacamole, Moonlight-Web stream)
make down     # stop everything; data is kept
make status   # show containers
make doctor   # check boot autostart, terminal SSH, and remote desktop
make help     # all commands
```

`make up-lite` is for when the connection must stay quiet. It stops the
remote-desktop containers if they run, and they stay off after a reboot,
while the dashboard, terminal, and network recorder keep running. Host
services such as GNOME Remote Desktop or Sunshine are left alone; they use no
bandwidth unless something is connected. `make up` turns everything back on.

After `git pull`, run `make up`. It rebuilds changed images and recreates only
what changed. If the browser still shows old code, run `make refresh` and
hard-refresh the page.

## After A Reboot

You normally do not need to run anything:

- Docker starts on boot, and every container has `restart: unless-stopped`, so
  the whole stack comes back by itself. (Containers you stopped with
  `make down` stay stopped until the next `make up`.)
- GNOME Remote Desktop shares the **logged-in** desktop. After a reboot, the
  physical screen is only available once someone is logged in to GNOME. To have
  it available without touching the server, enable automatic login in
  **Settings > System > Users** (or `AutomaticLoginEnable=true` in
  `/etc/gdm3/custom.conf`).
- The web terminal only needs `sshd`, which starts on boot by default.

Run `make doctor` once after setup, and again if something is missing after a
restart. It checks:

- Docker is enabled at boot.
- Every container is running and restarts after a reboot.
- `sshd` is listening and reachable from the terminal container.
- GNOME automatic login is enabled.
- `gnome-remote-desktop` is enabled.
- Guacamole can reach RDP on port 3389.

If `make doctor` warns that Docker is not enabled at boot:

```sh
sudo systemctl enable docker
```

### Locked keyring after automatic login

GNOME Remote Desktop keeps its remote desktop username and password in your
GNOME keyring. Automatic login skips your password, so after a reboot that
keyring stays **locked**. GNOME then refuses every connection: Guacamole says
"The remote desktop server is currently unreachable", and the GNOME log says
"Credentials are not set". `make up` and `make doctor` report it as
`fail: ... the GNOME keyring that holds it is locked`.

Unlock it once after each reboot, using one of these:

- From the dashboard's **Terminal** page or any SSH login to the server (type
  your Ubuntu password; nothing is shown):

  ```sh
  read -rs pw && printf '%s' "$pw" | gnome-keyring-daemon --unlock >/dev/null; unset pw
  ```

  Check it worked: `grdctl status | grep Username` should say `(hidden)`, not
  `(empty)`. Then reconnect in Guacamole.
- At the server's screen: lock it (Super+L) and unlock it with your password,
  or open **Passwords and Keys**, right-click **Login**, and choose **Unlock**.

To never need this again, there are two lasting fixes, each with a trade-off:

- **Give the login keyring an empty password.** In **Passwords and Keys**,
  right-click **Login** › **Change Password**, enter your current password,
  and leave the new one empty. Automatic login then unlocks it. The downside:
  everything in that keyring (Wi-Fi and browser passwords, the remote desktop
  login) is stored unencrypted on the disk.
- **Turn off automatic login.** Logging in at the screen after a reboot then
  unlocks the keyring as usual, but the remote desktop only works after
  someone has logged in at the screen.

## Terminal

Open **Terminal** in the dashboard (or `http://server-ip:8080/#terminal`).
Type your Ubuntu username, then your password. You get a normal SSH shell on
the server. **New session** starts a fresh login, and **Open in tab** gives
the terminal a full browser tab.

Settings in `.env`:

```env
TERMINAL_SSH_HOST=host.docker.internal   # the server itself
TERMINAL_SSH_PORT=22
TERMINAL_SSH_USER=                       # set to skip the username prompt
```

The terminal container (ttyd) has no shell of its own. It can only run `ssh`
to the host, so the host's SSH login is the gate. The host key is remembered in
the `terminal-ssh` Docker volume.

## Websites

The **Websites** page is the first thing you see. It answers "which website was
on which port?" without you keeping a list.

- **Automatic.** Once a day, and right after the backend first starts, it looks
  at the ports the server listens on and asks each one for its front page.
  Anything that answers with a web page appears by itself. **Scan now** does it
  on demand, for example right after starting a new site.
- **Names.** A site is named after its page title (`Teacher Assistant`). If the
  title says nothing (`Vite + React`), it uses the Docker Compose project name,
  and otherwise `Port 5173`. Rename anything with the pencil button; your name
  survives every scan.
- **Addresses.** Links read `http://ronny-server:5173`. In **Settings → Website
  addresses** choose **Name** or **IP address**, and type your own value if the
  detected one doesn't work on a device (phones often need
  `ronny-server.local`, or your Tailscale name).
- **Tags.** The pencil button also picks tags or creates new ones. Click tags
  above the list to filter; several tags together narrow it further.
- **Search and sort.** Search covers the name, address, port, tag, and container.
  Sort by name, most visited, newest, or port.
- **Internet websites.** **Add website** takes any `http(s)` address, or a port
  on this server that the scan skipped.

What gets listed, and what doesn't:

- Ports that only listen on `127.0.0.1` or a Docker bridge are skipped, because
  other devices can't open them.
- Ports that answer without a web page, such as a JSON API, appear under
  **Other open ports**, with **Add anyway**. Known non-web ports such as SSH, RDP,
  and databases are not contacted or listed.
- A site whose port closes stays in the list, marked **Offline**, with its name
  and tags, until a scan sees it again. **Hide** removes a found site from the
  list for good (**Show hidden websites** brings it back); **Delete** removes
  one you added.
- If `ufw` or another firewall blocks containers from reaching the host, the scan
  finds nothing. Allow the Docker bridge, or add the sites by hand.

## Themes

**Settings** > **Theme** changes how the dashboard looks. The choice applies right
away and is remembered on that browser only, so a work laptop can stay neutral
while your other devices keep RonnyHub.

| Theme | Look | Safe for work |
| --- | --- | --- |
| **RonnyHub** | The orange-and-black joke; the default on a new browser | No |
| **Neutral** | Plain dark, named Server Panel | Yes |
| **Neutral Light** | Plain light, named Server Panel | Yes |

The neutral themes also change the logo, the browser tab's title, and its icon. The
Settings page still lists the other themes. Guacamole, the terminal, Portainer, and
Cockpit keep their own colors.

Themes are version dependent, so an update never makes you maintain themes you don't
use. Each one records the theme version it was built for. If an update changes how
themes work, the older ones show **Needs update** and stay off, and the dashboard uses
Neutral meanwhile. Update only the one you want, and browsers that had it saved go
back to it. Each theme is also its own file, so a browser downloads only the one in
use. [`10-themes.md`](guidelines/milestones/10-themes.md) explains how to add or
update a theme.

## Terminal UI

> **Deprecated.** It is rarely used, so it gets no new features and may be removed.
> Use the dashboard. It still runs, but newer features such as themes are not in it.

`make tui` opens the dashboard as a terminal UI. It's useful over SSH or at the
server's own console. Start the stack with `make up` first; the TUI talks to the
same backend API as the browser.

| Key | Does |
| --- | --- |
| `1`–`9` | Remote Desktop, Terminal, Services, Status, Docker, Actions, Settings, Network, Websites |
| `r` | Refresh the current tab |
| arrows, `Enter` | Move in tables; open a folder, container, or action |
| `u` / `s` | Disk usage: up one folder / rescan |
| `Enter`, `s`, `a`, `e`, `x`, `o`, `h` | Websites: copy address, scan, add, edit, hide or delete, sort, show hidden |
| `y` / `n` | Confirm / cancel a dialog |
| `q` | Quit |

The **Remote Desktop** tab can't show the desktop picture in a terminal. It shows the Guacamole and
RDP status, the keyboard settings, a button to apply the keyboard layout, and
the Guacamole URL to open in a browser. The **Terminal** tab pauses the TUI and
opens an SSH login to the host; type `exit` to return.

The TUI runs in a container, so the host needs no Python. It has no Docker
socket and no shell of its own.

## Disk Usage

On the **Status** page, the **Disk usage** panel lists every drive. Click a
drive to see its folders, largest first. Click a folder to go deeper, and use
the path or the up arrow to go back.

- Sizes are the disk space actually used (like `du`).
- A folder that is another mounted drive shows as **separate drive** with that
  drive's used space. Click it to scan that drive.
- Results are cached for 10 minutes. **Rescan** refreshes them.
- The first scan of a big drive can take a while (13 seconds for 70 GB on an
  SSD). Very large folders time out after 5 minutes. Open a smaller folder if
  that happens.

Extra drives are discovered below `/run/media` (removable) and `/mnt`
(persistent). Change `HOST_MEDIA_PATH` or `HOST_MOUNT_PATH` in `.env` if your
server mounts them elsewhere.

## Services And Applications

The **Services** page has two tables. The first checks the services listed in
`config/services.yml` (SSH, Cockpit, the remote desktop ports, and so on).
The second, **Applications**, needs no configuration: every Docker Compose
project and every container started without Compose shows up by itself, with
how many of its containers run and links to its published web ports. This
dashboard's own containers are left out, since they are in the first table.

Each application can also be started, stopped, or restarted as a whole (all
its containers at once). The first time, press **Allow control**: that puts
its containers on the allowlist in Settings, where you can remove them again.
The same control is the power button on each tile of the **Websites** page: it
starts or stops the Docker app behind that website. Websites not served by a
Docker container (a program running directly on the server) have no power
button. Stopping and restarting ask for confirmation. An app removed with
`docker compose down` has no containers left to start; bring it back with
`docker compose up` in its own folder.

## Network

The **Network** page records how good the connection is, around the clock, so
you can show your internet provider when it failed. The backend pings your
router, Cloudflare (`1.1.1.1`), Google (`8.8.8.8`), and a Tailscale relay
server once a second. That is about 350 bytes per second in total; it never
runs speed tests. Thirty days are kept.

The Tailscale relay is the one with the lowest ping. To use the relay
Tailscale itself picks, run `tailscale netcheck`, then put its "Nearest DERP"
region code in `.env`, for example `NETMON_TAILSCALE=ams`, and run `make up`.

- Graphs of packet loss and latency for the last 24 hours, 7 days, or 30 days.
- **Problems** lists every period with 10% or more packet loss to the
  internet. If the router lost packets at the same time, the problem is in
  the home network (Wi-Fi, cable, or the router); if not, it is on the
  provider's side.
- **Report to copy** is a plain-text summary with times and an hourly table.
  Use **Copy report** or **Download** and paste it into a support ticket.

In the TUI, press `8` for the same page; `d`, `w`, and `m` pick the range, and
`c` copies the report.

## Steam

Play the server's games on your phone, TV, or another PC with Steam Remote
Play. The **Actions** page has a Steam card that shows whether Steam is
running and lets you start it, start it in **Big Picture** (best for a
controller or TV), or quit it. In the TUI, press `s` (start/quit) or `b` (Big
Picture) on the Actions tab.

Open **Play on your phone, TV, or another PC** under the card for the pairing
steps. In short: sign in to Steam on the server once through the remote
desktop; install the Steam Link app on the phone or TV and sign in with the
same account; then type the app's 4-digit PIN into Steam on the server. Away
from home, Steam connects through its own servers, so no ports are opened.

If the stream shows a black screen, start the game directly instead of
streaming the desktop or Big Picture. Steam's Remote Play is unreliable on
GNOME Wayland desktops. If streaming at home is slow and `ufw` is on, allow
UDP 27031–27036 and TCP 27036–27037 from your home network. When
Steam is installed, `make up` offers to set this up (or run
`make enable-steam-control` yourself, as the user who logs in to the desktop).

This gives the backend its own SSH key, and `~/.ssh/authorized_keys` limits
that key to one script that accepts only `status`, `start`, and `stop`. Steam
opens on the logged-in desktop, so someone must be logged in. Quitting asks
for confirmation and closes Steam cleanly; it never force-kills a running game.
To revoke access, delete the line ending in `scp-steam-control` from
`~/.ssh/authorized_keys`.

## Low-Latency Stream (Experimental)

An alternative to Guacamole for the physical screen. [Sunshine](https://github.com/LizardByte/Sunshine)
runs on the server, captures the real GNOME screen (KMS), and encodes it on
the GPU. [Moonlight-Web](https://github.com/MrCreativ3001/moonlight-web-stream)
sends it to the browser over WebRTC, with audio. Guacamole keeps working next
to it, so you can compare the two.

Set it up once:

```sh
make install-sunshine   # installs the pinned official package (sudo) and starts it
```

1. On the server, open `https://localhost:47990` (accept the self-signed
   certificate) and create the Sunshine admin login.
2. Run `make stream-up` and open `http://server-ip:8080/stream/`. **The first
   login there creates the Moonlight-Web admin account**, so do it right away.
3. Add a host with address `host.docker.internal`, click it to pair, and
   enter the PIN it shows in Sunshine's web UI (**PIN** tab).
4. Click the host, then **Desktop**.

The dashboard's Remote Desktop page links to it as **Low-latency stream
(beta)**. `make doctor` checks Sunshine, and `make stream-down` stops the
relay.

Limits of the experiment:

- Plain HTTP only, so browsers block Keyboard Lock (Super/Alt-Tab capture)
  and gamepads. These need HTTPS, which is a later step.
- Media goes over UDP 40000–40010 directly to the server's LAN or Tailscale
  address. Moonlight-Web uses host networking so it can offer both. If WebRTC
  cannot connect, it falls back to WebSockets, which is much slower over
  plain HTTP.
- Remove it with `make stream-down` and `sudo apt remove sunshine`.

## Remote Desktop In Detail

The **Remote Desktop** page shows the server's real screen through
**Moonlight** (Sunshine on the server, Moonlight-Web in the browser), which
has the lowest delay. If it does not connect, press **Guacamole** above the
window to switch to the older RDP path; the page remembers your choice in
that browser. **Low-latency stream (beta)** opens Moonlight in its own tab,
and **Open Guacamole** does the same for Guacamole. `make up` starts both.

Use **GNOME Remote Desktop over RDP** to control the actual logged-in Ubuntu
desktop. Use xrdp/XFCE only if you want a separate management session (see
[Separate xrdp/XFCE Session](#separate-xrdpxfce-session)).

### First Guacamole Login

Open:

```text
http://server-ip:8080/guacamole/
```

Log in as `guacadmin` with the password you chose during `make up`. If you
skipped that step, the password is still `guacadmin`; run `make setup-host`
to change it.

### Create The Physical Ubuntu Desktop Connection

`make up` creates this connection for you ("Ubuntu Physical Desktop") as soon
as Guacamole has no RDP connection. Do it by hand only to add or change one.

In Guacamole:

1. Top-right `guacadmin`
2. `Settings`
3. `Connections`
4. `New Connection`

Use these values.

Top section:

```text
Name: Ubuntu Physical Desktop
Location: ROOT
Protocol: RDP
```

Guacamole Proxy Parameters (GUACD):

```text
Hostname: guacd
Port: 4822
Encryption: blank / none
```

Parameters -> Network:

```text
Hostname: host.docker.internal
Port: 3389
```

Parameters -> Authentication:

```text
Username: the username from make enable-physical-screen
Password: the password from make enable-physical-screen
Domain: blank
Security mode: Any
Disable authentication: unchecked
Ignore server certificate: checked
```

Parameters -> Input:

```text
Keyboard layout / server-layout: en-us-qwerty by default, or the Remote keyboard value from dashboard Settings
```

Changing the dashboard's Remote keyboard setting now applies that value to Guacamole's RDP `server-layout` parameter. Reconnect any open Guacamole session before testing keys again.

On phones and other touch devices, the embedded Remote Desktop page sets Guacamole's native browser preferences before loading the iframe:

```text
emulateAbsoluteMouse: false
inputMethod: text
```

This makes Guacamole use Touchpad mode by default, where dragging moves the remote pointer instead of clicking the exact point touched on the phone screen. Use the Touchpad/Touchscreen button on the Remote Desktop page to switch modes; the embedded Guacamole frame reloads after the change.

Mobile browsers need a local input field before they will show the phone keyboard. After placing the remote cursor in a text field, tap the Keyboard button overlaid on the remote frame. The dashboard opens a local phone-keyboard input and forwards typed text/backspace into Guacamole's native text input field.

If the dashboard still shows old code after `git pull`, run:

```sh
make refresh
```

If Guacamole connects and immediately drops with a security-type error, try:

```text
Security mode: TLS
```

Remote Desktop Gateway:

```text
leave everything blank
```

Save it.

Go back to Guacamole Home and click:

```text
Ubuntu Physical Desktop
```

That should open the Ubuntu server desktop in the browser.

## Troubleshooting

### Guacamole Says Disconnected Immediately

Run on the server:

```sh
docker logs --tail=80 scp-guacd
```

If you see:

```text
DNS lookup failed (incorrect hostname?)
```

then `guacd` cannot resolve `host.docker.internal`.

Fix:

```sh
git pull
docker compose --profile remote up -d --force-recreate guacd
make check-remote
```

You need:

```text
ok: host.docker.internal resolves inside guacd
ok: host.docker.internal:3389 reachable from guacd container
```

If you see this in `journalctl --user -u gnome-remote-desktop`:

```text
Client did not advertise support for the Graphics Pipeline
```

then `guacd` is too old for GNOME's physical-screen RDP server.
Use Guacamole/guacd `1.6.0` or newer, then recreate the containers:

```sh
git pull
docker compose pull guacd guacamole
docker compose --profile remote up -d --force-recreate guacd guacamole
make check-remote
```

You want `make check-remote` to show:

```text
info: scp-guacd image is guacamole/guacd:1.6.0
ok: host.docker.internal:3389 reachable from guacd container
ok: host is listening on TCP 3389
```

### `make check-remote` Says RDP Is Not Reachable

Run:

```sh
make enable-physical-screen
make check-remote
```

Also make sure the Ubuntu server is logged into GNOME on the physical screen.

### Guacamole Logs Mention VNC

You created the wrong type of connection.

For this setup, use:

```text
Protocol: RDP
```

Do not use VNC unless you intentionally set up a VNC server.

### Wrong Username Or Password

The Guacamole connection username/password must match what you entered when running:

```sh
make enable-physical-screen
```

It does not have to be your Ubuntu login username unless you chose the same one.

### Terminal Shows `Connection refused` Or Hangs

The host SSH server is not running or not reachable from Docker:

```sh
sudo apt install openssh-server
sudo systemctl enable --now ssh
make doctor
```

If a firewall (ufw) is active, allow SSH from the Docker bridge network as well
as your LAN.

### Terminal Says The Host Key Changed

This happens after reinstalling the server OS. Clear the remembered key:

```sh
make down
docker volume rm server-control-panel_terminal-ssh
make up
```

### Remote Desktop Is Missing After A Reboot

Check that someone is logged in to GNOME on the server, or that automatic login
is enabled (see [After A Reboot](#after-a-reboot)), then run `make doctor`. If
port 3389 is not listening after an automatic login, log in once at the
monitor. Automatic login does not unlock the GNOME keyring, and GNOME Remote
Desktop may keep its RDP credentials there.


## Separate xrdp/XFCE Session

If you want a separate desktop session instead of the physical monitor session:

```sh
make install-host-remote-desktop
make check-remote
```

Then create an RDP connection in Guacamole to:

```text
Hostname: host.docker.internal
Port: 3389
Username: your Ubuntu Linux username
Password: your Ubuntu Linux password
```

xrdp/XFCE is useful for headless management, but it usually does not show the exact physical monitor session.

## Make Commands

`make help` prints the full list. The main ones:

| Command | What it does |
| --- | --- |
| `make setup` | Only create `.env` and the Guacamole schema (`make up` does this too) |
| `make up` | Set up and start everything; asks about any host step still missing |
| `make up-lite` | Start everything except remote desktop (Guacamole, stream); stops those |
| `make setup-host` | Ask again about every host step, including skipped ones |
| `make down` | Stop everything; keeps volumes and data |
| `make status` | Show container status |
| `make doctor` | Check boot autostart, terminal SSH, and the remote desktop path |
| `make logs` | Follow logs |
| `make tui` | Deprecated: open the terminal UI |
| `make refresh` | Force-recreate dashboard containers after an update |
| `make enable-physical-screen` | Share the logged-in GNOME monitor over RDP |
| `make enable-steam-control` | Let the dashboard start and quit Steam (Actions page) |
| `make check-remote` | Check only the Guacamole-to-RDP path |
| `make apply-remote-input` | Reapply the saved remote keyboard layout to Guacamole |
| `make test` | Run backend and frontend tests in containers |
| `make test-tui` | Deprecated: run the terminal UI tests |
| `make install-sunshine` | Experimental: install and start Sunshine on the host (sudo) |
| `make stream-up` / `make stream-down` | Experimental: start/stop Moonlight-Web at `/stream/` |
| `make backup` | Archive config, data, and `.env` into `backups/` |

`make shutdown` and `make maintenance-stop` are older names for `make down`.

## Development Without Host npm

Frontend production builds run inside Docker, in the frontend Dockerfile's
`node:22-alpine` build stage. Use `make up` or `make build` to rebuild. A
live-reload development container is not set up yet.

## Ports

Browser/client connects to:

- Dashboard: `http://server-ip:8080`
- Terminal through dashboard: `http://server-ip:8080/terminal/`
- Guacamole through dashboard: `http://server-ip:8080/guacamole/`
- Guacamole direct: `http://127.0.0.1:8081/guacamole/` (localhost only by default)

The containers connect to the host at:

- `host.docker.internal:3389` (RDP, from guacd)
- `host.docker.internal:22` (SSH, from the terminal)

Optional:

- Portainer: `https://127.0.0.1:9443` (localhost only by default)
- Cockpit: `https://server-ip:9090`

## Project Planning And Agent Handoff

- [`PLAN.md`](PLAN.md) is the milestone status registry.
- Each file under [`guidelines/milestones/`](guidelines/milestones/) is one
  self-contained milestone.
- [`handoff.md`](handoff.md) is the current product and operational context.
- [`AGENTS.md`](AGENTS.md) and [`guidelines/`](guidelines/) define the agent
  workflow and project rules.
