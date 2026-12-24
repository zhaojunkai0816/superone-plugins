"""delivery_dispatch.py 的单元测试、CLI 契约与 hook 包装器测试。"""

import importlib.util
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "delivery_dispatch.py"
WRAPPER = Path(__file__).resolve().parents[2] / "hooks" / "scripts" / "dispatch-guard.sh"
SPEC = importlib.util.spec_from_file_location("delivery_dispatch", SCRIPT)
dispatch = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(dispatch)

COMPLETE = """# 任务

实现订单导出接口。

# 上游产出

- `docs/spec/epic-x/feature-y/story-z.md`：AC-1
- `src/a.ts`：无

# 期望产出

- 代码落 `src/export.ts`
- 证据落 `.claude/delivery/20261210120000-demo/attachments/`

# 范围与禁做项

- 只改 `src/export.ts`
- 禁仓库级格式化

# 技能清单

- 核心：`go:go-coding-style`

# 交付卡

- `.claude/delivery/20261210120000-demo/`
"""

PARALLEL = (
    COMPLETE
    + """
# 完工自检

需求与 AC 逐条对照证据。

# worktree 纪律

只在自家 worktree 与分支工作，提交带 Item trailer。
"""
)


class DispatchTest(unittest.TestCase):
    """校验派工契约的必填项与工具契约。"""

    def rules(self, findings):
        return {item.rule for item in findings}

    def run_cli(self, prompt, *args):
        return subprocess.run(
            [sys.executable, str(SCRIPT), *args],
            input=prompt,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_complete_prompt_passes(self):
        self.assertEqual(dispatch.validate(COMPLETE), [])

    def test_missing_card_is_error(self):
        prompt = COMPLETE.replace("交付卡", "卡片")
        self.assertIn("card", self.rules(dispatch.validate(prompt)))

    def test_missing_skills_is_error(self):
        prompt = COMPLETE.replace("技能清单", "方法")
        self.assertIn("skills", self.rules(dispatch.validate(prompt)))

    def test_missing_scope_is_error(self):
        prompt = COMPLETE.replace("范围与禁做项", "说明")
        self.assertIn("scope", self.rules(dispatch.validate(prompt)))

    def test_parallel_requires_self_audit_and_worktree(self):
        rules = self.rules(dispatch.validate(COMPLETE, parallel=True))
        self.assertIn("self-check", rules)
        self.assertIn("worktree", rules)
        self.assertEqual(dispatch.validate(PARALLEL, parallel=True), [])

    def test_cli_complete_exit_zero(self):
        result = self.run_cli(COMPLETE)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("[PASS]", result.stdout)

    def test_cli_incomplete_exit_one(self):
        result = self.run_cli("# 任务\n\n做点事。\n")
        self.assertEqual(result.returncode, 1)
        self.assertIn("[FAIL]", result.stdout)

    def test_hook_ignores_non_agile_agent(self):
        payload = {"tool_input": {"subagent_type": "claude", "prompt": "x"}}
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--hook"],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")

    def test_hook_warns_incomplete_agile_prompt(self):
        payload = {"tool_input": {"subagent_type": "superteam:java-developer", "prompt": "x"}}
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--hook"],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0)
        self.assertIn("additionalContext", result.stdout)
        self.assertIn("派工 prompt 缺项", result.stdout)

    def test_wrapper_prefilter(self):
        if not shutil.which("bash"):
            self.skipTest("bash 不可用")
        payload = {"tool_input": {"subagent_type": "claude", "prompt": "x"}}
        result = subprocess.run(
            ["bash", str(WRAPPER)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
