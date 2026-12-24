"""prose_candidates.py 的最小回归测试。

跑法：python3 -m unittest discover -s plugins/superteam/scripts/tests -p 'test_*.py'
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "prose_candidates.py")


def write(root, rel, text):
    """在临时项目里写一个 fixture 文件，父目录不存在就建。"""
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)
    return path


def run(root, *args):
    """跑脚本并解析 JSON；失败直接抛断言。"""
    proc = subprocess.run(
        [sys.executable, SCRIPT, "--root", root, "--format", "json", *args],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(f"退出码 {proc.returncode}：{proc.stderr}")
    return json.loads(proc.stdout)


def kinds(payload):
    """候选 kind 列表。"""
    return [item["kind"] for item in payload["candidates"]]


class ProseCandidatesTest(unittest.TestCase):
    """候选定位：只定位不判定，逐类给命中。"""

    def setUp(self):
        self.root = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def test_long_block_and_heading(self):
        write(self.root, "docs/domain/a.md", "# " + "标" * 60 + "\n\n" + "字" * 520 + "\n")
        payload = run(self.root)
        self.assertIn("long-heading", kinds(payload))
        self.assertIn("long-block", kinds(payload))
        self.assertTrue(all(item["rule"] == "docs-prose-structure" for item in payload["candidates"]))

    def test_nested_parens_and_inline_enum(self):
        body = "；".join(["甲", "乙", "丙", "丁"]) + "，内容足够长" * 30
        write(self.root, "docs/domain/b.md", "# B\n\n（外（内））\n\n" + body + "\n")
        payload = run(self.root)
        self.assertIn("nested-parens", kinds(payload))
        self.assertIn("inline-enum", kinds(payload))

    def test_inline_path_skips_references(self):
        write(self.root, "src/a.py", "print('x')\n")
        write(self.root, "docs/domain/c.md", "# C\n\n入口 `src/a.py`。\n")
        write(self.root, "docs/references/d.md", "# D\n\n入口 `src/a.py`。\n")
        payload = run(self.root)
        files = [item["file"] for item in payload["candidates"] if item["kind"] == "inline-path"]
        self.assertEqual(files, ["docs/domain/c.md"])

    def test_tombstone_and_deprecated_word(self):
        write(self.root, "docs/domain/e.md", "# E\n\n（原 旧入口）\n\n旧实现已迁移。\n")
        write(self.root, "docs/decisions/f.md", "# F\n\n旧实现已迁移。\n")
        payload = run(self.root)
        hits = [(item["kind"], item["file"]) for item in payload["candidates"]]
        self.assertIn(("tombstone", "docs/domain/e.md"), hits)
        self.assertIn(("deprecated-word", "docs/domain/e.md"), hits)
        self.assertNotIn(("deprecated-word", "docs/decisions/f.md"), hits)

    def test_tombstone_heading_exemption(self):
        write(self.root, "docs/domain/g.md", "# G\n\n## 演进史\n\n旧实现已迁移。\n")
        payload = run(self.root)
        self.assertNotIn("deprecated-word", kinds(payload))

    def test_root_index(self):
        write(self.root, "docs/README.md", "# Docs\n\n## 现有文档\n\n| a |\n")
        payload = run(self.root)
        self.assertIn("root-index", kinds(payload))

    def test_scope_limits_scan(self):
        write(self.root, "docs/domain/h.md", "# H\n\n" + "字" * 520 + "\n")
        write(self.root, "docs/domain/i.md", "# I\n\n" + "字" * 520 + "\n")
        payload = run(self.root, "--scope", "docs/domain/h.md")
        self.assertEqual([item["file"] for item in payload["candidates"]], ["docs/domain/h.md"])

    @unittest.skipUnless(shutil.which("nexusops-plugins"), "需要 nexusops-plugins 读豁免")
    def test_exemptions_filter_candidates(self):
        write(
            self.root,
            "project.yaml",
            "nexusops:\n"
            "  exemptions:\n"
            "    ignore:\n"
            "      - rule: docs-prose-structure\n"
            "        paths: ['docs/domain/**']\n"
            "        reason: 测试豁免\n",
        )
        write(self.root, "docs/domain/j.md", "# J\n\n" + "字" * 520 + "\n")
        payload = run(self.root)
        self.assertNotIn("long-block", kinds(payload))
        self.assertGreaterEqual(payload["exempted"], 1)


if __name__ == "__main__":
    unittest.main()
