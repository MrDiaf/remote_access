import unittest
from unittest import mock

from fastapi import HTTPException

from app import docker_control
from app.docker_control import group_apps


def container(name, project=None, service=None, state="running", ports=None, health=None):
    labels = {}
    if project:
        labels["com.docker.compose.project"] = project
        labels["com.docker.compose.service"] = service or name
    return {"name": name, "labels": labels, "state": state, "health": health, "ports": ports or {}}


class GroupAppsTest(unittest.TestCase):
    def test_groups_by_compose_project_and_skips_own_project(self):
        apps = group_apps(
            [
                container("chef-frontend-1", "chefassistant", "frontend", ports={"80/tcp": [{"HostIp": "0.0.0.0", "HostPort": "3000"}]}),
                container("chef-backend-1", "chefassistant", "backend", health="healthy"),
                container("chef-db_test-1", "chefassistant", "db_test", state="exited"),
                container("scp-backend", "server-control-panel", "backend"),
                container("pihole", ports={"53/udp": [{"HostIp": "0.0.0.0", "HostPort": "53"}], "80/tcp": [{"HostIp": "0.0.0.0", "HostPort": "8053"}]}),
                container("old-server", state="exited"),
            ],
            "server-control-panel",
        )
        names = [app.name for app in apps]
        self.assertEqual(names, ["pihole", "chefassistant", "old-server"])
        chef = apps[1]
        self.assertEqual((chef.status, chef.running, len(chef.containers)), ("partial", 2, 3))
        self.assertEqual([port.port for port in chef.ports], [3000])
        self.assertEqual(chef.containers[0].health, "healthy")
        pihole = apps[0]
        self.assertEqual([port.port for port in pihole.ports], [8053])  # UDP 53 is not a web link
        self.assertEqual(apps[2].status, "stopped")

    def test_new_project_needs_no_configuration(self):
        apps = group_apps([container("reel-api-1", "reel-learner", "api")], "server-control-panel")
        self.assertEqual([(app.name, app.status) for app in apps], [("reel-learner", "running")])

    def test_stopped_containers_do_not_offer_links(self):
        apps = group_apps(
            [container("web-1", "site", "web", state="exited", ports={"80/tcp": [{"HostIp": "0.0.0.0", "HostPort": "8000"}]})],
            "server-control-panel",
        )
        self.assertEqual(apps[0].ports, [])


    def test_can_manage_only_when_every_container_is_allowed(self):
        items = [container("a-web-1", "a", "web"), container("a-db-1", "a", "db")]
        self.assertFalse(group_apps(items, "scp", {"a-web-1"})[0].can_manage)
        self.assertTrue(group_apps(items, "scp", {"a-web-1", "a-db-1"})[0].can_manage)


class ControlAppTest(unittest.TestCase):
    def setUp(self):
        items = [container("a-web-1", "a", "web"), container("a-db-1", "a", "db")]
        patcher = mock.patch.object(docker_control, "list_apps", side_effect=lambda allowed=None: group_apps(items, "scp", set(allowed or [])))
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_refuses_apps_that_are_not_allowlisted(self):
        with mock.patch.object(docker_control, "control_container") as control:
            with self.assertRaises(HTTPException) as caught:
                docker_control.control_app("a", "stop", ["a-web-1"])
        self.assertEqual(caught.exception.status_code, 403)
        control.assert_not_called()

    def test_stops_every_container_of_an_allowed_app(self):
        with mock.patch.object(docker_control, "control_container") as control:
            docker_control.control_app("a", "stop", ["a-web-1", "a-db-1"])
        self.assertEqual(sorted(call.args[0] for call in control.call_args_list), ["a-db-1", "a-web-1"])

    def test_one_broken_container_does_not_stop_the_rest(self):
        def control(name, action, allowed):
            if name == "a-db-1":
                raise HTTPException(status_code=500, detail='Docker action failed: 404 Client Error for http+docker://x/start: Not Found ("network abc not found")')

        with mock.patch.object(docker_control, "control_container", side_effect=control) as patched:
            result = docker_control.control_app("a", "start", ["a-web-1", "a-db-1"])
        self.assertEqual(patched.call_count, 2)
        self.assertEqual(result.problems, ["a-db-1: network abc not found"])

    def test_fails_when_nothing_could_be_done(self):
        error = HTTPException(status_code=500, detail="Docker action failed: boom")
        with mock.patch.object(docker_control, "control_container", side_effect=error):
            with self.assertRaises(HTTPException) as caught:
                docker_control.control_app("a", "start", ["a-web-1", "a-db-1"])
        self.assertIn("Could not start a", caught.exception.detail)

    def test_rejects_unknown_actions_and_apps(self):
        for name, action, code in (("a", "remove", 400), ("missing", "stop", 404)):
            with self.subTest(action=action), self.assertRaises(HTTPException) as caught:
                docker_control.control_app(name, action, ["a-web-1", "a-db-1"])
            self.assertEqual(caught.exception.status_code, code)


if __name__ == "__main__":
    unittest.main()
