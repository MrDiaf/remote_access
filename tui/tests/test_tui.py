"""Headless tests: drive every tab of the TUI against a fake API."""

import unittest
from unittest import mock

from textual.widgets import Button, DataTable, Input, Select, Static, TabbedContent, TextArea

from scp_tui.api import ApiError
from scp_tui.app import ALL_TAGS, ConfirmScreen, ServerControlPanelApp, ChoiceScreen, SiteScreen, parse_links, parse_tags, site_matches


SETTINGS = {
    "server_name": "Test Server",
    "links": {"guacamole": {"label": "Guacamole", "url": "/guacamole/"}},
    "allowed_containers": ["scp-guacd"],
    "remote_input": {
        "local_keyboard_layout": "sv-se-qwerty",
        "remote_keyboard_layout": "sv-se-qwerty",
        "capture_release_shortcut": "escape",
    },
    "hub": {"address_mode": "name", "host_name": "", "host_ip": ""},
}


def hub_site(site_id, name, kind="server", port=None, tags=(), visits=0, online=True, hidden=False, manual=False, first_seen=1):
    address = f"ronny-server:{port}" if port else "example.com"
    return {
        "id": site_id, "kind": kind, "name": name, "custom_name": "", "auto_name": name, "url": f"http://{address}",
        "address": address, "port": port, "container": None, "tags": list(tags), "online": online, "hidden": hidden,
        "manual": manual, "first_seen": first_seen, "last_seen": 1, "visits": visits,
    }

DISK = {"name": "Main drive", "mount": "/", "host_path": "/", "total": 100 * 2**30, "used": 65 * 2**30, "free": 35 * 2**30, "percent": 65.0}


class FakeApi:
    def __init__(self):
        self.calls = []
        self.settings_data = dict(SETTINGS)

    def settings(self):
        return self.settings_data

    def update_settings(self, settings):
        self.calls.append(("update_settings", settings))
        self.settings_data = settings
        return settings

    def system(self):
        return {
            "server_name": "Test Server", "online": True, "cpu_percent": 12.0,
            "memory": {"total": 16 * 2**30, "used": 4 * 2**30, "percent": 25.0},
            "disk": DISK, "disks": [DISK],
            "gpus": [{"name": "RTX 3060", "percent": 3.0, "memory": {"total": 12 * 2**30, "used": 2**30, "percent": 8.0}}],
            "uptime_seconds": 90000, "load_average": [0.1, 0.2, 0.3],
            "network": {"hostname": "box", "addresses": [{"interface": "eth0", "address": "192.168.1.5"}], "bytes_sent": 10, "bytes_recv": 20},
        }

    def disk_usage(self, path, refresh=False):
        self.calls.append(("disk_usage", path, refresh))
        if path == "/":
            entries = [
                {"name": "var", "path": "/var", "size": 900, "is_dir": True, "is_mount": False},
                {"name": "swap.img", "path": "/swap.img", "size": 100, "is_dir": False, "is_mount": False},
            ]
            parent = None
        else:
            entries = [{"name": "lib", "path": path + "/lib", "size": 800, "is_dir": True, "is_mount": False}]
            parent = "/"
        return {"path": path, "parent": parent, "size": 1000, "entries": entries, "hidden_entries": 0, "hidden_size": 0, "scanned_at": 0, "complete": True}

    def containers(self):
        return [
            {"name": "scp-guacd", "image": "guacamole/guacd", "status": "Up", "state": "running", "created": None, "ports": {}, "can_manage": True},
            {"name": "scp-backend", "image": "backend", "status": "Up", "state": "running", "created": None, "ports": {}, "can_manage": False},
        ]

    def container_action(self, name, action):
        self.calls.append(("container_action", name, action))
        return {}

    def services(self):
        return [{"id": "ssh", "name": "SSH", "kind": "tcp", "status": "online", "detail": "host:22", "optional": False}]

    def apps(self):
        return [
            {"id": "chefassistant", "name": "chefassistant", "status": "partial", "running": 1,
             "containers": [{"name": "c-web-1", "service": "web", "state": "running", "health": None},
                            {"name": "c-db-1", "service": "db", "state": "exited", "health": None}],
             "ports": [{"port": 3000, "host_ip": "0.0.0.0", "container_port": "80/tcp"}]},
        ]

    def remote_status(self):
        return {
            "protocol": "RDP", "guacamole_url": "/guacamole/", "rdp_host": "host.docker.internal", "rdp_port": 3389,
            "rdp_reachable": True, "rdp_detail": None, "guacamole_container": "running", "guacd_container": "running",
            "database_container": "running", "connection_hint": "RDP to host.docker.internal:3389",
        }

    def apply_remote_input(self):
        self.calls.append(("apply_remote_input",))
        return {"success": True, "keyboard_layout": "sv-se-qwerty", "updated_connections": 1, "message": "Applied."}

    def actions(self):
        return [
            {"id": "safe", "name": "Safe", "description": "harmless", "type": "script", "requires_confirmation": False, "dangerous": False, "enabled": True},
            {"id": "confirm", "name": "Needs confirm", "description": None, "type": "script", "requires_confirmation": True, "dangerous": False, "enabled": True},
            {"id": "off", "name": "Disabled", "description": None, "type": "script", "requires_confirmation": False, "dangerous": True, "enabled": False},
        ]

    def run_action(self, action_id, confirmed):
        self.calls.append(("run_action", action_id, confirmed))
        return {"id": action_id, "success": True, "message": "Done [ok]", "exit_code": 0, "output": "out [x]"}

    def network(self, hours):
        self.calls.append(("network", hours))
        now = 1_800_000_000
        return {
            "hours": hours, "bucket_seconds": 300, "since": now - hours * 3600, "now": now, "first_sample": now - 3600,
            "targets": [
                {"id": "router", "label": "Router", "host": "192.168.0.1", "internet": False},
                {"id": "cloudflare", "label": "Cloudflare", "host": "1.1.1.1", "internet": True},
            ],
            "series": {
                "router": [{"t": now - 600, "loss": 0.0, "avg_ms": 1.0, "max_ms": 2.0, "sent": 600}],
                "cloudflare": [{"t": now - 600, "loss": 40.0, "avg_ms": 15.0, "max_ms": 90.0, "sent": 600}],
            },
            "summary": [
                {"id": "router", "sent": 600, "received": 600, "loss": 0.0, "avg_ms": 1.0, "max_ms": 2.0},
                {"id": "cloudflare", "sent": 600, "received": 360, "loss": 40.0, "avg_ms": 15.0, "max_ms": 90.0},
            ],
            "events": [{"start": now - 600, "end": now - 300, "internet_loss": 40.0, "worst_internet_loss": 60.0, "router_loss": 0.0}],
        }

    def network_report(self, hours):
        return {"hours": hours, "text": "Network quality report: Test [x]\n"}

    def hub_response(self):
        return {
            "address": "ronny-server", "address_mode": "name", "detected_name": "ronny-server", "detected_ips": ["192.168.0.170"],
            "last_scan": 1_800_000_000, "next_scan": 1_800_086_400, "scanning": False,
            "sites": [
                hub_site("port-5173", "Teacher Assistant", port=5173, tags=["School", "AI"]),
                hub_site("port-8787", "Stock Bank", port=8787, tags=["Money"], visits=5, first_seen=9),
                hub_site("port-3210", "Old App", port=3210, online=False, hidden=True),
                hub_site("web-1", "Example", kind="internet", tags=["AI"], manual=True),
            ],
            "other_ports": [{"port": 8000, "note": "Answers HTTP, but with no web page (an API?)", "container": "api-1"}],
        }

    def hub(self):
        return self.hub_response()

    def hub_scan(self):
        self.calls.append(("hub_scan",))
        return self.hub_response()

    def hub_add_site(self, site):
        self.calls.append(("hub_add_site", site))
        return self.hub_response()

    def hub_update_site(self, site_id, update):
        self.calls.append(("hub_update_site", site_id, update))
        return self.hub_response()

    def hub_delete_site(self, site_id):
        self.calls.append(("hub_delete_site", site_id))
        return self.hub_response()

    def hub_visit(self, site_id):
        self.calls.append(("hub_visit", site_id))

    steam_state = "stopped"

    def steam(self):
        return {"configured": True, "state": self.steam_state, "message": f"Steam is {self.steam_state}."}

    def steam_control(self, action, confirmed=False):
        self.calls.append(("steam_control", action, confirmed))
        self.steam_state = "stopped" if action == "stop" else "starting"
        return self.steam()


class TuiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.api = FakeApi()
        self.app = ServerControlPanelApp(self.api, dashboard_url="http://server:8080")

    async def settle(self, pilot):
        await pilot.pause()
        await self.app.workers.wait_for_complete()
        await pilot.pause()

    async def select_row(self, pilot, table_id, row):
        table = self.app.query_one(table_id, DataTable)
        table.focus()
        table.move_cursor(row=row)
        await pilot.press("enter")
        await self.settle(pilot)

    async def test_status_tab_and_disk_usage_drilldown(self):
        async with self.app.run_test(size=(140, 60)) as pilot:
            await self.settle(pilot)
            self.assertEqual(self.app.query_one(TabbedContent).active, "status")
            self.assertEqual(self.app.sub_title, "Test Server")
            stats = self.app.query_one("#stats", DataTable)
            labels = [str(stats.get_row_at(index)[0]) for index in range(stats.row_count)]
            self.assertEqual(labels, ["Status", "CPU", "RAM", "GPU", "Main drive", "Uptime", "Network"])
            self.assertEqual(self.app.query_one("#addresses", DataTable).row_count, 1)

            await pilot.click(".drive")
            await self.settle(pilot)
            usage = self.app.query_one("#usage", DataTable)
            self.assertEqual(usage.row_count, 2)
            await self.select_row(pilot, "#usage", 0)
            self.assertIn(("disk_usage", "/var", False), self.api.calls)
            await pilot.press("s")
            await self.settle(pilot)
            self.assertIn(("disk_usage", "/var", True), self.api.calls)
            await pilot.press("u")
            await self.settle(pilot)
            self.assertEqual(self.api.calls[-1], ("disk_usage", "/", False))

    async def test_number_keys_switch_tabs_while_a_table_has_focus(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await self.settle(pilot)
            self.app.query_one("#stats", DataTable).focus()
            await pilot.press("7")
            await self.settle(pilot)
            self.assertEqual(self.app.query_one(TabbedContent).active, "settings")
            await pilot.press("5")
            await self.settle(pilot)
            self.assertEqual(self.app.query_one(TabbedContent).active, "docker")

    async def test_remote_tab_shows_status_and_applies_layout(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("1")
            await self.settle(pilot)
            self.assertEqual(self.app.query_one("#remote-status", DataTable).row_count, 4)
            remote_input = self.app.query_one("#remote-input", DataTable)
            self.assertEqual(str(remote_input.get_row_at(1)[1]), "Swedish")
            await pilot.click("#apply-input")
            await self.settle(pilot)
            self.assertIn(("apply_remote_input",), self.api.calls)

    async def test_services_tab(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("3")
            await self.settle(pilot)
            self.assertEqual(self.app.query_one("#services-table", DataTable).row_count, 1)
            apps = self.app.query_one("#apps-table", DataTable)
            self.assertEqual(apps.row_count, 1)
            self.assertIn("1/2", str(apps.get_row_at(0)[1]))

    async def test_docker_actions_need_choice_and_confirmation(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("5")
            await self.settle(pilot)
            await self.select_row(pilot, "#containers-table", 1)  # not allowlisted
            self.assertNotIsInstance(self.app.screen, ChoiceScreen)

            await self.select_row(pilot, "#containers-table", 0)
            self.assertIsInstance(self.app.screen, ChoiceScreen)
            next(b for b in self.app.screen.query(Button) if b.name == "stop").press()
            await self.settle(pilot)
            self.assertIsInstance(self.app.screen, ConfirmScreen)
            self.assertNotIn(("container_action", "scp-guacd", "stop"), self.api.calls)
            await pilot.press("y")
            await self.settle(pilot)
            self.assertIn(("container_action", "scp-guacd", "stop"), self.api.calls)

    async def test_actions_confirm_only_when_required(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("6")
            await self.settle(pilot)
            await self.select_row(pilot, "#actions-table", 0)
            self.assertIn(("run_action", "safe", False), self.api.calls)
            self.assertIn("out [x]", str(self.app.query_one("#action-result", Static).render()))

            await self.select_row(pilot, "#actions-table", 1)
            self.assertIsInstance(self.app.screen, ConfirmScreen)
            await pilot.press("n")
            await self.settle(pilot)
            self.assertNotIn(("run_action", "confirm", True), self.api.calls)
            await self.select_row(pilot, "#actions-table", 1)
            await pilot.press("y")
            await self.settle(pilot)
            self.assertIn(("run_action", "confirm", True), self.api.calls)

            await self.select_row(pilot, "#actions-table", 2)  # disabled
            self.assertFalse(any(call[:2] == ("run_action", "off") for call in self.api.calls))

    async def test_steam_starts_directly_and_quits_after_confirmation(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("6")
            await self.settle(pilot)
            status = self.app.query_one("#steam-status", Static)
            self.assertIn("stopped", str(status.render()))

            self.app.query_one("#actions-table", DataTable).focus()
            await pilot.press("s")
            await self.settle(pilot)
            self.assertIn(("steam_control", "start", False), self.api.calls)
            self.assertIn("starting", str(status.render()))

            await pilot.press("s")
            await self.settle(pilot)
            self.assertIsInstance(self.app.screen, ConfirmScreen)
            await pilot.press("n")
            await self.settle(pilot)
            self.assertNotIn(("steam_control", "stop", True), self.api.calls)

            await pilot.press("s")
            await self.settle(pilot)
            await pilot.press("y")
            await self.settle(pilot)
            self.assertIn(("steam_control", "stop", True), self.api.calls)
            self.assertIn("stopped", str(status.render()))

    async def test_steam_big_picture_needs_no_confirmation(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("6")
            await self.settle(pilot)
            self.app.query_one("#actions-table", DataTable).focus()
            await pilot.press("b")
            await self.settle(pilot)
            self.assertIn(("steam_control", "bigpicture", False), self.api.calls)
            self.assertNotIsInstance(self.app.screen, ConfirmScreen)

    async def test_steam_not_set_up_only_warns(self):
        self.api.steam = lambda: {"configured": False, "state": "not set up", "message": "Run make enable-steam-control"}
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("6")
            await self.settle(pilot)
            self.app.query_one("#actions-table", DataTable).focus()
            await pilot.press("s")
            await pilot.press("b")
            await self.settle(pilot)
            self.assertFalse(any(call[0] == "steam_control" for call in self.api.calls))

    async def test_network_tab_shows_summary_problems_and_report(self):
        async with self.app.run_test(size=(140, 70)) as pilot:
            await pilot.press("8")
            await self.settle(pilot)
            self.assertIn(("network", 24), self.api.calls)
            self.assertEqual(self.app.query_one("#net-summary", DataTable).row_count, 2)
            self.assertIn("outside the home network", str(self.app.query_one("#net-events", Static).render()))
            self.assertIn("Network quality report: Test [x]", self.app.query_one("#net-report", TextArea).text)

            self.app.query_one("#net-summary", DataTable).focus()
            await pilot.press("w")
            await self.settle(pilot)
            self.assertIn(("network", 168), self.api.calls)

            with mock.patch.object(self.app, "copy_to_clipboard") as copy:
                await pilot.press("c")
                await self.settle(pilot)
            copy.assert_called_once_with("Network quality report: Test [x]\n")

    async def test_settings_save_then_apply(self):
        async with self.app.run_test(size=(140, 70)) as pilot:
            await pilot.press("7")
            await self.settle(pilot)
            self.assertEqual(self.app.query_one("#server-name", Input).value, "Test Server")
            self.assertEqual(self.app.query_one("#remote-layout", Select).value, "sv-se-qwerty")
            self.app.query_one("#server-name", Input).value = "Renamed"
            self.app.query_one("#remote-layout", Select).value = "de-de-qwertz"
            self.app.query_one("#allowed-containers", TextArea).text = "scp-guacd\n\nscp-guacamole\n"
            self.app.query_one("#save", Button).press()
            await self.settle(pilot)
            saved = next(call[1] for call in self.api.calls if call[0] == "update_settings")
            self.assertEqual(saved["server_name"], "Renamed")
            self.assertEqual(saved["remote_input"]["remote_keyboard_layout"], "de-de-qwertz")
            self.assertEqual(saved["allowed_containers"], ["scp-guacd", "scp-guacamole"])
            self.assertEqual(saved["links"], SETTINGS["links"])
            self.assertEqual(self.api.calls[-1], ("apply_remote_input",))
            self.assertEqual(self.app.sub_title, "Renamed")

    async def test_settings_save_the_website_address_mode(self):
        async with self.app.run_test(size=(140, 70)) as pilot:
            await pilot.press("7")
            await self.settle(pilot)
            self.assertEqual(self.app.query_one("#address-mode", Select).value, "name")
            self.app.query_one("#address-mode", Select).value = "ip"
            self.app.query_one("#host-ip", Input).value = " 192.168.0.170 "
            self.app.query_one("#save", Button).press()
            await self.settle(pilot)
            saved = next(call[1] for call in self.api.calls if call[0] == "update_settings")
            self.assertEqual(saved["hub"], {"address_mode": "ip", "host_name": "", "host_ip": "192.168.0.170"})

    async def open_websites(self, pilot):
        await pilot.press("9")
        await self.settle(pilot)
        return self.app.query_one("#hub-table", DataTable)

    def names(self, table):
        return [table.get_row_at(row)[0] for row in range(table.row_count)]

    async def test_websites_tab_lists_filters_and_sorts(self):
        async with self.app.run_test(size=(140, 60)) as pilot:
            table = await self.open_websites(pilot)
            # Hidden sites stay out until asked for; the name sort is first.
            self.assertEqual(self.names(table), ["Example", "Stock Bank", "Teacher Assistant"])
            self.assertIn("ronny-server", str(self.app.query_one("#hub-info", Static).render()))
            self.assertIn("8000", str(self.app.query_one("#hub-other", Static).render()))

            self.app.query_one("#hub-search", Input).value = "5173"
            await self.settle(pilot)
            self.assertEqual(self.names(table), ["Teacher Assistant"])
            self.app.query_one("#hub-search", Input).value = ""
            self.app.query_one("#hub-tag", Select).value = "AI"
            await self.settle(pilot)
            self.assertEqual(self.names(table), ["Example", "Teacher Assistant"])
            self.app.query_one("#hub-tag", Select).value = ALL_TAGS
            await self.settle(pilot)

            table.focus()
            await pilot.press("o")
            self.assertEqual(self.names(table)[0], "Stock Bank")
            await pilot.press("h")
            self.assertEqual(self.names(table), ["Old App"])

    async def test_websites_enter_copies_the_address_and_counts_a_visit(self):
        async with self.app.run_test(size=(140, 60)) as pilot:
            table = await self.open_websites(pilot)
            with mock.patch.object(self.app, "copy_to_clipboard") as copy:
                await self.select_row(pilot, "#hub-table", 1)
            copy.assert_called_once_with("http://ronny-server:8787")
            self.assertIn(("hub_visit", "port-8787"), self.api.calls)
            self.assertEqual(table.row_count, 3)

    async def test_websites_scan_add_and_edit(self):
        async with self.app.run_test(size=(140, 60)) as pilot:
            table = await self.open_websites(pilot)
            table.focus()
            await pilot.press("s")
            await self.settle(pilot)
            self.assertIn(("hub_scan",), self.api.calls)

            await pilot.press("a")
            await self.settle(pilot)
            screen = self.app.screen
            self.assertIsInstance(screen, SiteScreen)
            screen.query_one("#site-target", Input).value = "github.com"
            screen.query_one("#site-tags", Input).value = "Dev, Code,"
            screen.query_one("#save-site", Button).press()
            await self.settle(pilot)
            self.assertIn(("hub_add_site", {"name": "", "tags": ["Dev", "Code"], "url": "github.com", "kind": "internet"}), self.api.calls)

            await pilot.press("a")
            await self.settle(pilot)
            self.app.screen.query_one("#site-target", Input).value = "8000"
            self.app.screen.query_one("#save-site", Button).press()
            await self.settle(pilot)
            self.assertIn(("hub_add_site", {"name": "", "tags": [], "kind": "server", "port": 8000}), self.api.calls)

            table.focus()
            table.move_cursor(row=2)
            await pilot.press("e")
            await self.settle(pilot)
            self.app.screen.query_one("#site-name", Input).value = "School"
            self.app.screen.query_one("#save-site", Button).press()
            await self.settle(pilot)
            self.assertIn(("hub_update_site", "port-5173", {"name": "School", "tags": ["School", "AI"]}), self.api.calls)

    async def test_websites_hide_needs_no_confirmation_but_delete_does(self):
        async with self.app.run_test(size=(140, 60)) as pilot:
            table = await self.open_websites(pilot)
            table.focus()
            table.move_cursor(row=2)
            await pilot.press("x")
            await self.settle(pilot)
            self.assertIn(("hub_delete_site", "port-5173"), self.api.calls)

            table.move_cursor(row=0)
            await pilot.press("x")
            await self.settle(pilot)
            self.assertIsInstance(self.app.screen, ConfirmScreen)
            self.assertNotIn(("hub_delete_site", "web-1"), self.api.calls)
            await pilot.press("y")
            await self.settle(pilot)
            self.assertIn(("hub_delete_site", "web-1"), self.api.calls)

    async def test_terminal_refuses_unsafe_usernames(self):
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("2")
            await self.settle(pilot)
            with mock.patch("scp_tui.app.subprocess.call") as call:
                for name in ["-oProxyCommand=id", "a b", "root@evil", ""]:
                    self.app.query_one("#ssh-user", Input).value = name
                    self.app.query_one("#ssh-connect", Button).press()
                    await self.settle(pilot)
                call.assert_not_called()

                self.app.query_one("#ssh-user", Input).value = "ronny"
                with mock.patch.object(self.app, "suspend"):
                    self.app.query_one("#ssh-connect", Button).press()
                    await self.settle(pilot)
                call.assert_called_once()
                self.assertEqual(call.call_args[0][0][-3:], ["-l", "ronny", "host.docker.internal"])

    async def test_api_errors_become_notifications(self):
        def broken():
            raise ApiError(0, "Cannot reach backend")

        self.api.services = broken
        async with self.app.run_test(size=(140, 50)) as pilot:
            await pilot.press("3")
            await self.settle(pilot)
            self.assertTrue(any("Cannot reach backend" in str(n.message) for n in self.app._notifications))


class HelperTest(unittest.TestCase):
    def test_site_search_needs_every_word_and_the_tag(self):
        site = hub_site("port-1", "Teacher Assistant", port=5173, tags=["School"])
        self.assertTrue(site_matches(site, "teacher 5173", ALL_TAGS))
        self.assertTrue(site_matches(site, "school", "School"))
        self.assertFalse(site_matches(site, "teacher chef", ALL_TAGS))
        self.assertFalse(site_matches(site, "", "Money"))

    def test_parse_tags_skips_blanks(self):
        self.assertEqual(parse_tags(" a, b ,,"), ["a", "b"])

    def test_parse_links_skips_incomplete_lines(self):
        self.assertEqual(
            parse_links("a|A|/a\nbroken|x\n\n b | B | http://b \n"),
            {"a": {"label": "A", "url": "/a"}, "b": {"label": "B", "url": "http://b"}},
        )


if __name__ == "__main__":
    unittest.main()
