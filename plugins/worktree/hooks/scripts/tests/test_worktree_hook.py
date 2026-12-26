#!/usr/bin/env python3
"""worktree hook 引擎测试（标准库 unittest）。"""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parents[3]
HOOK_SCRIPT = PLUGIN_ROOT / "hooks" / "scripts" / "worktree_hook.py"
HOOKS_JSON = PLUGIN_ROOT / "hooks" / "hooks.json"


def run_git(directory: Path, *args: str) -> None:
    """在目录执行 git 命令，失败抛错。"""
    subprocess.run(
        ["git", "-C", str(directory), *args],
        check=True,
        capture_output=True,
        text=True,
        timeout=15,
    )


def make_repo(root: Path) -> Path:
    """创建带独立提交身份的空 git 仓库。"""
    repo = root / "repo"
    repo.mkdir(parents=True, exist_ok=True)
    run_git(repo, "init", "-q")
    run_git(repo, "config", "user.email", "test@example.com")
    run_git(repo, "config", "user.name", "Test")
    return repo


def run_hook(mode: str, payload: dict, env: dict | None = None) -> tuple[int, str, str]:
    """执行 hook 脚本并返回 (退出码, stdout, stderr)。"""
    merged = os.environ.copy()
    merged.pop("WORKTREE_MAIN_CHECKOUT_MODE", None)
    merged.pop("WORKTREE_SESSION_SYNC", None)
    merged.update(env or {})
    proc = subprocess.run(
        [sys.executable, str(HOOK_SCRIPT), mode],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=15,
        env=merged,
        check=False,
    )
    return proc.returncode, proc.stdout, proc.stderr


def parse_context(stdout: str) -> dict | None:
    """解析 hook JSON 输出；空输出返回 None。"""
    text = stdout.strip()
    return json.loads(text) if text else None


class WorktreeHookTest(unittest.TestCase):
    """worktree hook 行为测试。"""

    def test_hooks_json_has_only_two_stateless_entries(self) -> None:
        """hooks.json 只保留 PreToolUse prewrite 与 SessionStart session。"""
        config = json.loads(HOOKS_JSON.read_text(encoding="utf-8"))
        hooks = config["hooks"]
        self.assertEqual(sorted(hooks.keys()), ["PreToolUse", "SessionStart"])
        commands = [hook["command"] for entries in hooks.values() for entry in entries for hook in entry["hooks"]]
        self.assertEqual(len(commands), 2)
        self.assertTrue(any('worktree.sh" prewrite' in cmd for cmd in commands))
        self.assertTrue(any('worktree.sh" session' in cmd for cmd in commands))

    def test_prewrite_off_by_default(self) -> None:
        """默认 off 时主工作区写入放行。"""
        with tempfile.TemporaryDirectory(prefix="wt-hook-test-") as tmp:
            repo = make_repo(Path(tmp))
            payload = {
                "cwd": str(repo),
                "session_id": "s1",
                "hook_event_name": "PreToolUse",
                "tool_input": {"file_path": str(repo / "src/a.ts")},
            }
            code, stdout, _ = run_hook("prewrite", payload)
            self.assertEqual(code, 0)
            self.assertEqual(stdout, "")

    def test_prewrite_denies_main_checkout_write(self) -> None:
        """Deny 时主检出写项目内文件被拦并指路 worktree。"""
        with tempfile.TemporaryDirectory(prefix="wt-hook-test-") as tmp:
            repo = make_repo(Path(tmp))
            payload = {
                "cwd": str(repo),
                "session_id": "abcdef12-3456",
                "hook_event_name": "PreToolUse",
                "tool_input": {"file_path": str(repo / "src/a.ts")},
            }
            code, stdout, _ = run_hook("prewrite", payload, {"WORKTREE_MAIN_CHECKOUT_MODE": "deny"})
            self.assertEqual(code, 0)
            output = parse_context(stdout)
            self.assertIsNotNone(output)
            self.assertEqual(output["hookSpecificOutput"]["permissionDecision"], "deny")
            reason = output["hookSpecificOutput"]["permissionDecisionReason"]
            self.assertIn("主工作区是集成检出", reason)
            self.assertIn("session-abcdef12", reason)

    def test_prewrite_allows_ignored_and_outside_paths(self) -> None:
        """Deny 时 gitignore 路径与项目外路径放行。"""
        with tempfile.TemporaryDirectory(prefix="wt-hook-test-") as tmp:
            root = Path(tmp)
            repo = make_repo(root)
            (repo / ".gitignore").write_text("ignored/\n", encoding="utf-8")
            outside_dir = root / "outside"
            outside_dir.mkdir()
            for file in (repo / "ignored/a.ts", outside_dir / "outside.ts"):
                payload = {
                    "cwd": str(repo),
                    "session_id": "s1",
                    "hook_event_name": "PreToolUse",
                    "tool_input": {"file_path": str(file)},
                }
                code, stdout, _ = run_hook("prewrite", payload, {"WORKTREE_MAIN_CHECKOUT_MODE": "deny"})
                self.assertEqual(code, 0)
                self.assertEqual(stdout, "")

    def test_prewrite_allows_linked_worktree(self) -> None:
        """Deny 时 linked worktree 内写入放行。"""
        with tempfile.TemporaryDirectory(prefix="wt-hook-test-") as tmp:
            root = Path(tmp)
            repo = make_repo(root)
            run_git(repo, "commit", "--allow-empty", "-q", "-m", "init")
            worktree = root / "wt"
            run_git(repo, "worktree", "add", "-b", "feature-x", str(worktree), "-q")
            payload = {
                "cwd": str(worktree),
                "session_id": "s1",
                "hook_event_name": "PreToolUse",
                "tool_input": {"file_path": str(worktree / "src/a.ts")},
            }
            code, stdout, _ = run_hook("prewrite", payload, {"WORKTREE_MAIN_CHECKOUT_MODE": "deny"})
            self.assertEqual(code, 0)
            self.assertEqual(stdout, "")

    def test_session_silent_by_default_and_without_upstream(self) -> None:
        """Session 默认 off 与无 upstream 时静默。"""
        with tempfile.TemporaryDirectory(prefix="wt-hook-test-") as tmp:
            repo = make_repo(Path(tmp))
            payload = {"cwd": str(repo), "hook_event_name": "SessionStart"}
            code, stdout, _ = run_hook("session", payload)
            self.assertEqual(code, 0)
            self.assertEqual(stdout, "")
            code, stdout, _ = run_hook("session", payload, {"WORKTREE_SESSION_SYNC": "ff-only"})
            self.assertEqual(code, 0)
            self.assertEqual(stdout, "")

    def test_session_ff_only_hints_dirty_main_without_pulling(self) -> None:
        """ff-only 在主工作区脏树时只提示不拉取。"""
        with tempfile.TemporaryDirectory(prefix="wt-hook-test-") as tmp:
            repo = make_repo(Path(tmp))
            dirty = repo / "dirty.txt"
            dirty.write_text("x", encoding="utf-8")
            payload = {"cwd": str(repo), "hook_event_name": "SessionStart"}
            code, stdout, _ = run_hook("session", payload, {"WORKTREE_SESSION_SYNC": "ff-only"})
            self.assertEqual(code, 0)
            output = parse_context(stdout)
            self.assertIsNotNone(output)
            self.assertEqual(output["hookSpecificOutput"]["hookEventName"], "SessionStart")
            self.assertIn("未自动拉取", output["hookSpecificOutput"]["additionalContext"])
            self.assertTrue(dirty.exists())


if __name__ == "__main__":
    unittest.main()
