import unittest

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


if __name__ == "__main__":
    unittest.main()
