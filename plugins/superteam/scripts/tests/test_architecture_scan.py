"""architecture-scan.py 的最小回归测试。

跑法：python3 -m unittest discover -s plugins/superteam/scripts/tests -p 'test_*.py'
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "architecture-scan.py")


def write(path, text):
    """写一个 fixture 文件，父目录不存在就建。"""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)
    return path


class ArchitectureScanTest(unittest.TestCase):
    """architecture-scan.py 的孤儿引用与缺 description 回归。"""

    def setUp(self):
        """建临时项目根。"""
        self.tmp = tempfile.TemporaryDirectory()
        self.root = os.path.realpath(self.tmp.name)

    def tearDown(self):
        """清理临时目录。"""
        self.tmp.cleanup()

    def run_scan(self):
        """跑扫描脚本，返回退出码与 JSON。"""
        proc = subprocess.run(
            [sys.executable, SCRIPT, "--root", self.root, "--format", "json"],
            capture_output=True,
            text=True,
        )
        return proc.returncode, json.loads(proc.stdout)

    def test_orphan_reference_warns(self):
        """未被正文链接的 reference 应报 WARN。"""
        write(
            os.path.join(self.root, ".claude", "skills", "demo", "SKILL.md"),
            '---\nname: demo\ndescription: "演示 skill"\n---\n\n正文。\n',
        )
        write(os.path.join(self.root, ".claude", "skills", "demo", "references", "orphan.md"), "# 孤儿\n")
        code, result = self.run_scan()
        self.assertEqual(code, 0)
        self.assertTrue(any("无加载触发" in f["check"] for f in result["findings"]))

    def test_missing_description_errors(self):
        """缺 description 应报 ERROR 并返回退出码 1。"""
        write(
            os.path.join(self.root, ".claude", "skills", "demo", "SKILL.md"),
            "---\nname: demo\n---\n\n正文。\n",
        )
        code, result = self.run_scan()
        self.assertEqual(code, 1)
        self.assertTrue(any(f["severity"] == "ERROR" for f in result["findings"]))


if __name__ == "__main__":
    unittest.main()
