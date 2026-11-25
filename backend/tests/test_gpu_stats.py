import unittest

from app.system_info import _parse_nvidia_smi, gpu_notice_for


class NvidiaSmiParseTest(unittest.TestCase):
    def test_parses_usage_and_memory(self):
        gpus = _parse_nvidia_smi("NVIDIA GeForce RTX 3060, 37, 774, 12288\n")
        self.assertEqual(len(gpus), 1)
        self.assertEqual(gpus[0].name, "NVIDIA GeForce RTX 3060")
        self.assertEqual(gpus[0].percent, 37)
        self.assertEqual(gpus[0].memory.used, 774 * 1024 * 1024)
        self.assertEqual(gpus[0].memory.total, 12288 * 1024 * 1024)
        self.assertEqual(gpus[0].memory.percent, 6.3)

    def test_skips_unreported_values(self):
        self.assertEqual(_parse_nvidia_smi("Some GPU, [N/A], 10, 100\n\n"), [])


MODULE = "NVRM version: NVIDIA UNIX Open Kernel Module for x86_64  595.91.07  Release Build  (dvs-builder@U22)  Wed Jul 29\n"
LIBS = ["libnvidia-ml.so", "libnvidia-ml.so.1", "libnvidia-ml.so.595.99.02"]


class GpuNoticeTest(unittest.TestCase):
    def test_driver_updated_but_old_one_loaded(self):
        notice = gpu_notice_for(MODULE, LIBS, have_gpus=False)
        self.assertIn("updated to 595.99.02", notice)
        self.assertIn("595.91.07 is still loaded", notice)
        self.assertIn("Reboot", notice)

    def test_matching_driver_means_container_lacks_gpu_access(self):
        notice = gpu_notice_for(MODULE, ["libnvidia-ml.so.595.91.07"], have_gpus=False)
        self.assertIn("make up", notice)
        self.assertNotIn("Reboot", notice)

    def test_no_notice_with_gpus_or_without_nvidia(self):
        self.assertIsNone(gpu_notice_for(MODULE, LIBS, have_gpus=True))
        self.assertIsNone(gpu_notice_for(None, [], have_gpus=False))


if __name__ == "__main__":
    unittest.main()
