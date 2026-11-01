import http.server
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException

from app import config, hub
from app.models import DashboardSettingsUpdate, HubSettings, HubSiteCreate, HubSiteUpdate


ROUTES = (
    "Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\n"
    "enp34s0\t00000000\t0100A8C0\t0003\t0\t0\t100\t00000000\n"
    "docker0\t000011AC\t00000000\t0001\t0\t0\t0\t0000FFFF\n"
    "enp34s0\t0000A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\n"
    "virbr0\t007AA8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\n"
)
FIB_TRIE = """Main:
  +-- 0.0.0.0/0 3 0 5
     |-- 100.64.0.9
        /32 host LOCAL
     |-- 127.0.0.1
        /32 host LOCAL
     |-- 172.17.0.1
        /32 host LOCAL
     |-- 192.168.0.0
        /24 link UNICAST
     |-- 192.168.0.170
        /32 host LOCAL
     |-- 192.168.122.1
        /32 host LOCAL
"""
TCP_HEADER = "  sl  local_address rem_address   st tx_queue rx_queue\n"


def tcp_line(address: str, state: str = "0A") -> str:
    return f"   0: {address} 00000000:0000 {state} 00000000:00000000\n"


class HostView(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        (root / "etc").mkdir()
        (root / "proc/1/net").mkdir(parents=True)
        (root / "etc/hostname").write_text("ronny-server\n")
        (root / "proc/1/net/route").write_text(ROUTES)
        (root / "proc/1/net/fib_trie").write_text(FIB_TRIE)
        (root / "proc/1/net/tcp").write_text(
            TCP_HEADER
            + tcp_line("00000000:1435")  # 0.0.0.0:5173
            + tcp_line("0100007F:2AF8")  # 127.0.0.1:11000, this machine only
            + tcp_line("010011AC:1F9B")  # 172.17.0.1:8091, the Docker bridge only
            + tcp_line("AA00A8C0:2710")  # 192.168.0.170:10000, the LAN address only
            + tcp_line("00000000:0050", state="01")  # established, not listening
        )
        (root / "proc/1/net/tcp6").write_text(
            TCP_HEADER
            + tcp_line("00000000000000000000000000000000:1F40")  # [::]:8000
            + tcp_line("00000000000000000000000001000000:0277")  # [::1]:631
        )
        patcher = mock.patch.object(hub, "HOST_ROOT", root)
        patcher.start()
        self.addCleanup(patcher.stop)
        store = mock.patch.object(hub, "STORE", root / "hub.json")
        store.start()
        self.addCleanup(store.stop)
        containers = mock.patch.object(hub, "_running_containers", return_value=[])
        containers.start()
        self.addCleanup(containers.stop)


class DetectionTest(HostView):
    def test_hostname_and_reachable_ips_lan_first(self):
        self.assertEqual(hub.detected_name(), "ronny-server")
        self.assertEqual(hub.detected_ips(), ["192.168.0.170", "100.64.0.9"])

    def test_only_ports_other_devices_can_reach(self):
        targets, _ = hub.open_ports()
        self.assertEqual(targets, {5173: hub.PROBE_HOST, 8000: hub.PROBE_HOST, 10000: "192.168.0.170"})

    def test_published_docker_ports_are_named_after_the_compose_project(self):
        container = mock.Mock()
        container.name = "teacher_assistant-frontend-1"
        container.labels = {"com.docker.compose.project": "teacher_assistant", "com.docker.compose.service": "frontend"}
        container.attrs = {"NetworkSettings": {"Ports": {
            "5173/tcp": [{"HostIp": "0.0.0.0", "HostPort": "5173"}],
            "9000/tcp": [{"HostIp": "0.0.0.0", "HostPort": "9000"}],
            "8001/tcp": [{"HostIp": "127.0.0.1", "HostPort": "8001"}],
            "53/udp": [{"HostIp": "0.0.0.0", "HostPort": "53"}],
            "5432/tcp": None,
        }}}
        with mock.patch.object(hub, "_running_containers", return_value=[container]):
            targets, containers = hub.open_ports()
        self.assertIn(9000, targets)  # no listening socket when the userland proxy is off
        self.assertNotIn(8001, targets)
        self.assertNotIn(53, targets)
        self.assertEqual(containers[5173].label, "Teacher Assistant")

    def test_address_follows_the_setting(self):
        self.assertEqual(hub.server_address(HubSettings()), "ronny-server")
        self.assertEqual(hub.server_address(HubSettings(address_mode="ip")), "192.168.0.170")
        self.assertEqual(hub.server_address(HubSettings(host_name="ronny-server.local")), "ronny-server.local")
        self.assertEqual(hub.server_address(HubSettings(address_mode="ip", host_ip="100.64.0.9")), "100.64.0.9")


class FakeSite(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        replies = {
            "/": self.server.front_page,
            "/login": (200, {"Content-Type": "text/html"}, b"<html><title>Sign in \xc2\xb7 Overleaf &amp; co</title>"),
        }
        code, headers, body = replies.get(self.path, (404, {}, b""))
        self.send_response(code)
        for key, value in headers.items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class ProbeTest(unittest.TestCase):
    def probe(self, front_page) -> hub.ProbeResult:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeSite)
        server.front_page = front_page
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return hub.probe("127.0.0.1", server.server_port)

    def test_html_page_gives_its_title(self):
        result = self.probe((200, {"Content-Type": "text/html"}, b"<html><head><title>\n Teacher Assistant </title>"))
        self.assertEqual((result.website, result.scheme, result.title), (True, "http", "Teacher Assistant"))

    def test_json_api_is_not_a_website(self):
        result = self.probe((200, {"Content-Type": "application/json"}, b"{}"))
        self.assertFalse(result.website)
        self.assertIn("no web page", result.note)
        self.assertFalse(self.probe((401, {"Content-Type": "application/json"}, b"{}")).website)

    def test_login_page_counts_and_redirects_are_followed(self):
        result = self.probe((302, {"Location": "/login"}, b""))
        self.assertTrue(result.website)
        self.assertEqual(result.title, "Overleaf & co")

    def test_basic_auth_counts_and_404_does_not(self):
        self.assertTrue(self.probe((401, {"WWW-Authenticate": "Basic"}, b"")).website)
        self.assertFalse(self.probe((404, {"Content-Type": "text/html"}, b"<title>Nope</title>")).website)

    def test_redirect_to_another_host_counts_without_a_title(self):
        result = self.probe((302, {"Location": "https://login.example.com/"}, b""))
        self.assertEqual((result.website, result.title), (True, ""))

    def test_silent_or_closed_port_is_not_a_website(self):
        self.assertFalse(hub.probe("127.0.0.1", 1).website)

    def test_generic_titles_fall_back_to_the_container_then_the_port(self):
        container = hub.Container("x", "Teacher Assistant")
        self.assertEqual(hub._site_name("Vite + React", container, 5173), "Teacher Assistant")
        self.assertEqual(hub._site_name("Chef Assistant", container, 5173), "Chef Assistant")
        self.assertEqual(hub._site_name("", None, 5173), "Port 5173")


class ScanTest(HostView):
    def scan_with(self, found, other=(), ports=None):
        with mock.patch.object(hub, "discover", return_value=(found, list(other), set(ports if ports is not None else found))):
            hub.scan()

    def page(self, name):
        return {"scheme": "http", "auto_name": name, "container": None}

    def sites(self):
        return {site.id: site for site in hub.state(HubSettings()).sites}

    def test_new_port_appears_and_links_use_the_address_setting(self):
        self.scan_with({5173: self.page("Teacher Assistant")})
        site = self.sites()["port-5173"]
        self.assertEqual((site.name, site.url, site.address), ("Teacher Assistant", "http://ronny-server:5173", "ronny-server:5173"))
        by_ip = hub.state(HubSettings(address_mode="ip")).sites[0]
        self.assertEqual(by_ip.url, "http://192.168.0.170:5173")

    def test_user_changes_survive_rescans_and_closed_ports_stay_offline(self):
        self.scan_with({5173: self.page("Teacher Assistant")})
        hub.update_site("port-5173", HubSiteUpdate(name="School", tags=["Work"]))
        self.scan_with({5173: self.page("New Title")})
        site = self.sites()["port-5173"]
        self.assertEqual((site.name, site.auto_name, site.tags, site.online), ("School", "New Title", ["Work"], True))
        self.scan_with({})
        site = self.sites()["port-5173"]
        self.assertEqual((site.name, site.tags, site.online), ("School", ["Work"], False))
        self.scan_with({5173: self.page("New Title")})
        self.assertTrue(self.sites()["port-5173"].online)

    def test_deleting_a_found_site_hides_it_for_good(self):
        self.scan_with({5173: self.page("Teacher Assistant")})
        hub.delete_site("port-5173")
        self.scan_with({5173: self.page("Teacher Assistant")})
        self.assertTrue(self.sites()["port-5173"].hidden)
        hub.update_site("port-5173", HubSiteUpdate(hidden=False))
        self.assertFalse(self.sites()["port-5173"].hidden)

    def test_a_port_added_by_hand_is_online_while_it_listens(self):
        other = [{"port": 8000, "note": "no web page", "container": None}]
        self.scan_with({}, other, ports={8000})
        self.assertEqual(hub.state(HubSettings()).other_ports[0].port, 8000)
        hub.add_site(HubSiteCreate(kind="server", port=8000, name="Teacher API", tags=["api"]))
        self.scan_with({}, other, ports={8000})
        state = hub.state(HubSettings())
        self.assertEqual(state.other_ports, [])
        self.assertTrue(self.sites()["port-8000"].online)
        self.scan_with({}, ports=set())
        self.assertFalse(self.sites()["port-8000"].online)
        hub.delete_site("port-8000")
        self.assertNotIn("port-8000", self.sites())

    def test_scan_time_decides_the_next_one(self):
        self.assertIsNone(hub.state(HubSettings()).last_scan)
        self.scan_with({})
        state = hub.state(HubSettings())
        self.assertEqual(state.next_scan, state.last_scan + 24 * 3600)

    def test_real_discovery_with_fake_probes(self):
        replies = {
            5173: hub.ProbeResult(True, "http", "Teacher Assistant", ""),
            8000: hub.ProbeResult(False, "http", "", "no web page"),
            10000: hub.ProbeResult(True, "https", hub.BRAND, ""),
        }
        with mock.patch.object(hub, "probe", side_effect=lambda host, port: replies[port]):
            found, other, ports = hub.discover()
        self.assertEqual(list(found), [5173])  # the dashboard does not list itself
        self.assertEqual([item["port"] for item in other], [8000])
        self.assertEqual(ports, {5173, 8000, 10000})

    def test_known_non_web_ports_get_no_request_and_are_not_listed(self):
        with (Path(hub.HOST_ROOT) / "proc/1/net/tcp").open("a") as handle:
            handle.write(tcp_line("00000000:0016"))  # SSH
        with mock.patch.object(hub, "probe", return_value=hub.ProbeResult(False, "http", "", "none")) as probe:
            _, other, _ = hub.discover()
        self.assertNotIn(22, [call.args[1] for call in probe.call_args_list])
        self.assertNotIn(22, [item["port"] for item in other])


class DailyScanTest(HostView):
    class Stop(BaseException):
        """Leaves the endless loop; not an Exception, which the loop catches and retries."""

    def run_loop(self):
        """One pass of the daily loop; returns (scanned, seconds slept)."""
        with mock.patch.object(hub, "scan", side_effect=self.Stop) as scan, mock.patch.object(hub.time, "sleep", side_effect=self.Stop) as sleep:
            with self.assertRaises(self.Stop):
                hub._scan_daily()
        return scan.called, sleep.call_args.args[0] if sleep.called else None

    def test_scans_at_first_start(self):
        self.assertEqual(self.run_loop(), (True, None))

    def test_a_failed_scan_retries_an_hour_later(self):
        with mock.patch.object(hub, "scan", side_effect=RuntimeError), mock.patch.object(hub.time, "sleep", side_effect=self.Stop) as sleep:
            with self.assertRaises(self.Stop):
                hub._scan_daily()
        self.assertEqual(sleep.call_args.args[0], 3600)

    def test_a_recent_scan_waits_and_a_day_old_one_runs(self):
        now = 1_800_000_000
        with mock.patch.object(hub.time, "time", return_value=now):
            hub._save({"last_scan": now - 23 * 3600, "sites": [], "other_ports": []})
            scanned, slept = self.run_loop()
            self.assertFalse(scanned)
            self.assertLessEqual(slept, 3600)
            hub._save({"last_scan": now - 24 * 3600, "sites": [], "other_ports": []})
            self.assertTrue(self.run_loop()[0])


class InternetSiteTest(HostView):
    def test_adds_https_and_uses_the_domain_as_default_name(self):
        hub.add_site(HubSiteCreate(kind="internet", url="www.example.com/docs"))
        site = hub.state(HubSettings()).sites[0]
        self.assertEqual((site.url, site.name, site.address, site.kind), ("https://www.example.com/docs", "example.com", "example.com", "internet"))

    def test_refuses_anything_that_is_not_a_web_address(self):
        for bad in ("javascript:alert(1)", "javascript://x/%0aalert(1)", "ftp://example.com", "file:///etc/passwd", "http://", "https://a b", 'https://a"b.com', ""):
            with self.subTest(bad), self.assertRaises(HTTPException):
                hub.add_site(HubSiteCreate(kind="internet", url=bad))

    def test_refuses_duplicates_and_bad_ports(self):
        hub.add_site(HubSiteCreate(kind="internet", url="https://example.com"))
        with self.assertRaises(HTTPException) as caught:
            hub.add_site(HubSiteCreate(kind="internet", url="https://example.com"))
        self.assertEqual(caught.exception.status_code, 409)
        for port in (None, 0, 70000):
            with self.subTest(port), self.assertRaises(HTTPException):
                hub.add_site(HubSiteCreate(kind="server", port=port))

    def test_tags_are_trimmed_unique_and_keep_the_existing_spelling(self):
        hub.add_site(HubSiteCreate(kind="internet", url="https://a.example", tags=["AI Tools"]))
        hub.add_site(HubSiteCreate(kind="internet", url="https://b.example", tags=[" ai  tools ", "AI tools", "", "Docs"]))
        self.assertEqual(hub.state(HubSettings()).sites[1].tags, ["AI Tools", "Docs"])

    def test_clearing_a_custom_name_goes_back_to_the_found_one(self):
        hub.add_site(HubSiteCreate(kind="internet", url="https://example.com", name="Mine"))
        site = hub.state(HubSettings()).sites[0]
        self.assertEqual(site.name, "Mine")
        hub.update_site(site.id, HubSiteUpdate(name=""))
        self.assertEqual(hub.state(HubSettings()).sites[0].name, "example.com")

    def test_visits_count_and_unknown_sites_are_refused(self):
        hub.add_site(HubSiteCreate(kind="internet", url="https://example.com"))
        site = hub.state(HubSettings()).sites[0]
        hub.record_visit(site.id)
        hub.record_visit(site.id)
        self.assertEqual(hub.state(HubSettings()).sites[0].visits, 2)
        with self.assertRaises(HTTPException) as caught:
            hub.record_visit("missing")
        self.assertEqual(caught.exception.status_code, 404)

    def test_an_unreadable_store_is_kept_aside(self):
        hub.STORE.write_text("{not json")
        self.assertEqual(hub.state(HubSettings()).sites, [])
        self.assertTrue(hub.STORE.with_suffix(".json.bad").exists())


class SettingsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        for name, value in (("DATA_DIR", root), ("SETTINGS_OVERRIDE", root / "settings.override.yml"), ("CONFIG_DIR", root)):
            patcher = mock.patch.object(config, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_address_settings_are_saved_and_survive_saves_without_them(self):
        config.save_dashboard_settings(DashboardSettingsUpdate(hub=HubSettings(address_mode="ip", host_ip="192.168.0.170")))
        config.save_dashboard_settings(DashboardSettingsUpdate(server_name="Box"))
        loaded = config.load_dashboard_settings()
        self.assertEqual((loaded.server_name, loaded.hub.address_mode, loaded.hub.host_ip), ("Box", "ip", "192.168.0.170"))

    def test_defaults_to_the_name(self):
        self.assertEqual(config.load_dashboard_settings().hub, HubSettings())

    def test_bad_addresses_are_refused(self):
        for bad in (HubSettings(host_name="evil/path"), HubSettings(host_name="a b"), HubSettings(host_ip="999.1.1.1"), HubSettings(host_ip="ronny")):
            with self.subTest(bad), self.assertRaises(HTTPException):
                config.save_dashboard_settings(DashboardSettingsUpdate(hub=bad))


class RoutesTest(unittest.TestCase):
    def test_the_api_starts_and_serves_the_hub(self):
        from app.main import app

        routes = {(method, route.path) for route in app.routes for method in getattr(route, "methods", None) or ()}
        for expected in (
            ("GET", "/api/hub"),
            ("POST", "/api/hub/scan"),
            ("POST", "/api/hub/sites"),
            ("PUT", "/api/hub/sites/{site_id}"),
            ("DELETE", "/api/hub/sites/{site_id}"),
            ("POST", "/api/hub/sites/{site_id}/visit"),
        ):
            self.assertIn(expected, routes)


if __name__ == "__main__":
    unittest.main()
