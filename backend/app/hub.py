"""Website hub: the websites on this server plus bookmarks from the internet.

Once a day the backend reads the host's listening TCP sockets through the
read-only /host-root view, asks each open port for its front page, and records
the ones that answer with a web page, named after the page title or else the
Docker container. Names, tags, and hidden flags set by the user survive every
scan. Sites whose port closes stay in the list as offline so they keep those.

State is one JSON file in the data volume, replaced atomically. A plain file is
enough for a few dozen sites; use SQLite if this ever needs real queries.
"""

from __future__ import annotations

import html
import http.client
import ipaddress
import json
import logging
import os
import re
import socket
import ssl
import struct
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, NamedTuple
from urllib.parse import urljoin, urlsplit

from fastapi import HTTPException, status

from .docker_control import get_client
from .models import HubOtherPort, HubSettings, HubSite, HubSiteCreate, HubSiteUpdate, HubState

log = logging.getLogger(__name__)

STORE = Path(os.environ.get("DATA_DIR", "data")) / "hub.json"
HOST_ROOT = Path(os.environ.get("HOST_ROOT", "/host-root"))
# This dashboard should not list itself; the title covers Docker being unavailable.
BRAND = "RonnyHub"
DASHBOARD_CONTAINER = "scp-proxy"
SCAN_INTERVAL = 24 * 3600
PROBE_HOST = "host.docker.internal"  # the host, seen from the backend container
PROBE_TIMEOUT = 3
PROBE_BODY_LIMIT = 64 * 1024
PROBE_BODY_SECONDS = 5
MAX_REDIRECTS = 3
NAME_LIMIT = 80
TAG_LIMIT = 30
MAX_TAGS = 20

# Never sent an HTTP request: not web servers, and some log garbage input as an
# attack (fail2ban on SSH could ban the Docker bridge).
NON_WEB_PORTS = {
    21, 22, 23, 25, 53, 110, 139, 143, 389, 445, 465, 587, 631, 636, 993, 995, 1433, 1883, 3306, 3389, 5432, 5672,
    5900, 5901, 6379, 11211, 27017,
}
VIRTUAL_INTERFACE = re.compile(r"^(docker|br-|virbr|veth)")
# Page titles that say nothing about the site; the container name is better.
GENERIC_TITLES = {
    "", "401 unauthorized", "403 forbidden", "apache2 ubuntu default page: it works", "create next app", "document",
    "gradio", "home", "index", "it works!", "nginx", "react app", "streamlit", "untitled", "vite + react",
    "vite + react + ts", "vite + vue", "vite + vue + ts", "vite app", "welcome", "welcome to nginx!",
}
GENERIC_SERVICES = {"app", "client", "front", "frontend", "ui", "web", "webapp", "website", "www"}
LOGIN_PREFIX = re.compile(r"^(sign[ -]?in|log[ -]?in)\s*[·|:\-–—]\s*", re.IGNORECASE)
TITLE = re.compile(rb"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
HOST_LOCAL = re.compile(r"\|-- (\d+\.\d+\.\d+\.\d+)")

_store_lock = threading.Lock()
_scan_lock = threading.Lock()
_started = False


class ProbeResult(NamedTuple):
    website: bool
    scheme: str
    title: str
    note: str


class Container(NamedTuple):
    name: str  # the Docker container name
    label: str  # readable site name made from its Compose project


# --- What the host is called and which ports it listens on


def _read_host(path: str) -> str:
    try:
        return (HOST_ROOT / path).read_text(errors="replace")
    except OSError:
        return ""


def detected_name() -> str:
    lines = _read_host("etc/hostname").split()
    return lines[0] if lines else ""


def _ipv4(hex_le: str) -> str:
    return socket.inet_ntoa(struct.pack("<I", int(hex_le, 16)))


def _host_networks() -> tuple[list[Any], list[Any]]:
    """(networks on the default route's interface, networks on virtual bridges)."""
    routes = []
    default_interface = None
    for line in _read_host("proc/1/net/route").splitlines()[1:]:
        fields = line.split()
        if len(fields) < 8:
            continue
        if fields[1] == "00000000":
            default_interface = fields[0]
        else:
            routes.append((fields[0], ipaddress.ip_network(f"{_ipv4(fields[1])}/{_ipv4(fields[7])}", strict=False)))
    lan = [network for interface, network in routes if interface == default_interface]
    virtual = [network for interface, network in routes if VIRTUAL_INTERFACE.match(interface)]
    return lan, virtual


def detected_ips() -> list[str]:
    """The host's own IPv4 addresses that other devices can reach, LAN first.
    A Tailscale address has no route in the main table, so it counts as reachable."""
    lan, virtual = _host_networks()
    local: dict[str, None] = {}
    last = None
    for line in _read_host("proc/1/net/fib_trie").splitlines():
        match = HOST_LOCAL.search(line)
        if match:
            last = match.group(1)
        elif "/32 host LOCAL" in line and last:
            local[last] = None
    addresses = [ipaddress.ip_address(value) for value in local]
    usable = [ip for ip in addresses if not ip.is_loopback and not any(ip in network for network in virtual)]
    usable.sort(key=lambda ip: not any(ip in network for network in lan))
    return [str(ip) for ip in usable]


def parse_listeners(text: str) -> list[tuple[Any, int]]:
    """(bound address, port) of each listening socket in /proc/net/tcp or tcp6."""
    listeners = []
    for line in text.splitlines()[1:]:
        fields = line.split()
        if len(fields) < 4 or fields[3] != "0A":  # 0A = LISTEN
            continue
        address, port = fields[1].split(":")
        if len(address) == 8:
            parsed: Any = ipaddress.ip_address(_ipv4(address))
        else:
            words = struct.pack("<4I", *(int(address[index:index + 8], 16) for index in range(0, 32, 8)))
            parsed = ipaddress.IPv6Address(words)
            parsed = parsed.ipv4_mapped or parsed
        listeners.append((parsed, int(port, 16)))
    return listeners


def _probe_target(address: Any, virtual: list[Any]) -> str | None:
    """Where the backend can reach a listener, or None if other devices cannot."""
    if address.is_unspecified:
        return PROBE_HOST
    if address.is_loopback or address.is_link_local or any(address in network for network in virtual):
        return None
    return str(address)


def _site_label(project: str | None, service: str | None, container: str) -> str:
    def pretty(text: str) -> str:
        return re.sub(r"[-_.\s]+", " ", text).strip().title()

    if project and service:
        return pretty(project) if service.lower() in GENERIC_SERVICES else pretty(f"{project} {service}")
    return pretty(container)


def _running_containers() -> list[Any]:
    try:
        return get_client().containers.list()
    except Exception:
        log.info("Docker is unavailable; naming sites without it")
        return []


def open_ports() -> tuple[dict[int, str], dict[int, Container]]:
    """Ports other devices can reach ({port: address to probe}) and which
    container publishes each. Docker's published ports are added because they
    have no listening socket when Docker's userland proxy is turned off."""
    _, virtual = _host_networks()
    targets: dict[int, str] = {}
    for name in ("tcp", "tcp6"):
        for address, port in parse_listeners(_read_host(f"proc/1/net/{name}")):
            target = _probe_target(address, virtual)
            if target == PROBE_HOST:
                targets[port] = target
            elif target:
                targets.setdefault(port, target)

    containers: dict[int, Container] = {}
    for container in _running_containers():
        labels = container.labels
        info = Container(
            container.name,
            _site_label(labels.get("com.docker.compose.project"), labels.get("com.docker.compose.service"), container.name),
        )
        published = container.attrs.get("NetworkSettings", {}).get("Ports") or {}
        for key, bindings in published.items():
            if not key.endswith("/tcp"):
                continue
            for binding in bindings or []:
                port = int(binding["HostPort"])
                containers[port] = info
                target = _probe_target(ipaddress.ip_address(binding.get("HostIp") or "0.0.0.0"), virtual)
                if target:
                    targets.setdefault(port, target)
    return targets, containers


# --- Asking a port for its front page


def clean_title(raw: bytes) -> str:
    title = html.unescape(raw.decode("utf-8", errors="replace"))
    title = LOGIN_PREFIX.sub("", " ".join(title.split()))
    return title[:NAME_LIMIT].strip()


def _get(scheme: str, host: str, port: int, path: str) -> tuple[int, http.client.HTTPMessage, bytes]:
    if scheme == "https":
        # Home services use self-signed certificates, and this only reads a title.
        connection: http.client.HTTPConnection = http.client.HTTPSConnection(
            host, port, timeout=PROBE_TIMEOUT, context=ssl._create_unverified_context()
        )
    else:
        connection = http.client.HTTPConnection(host, port, timeout=PROBE_TIMEOUT)
    try:
        # Host: localhost passes the allowed-hosts checks of dev servers such as Vite.
        connection.request("GET", path, headers={"Host": f"localhost:{port}", "User-Agent": BRAND, "Accept": "text/html"})
        response = connection.getresponse()
        body = b""
        if "html" in response.getheader("Content-Type", "").lower():
            deadline = time.monotonic() + PROBE_BODY_SECONDS
            while len(body) < PROBE_BODY_LIMIT and time.monotonic() < deadline and not TITLE.search(body):
                chunk = response.read1(8192)
                if not chunk:
                    break
                body += chunk
        return response.status, response.headers, body
    finally:
        connection.close()


def _visit(scheme: str, host: str, port: int) -> tuple[bool, str]:
    """(is this a website, its title), following redirects within the same port."""
    current_scheme, path = scheme, "/"
    for _ in range(MAX_REDIRECTS + 1):
        code, headers, body = _get(current_scheme, host, port, path)
        location = headers.get("Location")
        if code in (301, 302, 303, 307, 308) and location:
            target = urlsplit(urljoin(f"{current_scheme}://localhost:{port}{path}", location))
            if target.hostname != "localhost" or target.port not in (None, port) or target.scheme not in ("http", "https"):
                # It sends browsers elsewhere (often a login server), so the title is unknown.
                return True, ""
            current_scheme, path = target.scheme, (target.path or "/") + (f"?{target.query}" if target.query else "")
            continue
        is_html = "html" in headers.get("Content-Type", "").lower()
        if (is_html and (code < 400 or code in (401, 403))) or (code == 401 and headers.get("WWW-Authenticate")):
            match = TITLE.search(body)
            return True, clean_title(match.group(1)) if match else ""
        return False, ""
    return True, ""


def probe(host: str, port: int) -> ProbeResult:
    note = "No web server answered"
    for scheme in ("http", "https"):
        try:
            website, title = _visit(scheme, host, port)
        except (OSError, http.client.HTTPException, ValueError):
            continue
        if website:
            return ProbeResult(True, scheme, title, "")
        note = "Answers HTTP, but with no web page (an API?)"
    return ProbeResult(False, "http", "", note)


def _site_name(title: str, container: Container | None, port: int) -> str:
    if title.casefold() not in GENERIC_TITLES:
        return title
    return container.label if container else f"Port {port}"


def discover() -> tuple[dict[int, dict[str, Any]], list[dict[str, Any]], set[int]]:
    """(websites by port, other open ports, every open port)."""
    targets, containers = open_ports()
    to_probe = [port for port in sorted(targets) if port not in NON_WEB_PORTS]
    with ThreadPoolExecutor(max_workers=16) as pool:
        results = dict(zip(to_probe, pool.map(lambda port: probe(targets[port], port), to_probe)))

    found: dict[int, dict[str, Any]] = {}
    other: list[dict[str, Any]] = []
    for port in sorted(targets):
        container = containers.get(port)
        container_name = container.name if container else None
        result = results.get(port)
        if result is None:
            continue
        if not result.website:
            other.append({"port": port, "note": result.note, "container": container_name})
        elif result.title != BRAND and container_name != DASHBOARD_CONTAINER:
            found[port] = {
                "scheme": result.scheme,
                "auto_name": _site_name(result.title, container, port),
                "container": container_name,
            }
    return found, other, set(targets)


# --- The saved list


def _load() -> dict[str, Any]:
    empty: dict[str, Any] = {"last_scan": None, "sites": [], "other_ports": []}
    try:
        return {**empty, **json.loads(STORE.read_text())}
    except FileNotFoundError:
        return empty
    except (OSError, ValueError):
        # Keep the unreadable file for inspection instead of overwriting it.
        log.exception("Cannot read %s; starting a new list", STORE)
        STORE.replace(STORE.with_suffix(".json.bad"))
        return empty


def _save(store: dict[str, Any]) -> None:
    STORE.parent.mkdir(parents=True, exist_ok=True)
    temporary = STORE.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(store, indent=1))
    temporary.replace(STORE)


def _new_site(site_id: str, kind: str, now: int, **fields: Any) -> dict[str, Any]:
    site = {
        "id": site_id, "kind": kind, "port": None, "scheme": "http", "url": "", "name": "", "auto_name": "",
        "container": None, "tags": [], "online": True, "hidden": False, "manual": False,
        "first_seen": now, "last_seen": now, "visits": 0,
    }
    site.update(fields)
    return site


def scan() -> None:
    """Find the websites now. A scan already running is waited for, not repeated."""
    if not _scan_lock.acquire(blocking=False):
        with _scan_lock:
            return
    try:
        found, other, ports = discover()
        now = int(time.time())
        with _store_lock:
            store = _load()
            by_port = {site["port"]: site for site in store["sites"] if site["kind"] == "server"}
            for port, page in found.items():
                site = by_port.get(port)
                if site is None:
                    site = _new_site(f"port-{port}", "server", now, port=port)
                    store["sites"].append(site)
                    by_port[port] = site
                site.update(page)
                site["last_seen"] = now
            for port, site in by_port.items():
                # A port the user added by hand counts when it merely listens: it may be an API.
                site["online"] = port in found or (site["manual"] and port in ports)
            store["other_ports"] = other
            store["last_scan"] = now
            _save(store)
    finally:
        _scan_lock.release()


def _scan_daily() -> None:
    while True:
        last_scan = _load().get("last_scan") or 0
        due_in = last_scan + SCAN_INTERVAL - time.time()
        if due_in > 0:
            # Short naps: Scan now moves the next daily scan further away.
            time.sleep(min(due_in, 3600))
            continue
        try:
            scan()
        except Exception:
            log.exception("Website scan failed")
            time.sleep(3600)


def start() -> None:
    global _started
    if _started:
        return
    _started = True
    threading.Thread(target=_scan_daily, daemon=True, name="hub-scan").start()


def server_address(settings: HubSettings) -> str:
    """How links reach this server: by name or by IP, whichever Settings asks for."""
    ips = detected_ips()
    name = settings.host_name or detected_name()
    ip = settings.host_ip or (ips[0] if ips else "")
    first, second = (ip, name) if settings.address_mode == "ip" else (name, ip)
    return first or second or "localhost"


def _public_site(site: dict[str, Any], address: str) -> HubSite:
    if site["kind"] == "internet":
        url = site["url"]
        shown = (urlsplit(url).hostname or url).removeprefix("www.")
    else:
        host = f"[{address}]" if ":" in address else address
        shown = f"{host}:{site['port']}"
        url = f"{site['scheme']}://{shown}"
    return HubSite(
        **{key: site[key] for key in ("id", "kind", "port", "auto_name", "container", "tags", "online", "hidden", "manual", "first_seen", "last_seen", "visits")},
        name=site["name"] or site["auto_name"],
        custom_name=site["name"],
        url=url,
        address=shown,
    )


def state(settings: HubSettings) -> HubState:
    with _store_lock:
        store = _load()
    address = server_address(settings)
    last_scan = store["last_scan"]
    server_ports = {site["port"] for site in store["sites"] if site["kind"] == "server"}
    return HubState(
        address=address,
        address_mode=settings.address_mode,
        detected_name=detected_name(),
        detected_ips=detected_ips(),
        last_scan=last_scan,
        next_scan=last_scan + SCAN_INTERVAL if last_scan else None,
        scanning=_scan_lock.locked(),
        sites=[_public_site(site, address) for site in store["sites"]],
        other_ports=[HubOtherPort(**item) for item in store["other_ports"] if item["port"] not in server_ports],
    )


# --- Changes from the Websites page


def _bad_request(message: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=message)


def normalize_url(raw: str) -> str:
    """The trust boundary for hrefs: only http(s) URLs ever reach the page."""
    url = raw.strip()
    if "://" not in url:
        url = f"https://{url}"
    try:
        parts = urlsplit(url)
        parts.port  # raises ValueError when the port is not a number
    except ValueError as exc:
        raise _bad_request("That is not a valid website address") from exc
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname or len(url) > 500 or re.search(r"[\s<>\"]", url):
        raise _bad_request("That is not a valid website address")
    return url


def _clean_tags(tags: list[str], sites: list[dict[str, Any]]) -> list[str]:
    """Trimmed and unique, spelled the way the tag already exists on another site."""
    existing = {tag.casefold(): tag for site in sites for tag in site["tags"]}
    clean: dict[str, str] = {}
    for tag in tags:
        text = " ".join(tag.split())[:TAG_LIMIT].strip()
        if text:
            clean.setdefault(text.casefold(), existing.get(text.casefold(), text))
    return list(clean.values())[:MAX_TAGS]


def _find(store: dict[str, Any], site_id: str) -> dict[str, Any]:
    for site in store["sites"]:
        if site["id"] == site_id:
            return site
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Website not found")


def add_site(new: HubSiteCreate) -> None:
    now = int(time.time())
    name = new.name.strip()[:NAME_LIMIT]
    with _store_lock:
        store = _load()
        tags = _clean_tags(new.tags, store["sites"])
        if new.kind == "internet":
            url = normalize_url(new.url)
            if any(site["url"] == url for site in store["sites"]):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="That website is already in the hub")
            auto_name = (urlsplit(url).hostname or url).removeprefix("www.")
            store["sites"].append(_new_site(f"web-{uuid.uuid4().hex[:12]}", "internet", now, url=url, name=name, auto_name=auto_name, tags=tags))
        else:
            if new.port is None or not 1 <= new.port <= 65535:
                raise _bad_request("The port must be a number from 1 to 65535")
            if new.scheme not in ("http", "https"):
                raise _bad_request("Use http or https")
            site = next((item for item in store["sites"] if item["kind"] == "server" and item["port"] == new.port), None)
            if site is None:
                site = _new_site(f"port-{new.port}", "server", now, port=new.port, auto_name=f"Port {new.port}")
                store["sites"].append(site)
            site.update(manual=True, hidden=False, scheme=new.scheme, online=True, tags=tags or site["tags"], name=name or site["name"])
        _save(store)


def update_site(site_id: str, update: HubSiteUpdate) -> None:
    with _store_lock:
        store = _load()
        site = _find(store, site_id)
        if update.name is not None:
            site["name"] = update.name.strip()[:NAME_LIMIT]
        if update.tags is not None:
            others = [item for item in store["sites"] if item is not site]
            site["tags"] = _clean_tags(update.tags, others)
        if update.hidden is not None:
            site["hidden"] = update.hidden
        if update.url is not None:
            if site["kind"] != "internet":
                raise _bad_request("Only internet websites have an editable address")
            site["url"] = normalize_url(update.url)
            site["auto_name"] = (urlsplit(site["url"]).hostname or site["url"]).removeprefix("www.")
        _save(store)


def delete_site(site_id: str) -> None:
    """A found site would come back at the next scan, so that one is hidden instead."""
    with _store_lock:
        store = _load()
        site = _find(store, site_id)
        if site["manual"] or site["kind"] == "internet":
            store["sites"].remove(site)
        else:
            site["hidden"] = True
        _save(store)


def record_visit(site_id: str) -> None:
    with _store_lock:
        store = _load()
        _find(store, site_id)["visits"] += 1
        _save(store)
