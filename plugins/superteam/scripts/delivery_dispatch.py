#!/usr/bin/env python3
"""派工 prompt 完整性校验（delivery_dispatch）。

校验一段 Agent prompt 是否包含派工契约要求的字段；缺项退出 1。
可手动跑，也可由 PreToolUse hook 在 Agent 调用前调用（--hook）。

用法：
  python3 delivery_dispatch.py [--check] [--parallel] [--json] [--prompt-file PATH]
  python3 delivery_dispatch.py --hook          # 读 hook payload（stdin JSON）

退出码：0 完整；1 缺项；2 用法错误。
"""

import argparse
import json
import re
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

VALUE = re.compile(r"`[^`]+`|[A-Za-z0-9_./-]+\.[A-Za-z0-9]+|[A-Za-z0-9_./-]+/[A-Za-z0-9_./-]+")
SKILL = re.compile(r"[a-z0-9-]+:[a-z0-9-]+")
HEADING = re.compile(r"^(#{1,6}\s|[^\s：:]{1,10}[：:])")


@dataclass
class Missing:
    """一条缺失字段。"""

    rule: str
    message: str
    hint: str

    def as_dict(self) -> dict[str, str]:
        """转成 JSON 可序列化的字典。"""
        return {"rule": self.rule, "message": self.message, "hint": self.hint}


def field_value(text: str, key: str) -> str:
    """取某个字段标签后的正文，遇到下一个标签或标题停止。"""
    lines = text.splitlines()
    for index, line in enumerate(lines):
        if key not in line:
            continue
        parts = [line.split(key, 1)[1]]
        for nxt in lines[index + 1 : index + 8]:
            stripped = nxt.strip()
            if HEADING.match(stripped) and not stripped.startswith(("-", "*")):
                break
            parts.append(nxt)
        return "\n".join(parts)
    return ""


def has_value(text: str) -> bool:
    """字段正文是否有「无」或路径 / 反引号值。"""
    if not text:
        return False
    return "无" in text or bool(VALUE.search(text))


def validate(prompt: str, parallel: bool = False) -> list[Missing]:
    """按派工契约校验 prompt，返回缺失项。"""
    missing: list[Missing] = []
    card = field_value(prompt, "交付卡")
    if not re.search(r"\.claude/delivery/|无", card):
        missing.append(
            Missing(
                "card",
                "缺「交付卡」或未写卡 id / 无",
                "写 `.claude/delivery/<id>/`；未建卡写「无」。",
            )
        )
    task = field_value(prompt, "任务")
    if not re.search(r"\S{2,}", task):
        missing.append(Missing("task", "缺「任务」目标", "一句话写清要做什么。"))
    upstream = field_value(prompt, "上游")
    if not has_value(upstream):
        missing.append(Missing("upstream", "缺「上游产出」路径或「无」", "给路径与节定位，不搬全文；没有写「无」。"))
    output = field_value(prompt, "期望产出")
    if not has_value(output):
        missing.append(
            Missing(
                "output",
                "缺「期望产出」与落点",
                "写清产物形态和落点：卡根 / design/ / attachments/。",
            )
        )
    scope = field_value(prompt, "范围") or field_value(prompt, "禁做")
    if not has_value(scope):
        missing.append(Missing("scope", "缺「范围」或「禁做项」", "给改动文件清单与禁做项。"))
    skills = field_value(prompt, "技能")
    if not (has_value(skills) or "按 description" in skills or SKILL.search(skills)):
        missing.append(
            Missing(
                "skills",
                "缺「技能清单」",
                "按 skill-loading-rules 写核心与命中项；不预判写「按 description」。",
            )
        )
    if parallel:
        if "完工自检" not in prompt and "完工自审" not in prompt:
            missing.append(
                Missing("self-check", "并行工作项缺「完工自检」要求", "要求报告含完工自检节：需求 / AC 逐条对照证据。")
            )
        if "worktree" not in prompt.lower():
            missing.append(
                Missing(
                    "worktree",
                    "并行工作项缺「worktree 纪律」",
                    "要求只在自家 worktree 与分支工作，提交带 Item trailer。",
                )
            )
    return missing


def render_human(missing: Sequence[Missing]) -> str:
    """渲染人类可读的校验结果。"""
    if not missing:
        return "[PASS] 派工 prompt 完整"
    lines = [f"[FAIL] 派工 prompt 缺 {len(missing)} 项"]
    for item in missing:
        lines.append(f"  [ERROR] {item.rule}  {item.message}")
        lines.append(f"    修法：{item.hint}")
    lines.append("按交付流「派工契约」补齐后重发。")
    return "\n".join(lines)


def hook_main() -> int:
    """PreToolUse hook 入口：只查敏捷角色，缺项提示但不阻塞。"""
    try:
        payload = json.load(sys.stdin)
        tool_input = payload.get("tool_input") or {}
        subagent = str(tool_input.get("subagent_type") or payload.get("subagent_type") or "")
        if not subagent.startswith("superteam:"):
            return 0
        prompt = str(tool_input.get("prompt") or payload.get("prompt") or "")
        parallel = "worktree" in prompt.lower() or "并行单元" in prompt or "并行工作项" in prompt
        missing = validate(prompt, parallel)
        if not missing:
            return 0
        text = "[WARN] 派工 prompt 缺项：" + "；".join(f"{item.rule}（{item.message}）" for item in missing)
        print(
            json.dumps(
                {"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": text}},
                ensure_ascii=False,
            )
        )
        return 0
    except (OSError, ValueError, TypeError, json.JSONDecodeError):
        return 0


def main(argv: Sequence[str] | None = None) -> int:
    """命令行入口。"""
    parser = argparse.ArgumentParser(description="派工 prompt 完整性校验")
    parser.add_argument("--check", action="store_true", help="校验模式（默认）")
    parser.add_argument("--parallel", action="store_true", help="并行单元，追加两节校验")
    parser.add_argument("--json", action="store_true", help="机器可读输出")
    parser.add_argument("--prompt-file", default="", help="从文件读 prompt；默认 stdin")
    parser.add_argument("--hook", action="store_true", help="读取 hook payload")
    args = parser.parse_args(argv)
    if args.hook:
        return hook_main()
    try:
        prompt = Path(args.prompt_file).read_text(encoding="utf-8") if args.prompt_file else sys.stdin.read()
    except OSError as error:
        print(f"[FAIL] 读不到 prompt：{error}", file=sys.stderr)
        return 2
    if not prompt.strip():
        print("[FAIL] prompt 为空", file=sys.stderr)
        print("修法：把完整派工 prompt 从 stdin 或 --prompt-file 传入。", file=sys.stderr)
        return 2
    missing = validate(prompt, args.parallel)
    if args.json:
        print(
            json.dumps(
                {
                    "verdict": "FAIL" if missing else "PASS",
                    "missing": [item.as_dict() for item in missing],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        print(render_human(missing))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
