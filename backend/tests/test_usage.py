import unittest

from app.usage import _Process, build_breakdown, classify, parse_pmon

CONTAINER_ID = "a" * 64
CONTAINERS = {CONTAINER_ID: ("chefassistant", "chefassistant-backend-1")}


def proc(pid, name, cgroup, ticks, rss=0):
    return _Process(pid=pid, name=name, cgroup=cgroup, ticks=ticks, rss=rss)


class ClassifyTest(unittest.TestCase):
    def check(self, cgroup, expected, name="proc"):
        self.assertEqual(classify(cgroup, name, CONTAINERS)[1:], expected)

    def test_container_is_its_compose_project(self):
        self.check(f"/system.slice/docker-{CONTAINER_ID}.scope", ("chefassistant", "container"))

    def test_unknown_container_uses_short_id(self):
        self.check(f"/system.slice/docker-{'b' * 64}.scope", ("b" * 12, "container"))

    def test_desktop_apps(self):
        base = "/user.slice/user-1000.slice/user@1000.service/app.slice/"
        self.check(base + "snap.firefox.firefox-476ab81c-9ba4-40aa-a2ad-a41c6baedc38.scope", ("firefox", "desktop"))
        self.check(base + "app-gnome-steam-12345.scope", ("steam", "desktop"))
        self.check(base + "app-flatpak-org.mozilla.firefox-999.scope", ("firefox", "desktop"))

    def test_gnome_session_services_are_one_app(self):
        base = "/user.slice/user-1000.slice/user@1000.service/session.slice/"
        self.check(base + "org.gnome.Shell@ubuntu.service", ("Desktop session (GNOME)", "desktop"))
        self.check(base + "pipewire.service", ("Desktop session (GNOME)", "desktop"))

    def test_login_session_split_by_program(self):
        session = "/user.slice/user-1000.slice/session-3.scope"
        self.assertEqual(classify(session, "MainThread", CONTAINERS, "/usr/bin/node")[1], "node")
        vscode = "/home/u/.vscode-server/cli/servers/x/server/node"
        self.assertEqual(classify(session, "MainThread", CONTAINERS, vscode)[1], "VS Code")

    def test_system_services_and_kernel(self):
        self.check("/system.slice/system-postgresql.slice/postgresql@18-main.service", ("postgresql", "service"))
        self.check("/system.slice/docker.service", ("docker", "service"))
        self.assertEqual(classify("/", "kworker/0:1", CONTAINERS, kernel_thread=True)[1], "Linux kernel")

    def test_own_container_reads_as_root_cgroup(self):
        self.assertEqual(classify("/", "uvicorn", CONTAINERS)[2], "container")


class PmonTest(unittest.TestCase):
    OUTPUT = (
        "# gpu         pid   type     sm    mem    enc    dec    jpg    ofa     fb   ccpm    command\n"
        "# Idx           #    C/G      %      %      %      %      %      %     MB     MB    name\n"
        "    0       2345     G      30      1      -      -      -      -    512      0    steam\n"
        "    0       4000     C       -      -      -      -      -      -    100      0    python\n"
        "    0          -     -       -      -      -      -      -      -      -      -    -\n"
    )

    def test_reads_columns_from_header(self):
        usage = parse_pmon(self.OUTPUT)
        self.assertEqual(usage[2345], (30.0, 512 * 1024 * 1024))
        self.assertEqual(usage[4000], (0.0, 100 * 1024 * 1024))
        self.assertEqual(len(usage), 2)


class BreakdownTest(unittest.TestCase):
    def setUp(self):
        docker = f"/system.slice/docker-{CONTAINER_ID}.scope"
        firefox = "/user.slice/user-1000.slice/user@1000.service/app.slice/app-gnome-firefox-1.scope"
        self.before = {
            1: proc(1, "gunicorn", docker, 100),
            2: proc(2, "postgres", docker, 0),
            3: proc(3, "firefox", firefox, 0),
        }
        self.after = {
            1: proc(1, "gunicorn", docker, 150, rss=100),
            2: proc(2, "postgres", docker, 50, rss=300),
            3: proc(3, "firefox", firefox, 10, rss=1000),
            4: proc(4, "new", firefox, 999, rss=5),  # started during the sample
        }

    def breakdown(self, sort, gpu=None):
        # 1 s on 2 cores at 100 ticks/s = 200 ticks for 100 %.
        return build_breakdown(self.before, self.after, 1.0, CONTAINERS, gpu, sort, 2, 100)

    def test_cpu_is_percent_of_whole_machine_grouped_by_app(self):
        result = self.breakdown("cpu")
        self.assertFalse(result.gpu_available)
        self.assertEqual([app.name for app in result.apps], ["chefassistant", "firefox"])
        chef = result.apps[0]
        self.assertEqual(chef.cpu_percent, 50.0)
        self.assertEqual(chef.memory, 400)
        self.assertEqual(chef.process_count, 2)
        self.assertEqual(result.apps[1].cpu_percent, 5.0)

    def test_memory_sort_and_process_order(self):
        result = self.breakdown("memory")
        self.assertEqual(result.apps[0].name, "firefox")
        self.assertEqual([item.name for item in result.apps[1].processes], ["postgres", "gunicorn"])

    def test_gpu_lists_only_apps_using_it(self):
        result = self.breakdown("gpu", gpu={3: (40.0, 2048)})
        self.assertTrue(result.gpu_available)
        self.assertEqual([app.name for app in result.apps], ["firefox"])
        self.assertEqual(result.apps[0].gpu_memory, 2048)


if __name__ == "__main__":
    unittest.main()
