"""delivery_audit.py 的单元测试与 CLI 契约测试。"""

import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "delivery_audit.py"
SPEC = importlib.util.spec_from_file_location("delivery_audit", SCRIPT)
audit_module = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(audit_module)

CARD = "20261210120000-demo"
GIT = shutil.which("git") is not None


def run_git(root, *args):
    result = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(result.stderr)
    return result.stdout.strip()


class DeliveryAuditTest(unittest.TestCase):
    """在临时仓库里审计一张真实交付卡。"""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="delivery-audit-"))
        self.card = self.root / ".claude" / "delivery" / CARD
        self.card.mkdir(parents=True)
        if GIT:
            run_git(self.root, "init", "-q")
            run_git(self.root, "config", "user.email", "test@example.com")
            run_git(self.root, "config", "user.name", "Test")

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def write(self, relative, text):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def write_intent(self, status="active"):
        self.write(
            f".claude/delivery/{CARD}/INTENT.md",
            f"---\ntitle: Demo\nstatus: {status}\nepic: demo\nfeature: demo\nrisk: low\ntask: demo\nrefs:\n---\n\n"
            "# 目标\n\n演示。\n",
        )

    def write_plan(self):
        self.write(
            f".claude/delivery/{CARD}/PLAN.md",
            "# PLAN\n\n## 单元\n\n- U1\n\n## 文件范围\n\n- `src/a.ts`\n",
        )

    def commit(self, message):
        run_git(self.root, "add", "-A")
        run_git(self.root, "commit", "-q", "-m", message)
        return run_git(self.root, "rev-parse", "HEAD")

    def audit(self):
        return audit_module.audit_card(self.root, self.card, audit_module.git_available(self.root))

    def rules(self, findings):
        return {item.rule for item in findings}

    def test_clean_card_passes(self):
        self.write_intent()
        self.write_plan()
        self.write("src/a.ts", "export const a = 1\n")
        sha = self.commit(f"feat: demo\n\nTask: {CARD}")
        self.write(
            f".claude/delivery/{CARD}/TASKS.md",
            "| 单元 | 状态 | 提交 sha | 门控 verdict | 证据路径 | 返工轮次 | 隔离方式 | 会话 |\n"
            "| --- | --- | --- | --- | --- | --- | --- | --- |\n"
            f"| U1 | done | {sha} | PASS | src/a.ts | 0 | - | - |\n",
        )
        self.write(
            f".claude/delivery/{CARD}/SUMMARY.md",
            f"---\ncommits: [{sha}]\n---\n\n# 结果\n\n- 已完成。\n\n# 提交\n\n- {sha} — 实现\n\n"
            "# 门禁\n\n- 单测门：PASS（证据：runner 输出）\n\n"
            "# 测试\n\n- 用例 3 / 通过 3 / 失败 0（证据：runner 结果文件）\n\n# 偏离与未做\n\n- 无\n",
        )
        result = self.audit()
        self.assertEqual(result.errors, [])
        self.assertEqual(result.verdict, "PASS")

    def test_missing_intent_is_error(self):
        self.write(f".claude/delivery/{CARD}/PLAN.md", "# PLAN\n")
        result = self.audit()
        self.assertIn("intent-missing", self.rules(result.errors))

    def test_done_without_summary_is_error(self):
        self.write_intent(status="done")
        self.write_plan()
        self.commit(f"feat: demo\n\nTask: {CARD}")
        result = self.audit()
        self.assertIn("summary-required", self.rules(result.errors))

    def test_unreachable_commit_is_error(self):
        self.write_intent()
        self.write_plan()
        self.commit(f"feat: demo\n\nTask: {CARD}")
        self.write(
            f".claude/delivery/{CARD}/SUMMARY.md",
            "---\ncommits: [deadbeef]\n---\n\n# 结果\n\n- 完成。\n",
        )
        result = self.audit()
        self.assertIn("commit-unreachable", self.rules(result.errors))

    def test_done_unit_without_sha_is_error(self):
        self.write_intent()
        self.write_plan()
        self.commit(f"feat: demo\n\nTask: {CARD}")
        self.write(
            f".claude/delivery/{CARD}/TASKS.md",
            "| 单元 | 状态 | 提交 sha | 门控 verdict |\n| --- | --- | --- | --- |\n| U1 | done | - | PASS |\n",
        )
        result = self.audit()
        self.assertIn("tasks-sha-missing", self.rules(result.errors))

    def test_missing_task_trailer_is_error(self):
        self.write_intent()
        self.write_plan()
        self.commit("feat: demo")
        result = self.audit()
        self.assertIn("commit-trailer-missing", self.rules(result.errors))

    def test_skip_unverified_is_warning(self):
        self.write_intent()
        self.write_plan()
        self.write("src/a.ts", "x\n")
        sha = self.commit(f"feat: demo\n\nTask: {CARD}")
        self.write(
            f".claude/delivery/{CARD}/TASKS.md",
            "| 单元 | 状态 | 提交 sha | 门控 verdict | 证据路径 |\n| --- | --- | --- | --- | --- |\n"
            f"| U1 | done | {sha} | SKIP(未验: 缺工具) | src/a.ts |\n",
        )
        result = self.audit()
        self.assertIn("tasks-skip-unverified", self.rules(result.warnings))

    def test_tracked_attachments_is_error(self):
        self.write_intent()
        self.write_plan()
        self.write(f".claude/delivery/{CARD}/attachments/run.log", "log\n")
        run_git(self.root, "add", "-f", f".claude/delivery/{CARD}/attachments/run.log")
        run_git(self.root, "add", "-A")
        run_git(self.root, "commit", "-q", "-m", f"feat: demo\n\nTask: {CARD}")
        result = self.audit()
        self.assertIn("attachments-tracked", self.rules(result.errors))

    def test_junit_counts_match_summary(self):
        self.write_intent()
        self.write_plan()
        self.commit(f"feat: demo\n\nTask: {CARD}")
        self.write(
            f".claude/delivery/{CARD}/attachments/junit.xml",
            '<testsuites tests="3" failures="0" errors="0" skipped="0"></testsuites>\n',
        )
        self.write(
            f".claude/delivery/{CARD}/SUMMARY.md",
            "# 测试\n\n- 用例 3 / 通过 3 / 失败 0（证据：runner 结果文件）\n",
        )
        result = self.audit()
        self.assertNotIn("test-count-mismatch", self.rules(result.warnings))

    def test_junit_counts_mismatch_is_warning(self):
        self.write_intent()
        self.write_plan()
        self.commit(f"feat: demo\n\nTask: {CARD}")
        self.write(
            f".claude/delivery/{CARD}/attachments/junit.xml",
            '<testsuites tests="3" failures="0" errors="0" skipped="0"></testsuites>\n',
        )
        self.write(
            f".claude/delivery/{CARD}/SUMMARY.md",
            "# 测试\n\n- 用例 5 / 通过 5 / 失败 0（证据：runner 结果文件）\n",
        )
        result = self.audit()
        self.assertIn("test-count-mismatch", self.rules(result.warnings))

    def test_cli_json_contract(self):
        if not GIT:
            self.skipTest("git 不可用")
        self.write_intent()
        self.write_plan()
        self.commit(f"feat: demo\n\nTask: {CARD}")
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--root", str(self.root), "--json"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(result.stdout)
        self.assertEqual(payload["cards"][0]["card"], CARD)
        self.assertIn("verdict", payload["cards"][0])

    def test_no_cards_passes(self):
        empty = Path(tempfile.mkdtemp(prefix="delivery-audit-empty-"))
        try:
            run_git(empty, "init", "-q")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--root", str(empty), "--json"],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["cards"], [])
        finally:
            shutil.rmtree(empty, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
