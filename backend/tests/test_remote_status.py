import unittest
from unittest import mock

from app import remote_status
from app.models import RemoteDesktopConfig

CONFIG = RemoteDesktopConfig(protocol="RDP", guacamole_url="/guacamole/", rdp_host="host.docker.internal", rdp_port=3389)


class RemoteStatusTest(unittest.TestCase):
    def test_reports_moonlight_container_and_sunshine(self):
        checks = {3389: (True, "rdp ok"), remote_status.SUNSHINE_PORT: (False, "Connection refused")}
        with mock.patch.object(remote_status, "_check_tcp", side_effect=lambda host, port: checks[port]), \
             mock.patch.object(remote_status, "get_container_state", side_effect=lambda name: f"{name}:running"):
            status = remote_status.get_remote_desktop_status(CONFIG)
        self.assertEqual(status.stream_container, "scp-moonlight-web:running")
        self.assertFalse(status.sunshine_reachable)
        self.assertEqual(status.sunshine_detail, "Connection refused")
        self.assertTrue(status.rdp_reachable)


if __name__ == "__main__":
    unittest.main()
