"""delivery_state.py 与 delivery.json 审计的契约测试。"""

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "delivery_state.py"
AUDIT = Path(__file__).resolve().parents[1] / "delivery_audit.py"
CARD = "20261210120000-demo"
GIT = shutil.which("git") is not None


class DeliveryStateTest(unittest.TestCase):
    """在临时仓库里写 delivery.json 并审计。"""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="delivery-state-"))
        self.card = self.root / ".claude" / "delivery" / CARD
        self.card.mkdir(parents=True)
        (self.card / "INTENT.md").write_text(
            "---\ntitle: 演示交付\nstatus: active\n---\n\n# 目标\n\n演示。\n",
            encoding="utf-8",
        )
        if GIT:
            self.git("init", "-q")
            self.git("config", "user.email", "test@example.com")
            self.git("config", "user.name", "Test")

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def git(self, *args):
        result = subprocess.run(["git", "-C", str(self.root), *args], capture_output=True, text=True, check=False)
        if result.returncode != 0:
            raise RuntimeError(result.stderr)
        return result.stdout.strip()

    def write(self, relative, text):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "HEAD")

    def state(self, *args):
        return subprocess.run(
            [sys.executable, str(SCRIPT), "--root", str(self.root), *args],
            capture_output=True,
            text=True,
            check=False,
        )

    def audit(self):
        return subprocess.run(
            [sys.executable, str(AUDIT), "--root", str(self.root), "--json"],
            capture_output=True,
            text=True,
            check=False,
        )

    def prepare_code_commit(self, message="feat: demo\n\nDelivery: " + CARD):
        self.write("src/a.py", "value = 1\n")
        return self.commit(message)

    def make_done_card(self):
        """建一张合法 done 卡，返回 (code_sha, card_commit)。"""
        self.write("docs/req.md", "# 需求\n")
        self.commit(f"docs: req\n\nDelivery: {CARD}")
        self.assertEqual(
            self.state(
                "set-delivery",
                CARD,
                "--title",
                "演示交付",
                "--reference",
                "docs/req.md",
                "--status",
                "in_progress",
            ).returncode,
            0,
        )
        self.assertEqual(self.state("set", CARD, "U1", "--name", "实现", "--type", "code").returncode, 0)
        code_sha = self.prepare_code_commit(f"feat: demo\n\nDelivery: {CARD}\nItem: U1")
        self.assertEqual(
            self.state(
                "set",
                CARD,
                "U1",
                "--status",
                "done",
                "--commit",
                code_sha,
                "--gate",
                "compliance=pass",
                "--gate",
                "quality=pass",
                "--gate",
                "test=pass",
            ).returncode,
            0,
        )
        self.assertEqual(
            self.state(
                "set-delivery",
                CARD,
                "--status",
                "done",
                "--proof-commit",
                code_sha,
                "--proof-command",
                "true",
                "--proof-result",
                "pass",
            ).returncode,
            0,
        )
        card_commit = self.commit(f"docs: card\n\nDelivery: {CARD}")
        return code_sha, card_commit

    def test_new_card_writes_json_and_tasks(self):
        if not GIT:
            self.skipTest("git 不可用")
        result = self.state("set", CARD, "U1", "--name", "实现", "--type", "code")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        data = json.loads((self.card / "delivery.json").read_text(encoding="utf-8"))
        self.assertEqual(data["schema"], 1)
        self.assertEqual(data["directory"], CARD)
        self.assertEqual(data["items"][0]["sequence"], "U1")
        self.assertTrue((self.card / "TASKS.md").is_file())
        self.assertIn("由 `delivery_state.py render`", (self.card / "TASKS.md").read_text(encoding="utf-8"))

    def test_render_check_detects_stale_view(self):
        if not GIT:
            self.skipTest("git 不可用")
        self.state("set", CARD, "U1")
        self.assertEqual(self.state("render", CARD, "--check").returncode, 0)
        (self.card / "TASKS.md").write_text("stale\n", encoding="utf-8")
        self.assertEqual(self.state("render", CARD, "--check").returncode, 1)
        self.assertEqual(self.state("render", CARD).returncode, 0)
        self.assertEqual(self.state("render", CARD, "--check").returncode, 0)

    def test_done_code_without_commit_is_rejected(self):
        if not GIT:
            self.skipTest("git 不可用")
        result = self.state(
            "set",
            CARD,
            "U1",
            "--status",
            "done",
            "--gate",
            "compliance=pass",
            "--gate",
            "quality=pass",
            "--gate",
            "test=pass",
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("item-commit", result.stdout)

    def test_sensitive_done_without_confirmation_is_rejected(self):
        if not GIT:
            self.skipTest("git 不可用")
        sha = self.prepare_code_commit()
        result = self.state(
            "set",
            CARD,
            "U2",
            "--status",
            "done",
            "--commit",
            sha,
            "--sensitive",
            "authentication",
            "--gate",
            "compliance=pass",
            "--gate",
            "quality=pass",
            "--gate",
            "test=pass",
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("item-confirmation", result.stdout)

    def test_rework_over_three_is_rejected(self):
        if not GIT:
            self.skipTest("git 不可用")
        result = self.state("set", CARD, "U1", "--rework", "4")
        self.assertEqual(result.returncode, 1)
        self.assertIn("item-rework", result.stdout)

    def test_untracked_reference_is_rejected(self):
        if not GIT:
            self.skipTest("git 不可用")
        self.write("docs/untracked.md", "# 未入库\n")
        result = self.state("set-delivery", CARD, "--reference", "docs/untracked.md")
        self.assertEqual(result.returncode, 1)
        self.assertIn("reference-untracked", result.stdout)

    def test_legacy_card_is_not_migrated(self):
        if not GIT:
            self.skipTest("git 不可用")
        self.write(f".claude/delivery/{CARD}/TASKS.md", "| 单元 | 状态 |\n| --- | --- |\n| U1 | done |\n")
        result = self.state("set", CARD, "U1")
        self.assertEqual(result.returncode, 2)
        self.assertIn("老模式", result.stderr)

    def test_confirm_changed_sets_in_progress_and_rework(self):
        if not GIT:
            self.skipTest("git 不可用")
        sha = self.prepare_code_commit()
        self.state(
            "set",
            CARD,
            "U2",
            "--status",
            "done",
            "--commit",
            sha,
            "--sensitive",
            "authentication",
            "--confirmation",
            "confirmed",
            "--gate",
            "compliance=pass",
            "--gate",
            "quality=pass",
            "--gate",
            "test=pass",
        )
        result = self.state("confirm", CARD, "U2", "--result", "changed")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        data = json.loads((self.card / "delivery.json").read_text(encoding="utf-8"))
        item = data["items"][0]
        self.assertEqual(item["status"], "in_progress")
        self.assertEqual(item["rework"], 1)
        self.assertEqual(item["confirmation"], "changed")

    def test_handoff_output_and_scan_do_not_write_json(self):
        if not GIT:
            self.skipTest("git 不可用")
        self.make_done_card()
        before = (self.card / "delivery.json").read_text(encoding="utf-8")
        handoff = self.root / ".claude" / "handoff" / f"handoff-20261210120000-{CARD}.md"
        handoff.parent.mkdir(parents=True, exist_ok=True)
        handoff.write_text(
            f"---\nfrom: sid-1\ndelivery: {CARD}\nstatus: active\n---\n\n# HANDOFF\n",
            encoding="utf-8",
        )
        result = self.state("handoff", CARD)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(f"delivery: {CARD}", result.stdout)
        self.assertIn(f"/superteam:status {CARD}", result.stdout)
        shown = self.state("show", CARD, "--format", "json")
        self.assertEqual(shown.returncode, 0, shown.stdout + shown.stderr)
        payload = json.loads(shown.stdout)
        self.assertEqual(len(payload["handoffs"]), 1)
        self.assertEqual((self.card / "delivery.json").read_text(encoding="utf-8"), before)

    def test_audit_json_card_passes(self):
        if not GIT:
            self.skipTest("git 不可用")
        self.make_done_card()
        result = self.audit()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertEqual(payload["cards"][0]["verdict"], "PASS", payload)

    def test_audit_json_card_reports_missing_commit(self):
        if not GIT:
            self.skipTest("git 不可用")
        data = {
            "schema": 1,
            "directory": CARD,
            "title": "演示交付",
            "status": "in_progress",
            "reference": [],
            "proof": {},
            "items": [
                {
                    "sequence": "U1",
                    "name": "实现",
                    "type": "code",
                    "status": "done",
                    "gates": {"compliance": "pass", "quality": "pass", "test": "pass"},
                    "sensitive": [],
                    "rework": 0,
                }
            ],
        }
        self.write(f".claude/delivery/{CARD}/delivery.json", json.dumps(data, ensure_ascii=False))
        result = self.audit()
        self.assertEqual(result.returncode, 1)
        payload = json.loads(result.stdout)
        rules = {item["rule"] for item in payload["cards"][0]["errors"]}
        self.assertIn("item-commit", rules)


if __name__ == "__main__":
    unittest.main()
